import { timingSafeEqual } from 'node:crypto'
import { getHeader, type H3Event } from 'h3'
import { getRankSource } from '~~/server/services/fund-rank-source'
import { readRankArchive, recordRankFailure, sealRankArchive } from '~~/server/services/fund-rank-storage'
import { apiFailure, apiSuccess, ApiResponseError } from '~~/server/utils/api-response'
import { isRankTradingDay } from '~~/shared/utils/rank-trading-calendar'
import { shanghaiDate, validateRankClose } from '~~/shared/utils/fund-flow-ranking'

/** Supabase Cron 专用：15:00 后采集当天 Top 100，失败重试；成功封存后不再回源。 */
export default defineEventHandler(async (event) => {
  let tradeDate: string | null = null
  try {
    authorizeRankCron(event)
    const now = new Date()
    const date = shanghaiDate(now)
    const trading = isRankTradingDay(date)
    if (trading === null) throw new ApiResponseError(409, 'INVALID_PAYLOAD', '排行榜交易日历未校准，请更新年度日历及数据库')
    if (!trading || now < new Date(`${date}T15:00:00+08:00`)) return apiSuccess({ outcome: 'OUTSIDE_WINDOW', tradeDate: date })
    tradeDate = date
    const existing = await readRankArchive(event, date)
    if (existing) return apiSuccess({ outcome: 'ALREADY_SEALED', tradeDate: date })
    const { source } = await getRankSource(true)
    try {
      validateRankClose(source, date)
    } catch {
      throw new ApiResponseError(409, 'UPSTREAM_UNAVAILABLE', '上游资金榜单尚未全部更新到当天收盘，等待下一次重试')
    }
    const board = await sealRankArchive(event, source)
    console.info('[fund-rank-cron] sealed', { tradeDate: date, sourceUpdatedAt: board.sourceUpdatedAt, entries: board.entries.length })
    return apiSuccess({ outcome: 'SEALED', tradeDate: date, sourceUpdatedAt: board.sourceUpdatedAt, count: board.entries.length })
  } catch (error) {
    if (tradeDate) {
      try {
        await recordRankFailure(event, tradeDate, error instanceof ApiResponseError ? error.message : '资金榜单采集失败')
      } catch {
        console.error('[fund-rank-cron] failed to persist capture status')
      }
    }
    return apiFailure(event, error instanceof ApiResponseError ? error : new ApiResponseError(503, 'STORAGE_WRITE_FAILED', '资金榜单归档失败'))
  }
})

function authorizeRankCron(event: H3Event) {
  const secret = String(useRuntimeConfig(event).marketTurnoverCronSecret ?? '').trim()
  if (!secret) throw new ApiResponseError(503, 'STORAGE_WRITE_FAILED', 'MARKET_TURNOVER_CRON_SECRET 未配置')
  const authorization = getHeader(event, 'authorization') ?? ''
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
  const left = Buffer.from(secret)
  const right = Buffer.from(supplied)
  if (left.length !== right.length || !timingSafeEqual(left, right)) throw new ApiResponseError(401, 'UNAUTHORIZED', '定时采集密钥无效')
}
