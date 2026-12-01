import { randomUUID } from 'node:crypto'
import { getRedisClient } from '../utils/redis'
import { ApiResponseError } from '../utils/api-response'
import { normalizeRankSource, RANK_ENDPOINT, RANK_FETCH_LIMIT, type EastmoneyRankRow } from '~~/shared/utils/fund-flow-ranking'
import type { RankSourceSnapshot } from '~~/shared/types/fund-flow-leaderboard'

const CACHE_KEY = 'value-ticker:fund-ranks:source:v1'
const LOCK_KEY = `${CACHE_KEY}:lock`
const FAILURE_KEY = `${CACHE_KEY}:failed`
interface CachedSource { source: RankSourceSnapshot, expiresAt: number }

/** 共享资金榜单按需回源（60 秒有效），不是服务端定时行情轮询。旧值物理保留 14 天用于故障展示。 */
export async function getRankSource(requireFresh = false): Promise<{ source: RankSourceSnapshot, stale: boolean }> {
  const redis = getRedisClient()
  const cached = await redis.get<CachedSource>(CACHE_KEY)
  if (cached && cached.expiresAt > Date.now()) return { source: cached.source, stale: false }
  if (await redis.get(FAILURE_KEY)) {
    if (cached && !requireFresh) return { source: cached.source, stale: true }
    throw new ApiResponseError(503, 'UPSTREAM_UNAVAILABLE', '资金榜单数据源暂不可用，稍后重试')
  }
  const token = randomUUID()
  const locked = await redis.set(LOCK_KEY, token, { nx: true, ex: 120 })
  if (!locked) {
    if (cached && !requireFresh) return { source: cached.source, stale: true }
    throw new ApiResponseError(503, 'UPSTREAM_UNAVAILABLE', '资金榜单正在更新，请稍后重试')
  }
  try {
    // 锁内二次读取，避免刚完成更新的相邻请求重复回源。
    const latest = await redis.get<CachedSource>(CACHE_KEY)
    if (latest && latest.expiresAt > Date.now()) return { source: latest.source, stale: false }
    const query = new URLSearchParams({ pn: '1', pz: String(RANK_FETCH_LIMIT), po: '1', np: '1', ut: 'b2884a393a59ad64002292a3e90d46a5', fltt: '2', invt: '2', fid: 'f62', fs: 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048', fields: 'f12,f13,f14,f2,f3,f62,f184,f124' })
    const response = await fetch(`${RANK_ENDPOINT}?${query}`, { signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw new Error(`东财资金排名返回 HTTP ${response.status}`)
    const payload = await response.json() as { rc?: number, data?: { total?: number, diff?: EastmoneyRankRow[] } }
    const source = normalizeRankSource(payload)
    await redis.set(CACHE_KEY, { source, expiresAt: Date.now() + 60_000 }, { ex: 14 * 86400 })
    return { source, stale: false }
  } catch (error) {
    // 失败后短暂退避，避免每个用户请求都打向受限上游。
    await redis.set(FAILURE_KEY, '1', { ex: 30 })
    if (cached && !requireFresh) return { source: cached.source, stale: true }
    throw new ApiResponseError(502, 'UPSTREAM_UNAVAILABLE', error instanceof Error ? error.message : '资金榜单数据源暂不可用')
  } finally {
    await redis.eval('if redis.call(\'GET\', KEYS[1]) == ARGV[1] then return redis.call(\'DEL\', KEYS[1]) end return 0', [LOCK_KEY], [token])
  }
}
