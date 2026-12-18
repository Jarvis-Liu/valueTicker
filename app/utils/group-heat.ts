import type { StockGroup } from '~~/shared/types/stock'
import type { NormalizedQuote } from '../services/quotes/types'

export const GROUP_HEAT_THRESHOLD = 5

/**
 * 根据当前报价统计各组涨幅严格超过阈值的股票，不受表格筛选、提醒开关影响。
 * @param groups 持久化分组，不含“全部”视图。
 * @param quotes 以证券 ID 索引的最新行情。
 * @returns 各组及全部视图的去重数量，零值省略。
 */
export function countGroupHeat(
  groups: readonly StockGroup[],
  quotes: Readonly<Record<string, Pick<NormalizedQuote, 'status' | 'price' | 'changePercent'>>>
) {
  const counts = new Map<string, number>()
  const all = new Set<string>()
  for (const group of groups) {
    const hot = new Set<string>()
    for (const { securityId, securityType } of group.members) {
      const quote = quotes[securityId]
      if (securityType !== 'STOCK' || quote?.status !== 'TRADING'
        || !Number.isFinite(quote.price) || quote.price <= 0
        || !Number.isFinite(quote.changePercent) || quote.changePercent <= GROUP_HEAT_THRESHOLD) continue
      hot.add(securityId)
      all.add(securityId)
    }
    if (hot.size) counts.set(group.id, hot.size)
  }
  if (all.size) counts.set('all', all.size)
  return counts
}
