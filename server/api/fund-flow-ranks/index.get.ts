import { requireUserId } from '~~/server/utils/require-user'
import { apiFailure, apiSuccess, ApiResponseError } from '~~/server/utils/api-response'
import { readRankArchive, withRecentRankStats } from '~~/server/services/fund-rank-storage'
import { getRankSource } from '~~/server/services/fund-rank-source'
import { shanghaiDate, withRankStreaks } from '~~/shared/utils/fund-flow-ranking'
import { isRankTradingDay, previousRankTradingDay } from '~~/shared/utils/rank-trading-calendar'

/** 已登录用户共享的主力净流入榜。盘中按需缓存 60 秒；盘后优先读当日封存榜单；仅读取，不归档。 */
export default defineEventHandler(async (event) => {
  try {
    await requireUserId(event)
    const today = shanghaiDate(new Date())
    let archive = null
    let storageWarning = ''
    try {
      archive = await readRankArchive(event)
    } catch {
      storageWarning = '历史统计暂不可用，请完成排行榜数据库配置'
    }
    if (archive?.tradeDate === today) return apiSuccess(await withRecentRankStats(event, archive))
    try {
      const { source, stale } = await getRankSource()
      if (archive && source.tradeDate <= archive.tradeDate) {
        return apiSuccess(await withRecentRankStats(event, { ...archive, warning: archive.tradeDate < today ? '当前展示最近一个已归档交易日榜单' : undefined }))
      }
      const board = withRankStreaks(source, archive, previousRankTradingDay(source.tradeDate), !storageWarning && archive === null)
      // 数据库不可用与真正的首次采集不是同一种状态。
      if (storageWarning) for (const entry of board.entries) entry.streakStatus = 'INCOMPLETE'
      const warnings = [storageWarning, stale ? '上游更新失败，展示最近一次有效数据' : '', isRankTradingDay(today) === null ? '当前年份交易日历未校准，暂不能归档' : '', source.tradeDate < today ? '当前展示历史交易日数据' : ''].filter(Boolean)
      return apiSuccess(await withRecentRankStats(event, { ...board, stale, warning: warnings.join('；') || undefined }))
    } catch (error) {
      if (archive) return apiSuccess(await withRecentRankStats(event, { ...archive, stale: true, warning: '实时更新失败，展示最近已归档榜单' }))
      throw error
    }
  } catch (error) {
    return apiFailure(event, error instanceof ApiResponseError ? error : new ApiResponseError(503, 'UPSTREAM_UNAVAILABLE', '资金排行榜暂时无法读取'))
  }
})
