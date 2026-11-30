import type { ApiResponse } from '~~/shared/types/api'
import type { FundFlowLeaderboard } from '~~/shared/types/fund-flow-leaderboard'

export { createFundFlowRankEntries } from '~~/shared/utils/fund-flow-ranking'

/** 查询全站共享榜单，保留实际返回的前 500 名，页面展示和历史统计取前 100 名。 */
export async function fetchFundFlowRanks(): Promise<FundFlowLeaderboard> {
  const response = await $fetch<ApiResponse<FundFlowLeaderboard>>('/api/fund-flow-ranks', {
    timeout: 20_000,
    retry: 0,
    ignoreResponseError: true
  })
  if (!response.success || !response.data) throw new Error(response.error?.message ?? '资金排行榜请求失败')
  return response.data
}
