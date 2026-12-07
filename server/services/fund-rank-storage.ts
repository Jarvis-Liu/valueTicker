import type { H3Event } from 'h3'
import type { FundFlowLeaderboard, RankSourceSnapshot, RecentRankHistory } from '~~/shared/types/fund-flow-leaderboard'
import { applyRecentRankStats, recentRankTradingDates } from '~~/shared/utils/recent-rank-stats'
import { ApiResponseError } from '../utils/api-response'

/** 仅 Nitro 可调用的 Supabase RPC。service_role 密钥永不返回浏览器或记录到日志。 */
async function rankRpc<T>(event: H3Event, name: string, body: Record<string, unknown>): Promise<T> {
  const config = useRuntimeConfig(event)
  const url = String(config.fundRankSupabaseUrl ?? '').replace(/\/$/, '')
  const key = String(config.fundRankSupabaseServiceKey ?? '')
  if (!url || !key) throw new ApiResponseError(503, 'STORAGE_WRITE_FAILED', '排行榜历史存储未配置，请设置 Supabase 服务端环境变量并执行建表 SQL')
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'apikey': key, 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!response.ok) throw new ApiResponseError(503, 'STORAGE_WRITE_FAILED', `排行榜数据库操作失败（HTTP ${response.status}），请检查建表脚本和配置`)
  return await response.json() as T
}

/** 读取指定日或最近一个已封存榜单；失败、未采集日不会被当成空榜。 */
export function readRankArchive(event: H3Event, date: string | null = null) {
  return rankRpc<FundFlowLeaderboard | null>(event, 'fund_rank_read', { p_trade_date: date })
}

/** 数据库事务内封存 100 条明细并计算连续在榜状态，重复调用只返回已有封存结果。 */
export function sealRankArchive(event: H3Event, source: RankSourceSnapshot) {
  return rankRpc<FundFlowLeaderboard>(event, 'fund_rank_seal', { p_snapshot: { ...source, entries: source.entries.slice(0, 100) } })
}

/** 记录收盘采集失败，不覆盖成功快照，便于区分休市和采集缺失。 */
export function recordRankFailure(event: H3Event, tradeDate: string, reason: string) {
  return rankRpc<unknown>(event, 'fund_rank_fail', { p_trade_date: tradeDate, p_reason: reason.slice(0, 250) })
}

/**
 * 查询至多七日的只读频次，SQL 尚未部署或存储故障时显式降级，不使用旧连续天数冒充。
 * @param event 已通过登录校验的请求上下文。
 * @param board 待展示榜单，按实际榜单日期和盘中/收盘阶段确定窗口。
 * @returns 带近期频次的榜单；失败保留行情并显示统计不可用警告。
 */
export async function withRecentRankStats(event: H3Event, board: FundFlowLeaderboard) {
  const dates = recentRankTradingDates(board.tradeDate, board.phase === 'CLOSE')
  if (!dates.length) return applyRecentRankStats(board, null)
  try {
    const history = await rankRpc<RecentRankHistory>(event, 'fund_rank_recent', { p_dates: dates })
    return applyRecentRankStats(board, history)
  } catch {
    return applyRecentRankStats({ ...board, warning: [board.warning, '近7日上榜统计暂不可用，请检查统计 SQL 和数据库配置'].filter(Boolean).join('；') }, null)
  }
}
