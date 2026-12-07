import { requireUserId } from '~~/server/utils/require-user'
import { readRankArchive, withRecentRankStats } from '~~/server/services/fund-rank-storage'
import { apiFailure, apiSuccess, ApiResponseError } from '~~/server/utils/api-response'

/** 查询某交易日的完整收盘 Top 100；缺失返回 null，不把当前榜单伪装成历史数据。 */
export default defineEventHandler(async (event) => {
  try {
    await requireUserId(event)
    const date = String(getQuery(event).tradeDate ?? '')
    const parsed = new Date(`${date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new ApiResponseError(422, 'INVALID_PAYLOAD', 'tradeDate 必须为有效的 YYYY-MM-DD 日期')
    }
    const board = await readRankArchive(event, date)
    return apiSuccess(board ? await withRecentRankStats(event, board) : null)
  } catch (error) {
    return apiFailure(event, error instanceof ApiResponseError ? error : new ApiResponseError(503, 'STORAGE_WRITE_FAILED', '历史榜单读取失败'))
  }
})
