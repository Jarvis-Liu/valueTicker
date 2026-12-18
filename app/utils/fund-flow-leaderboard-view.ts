/**
 * @file 排行榜展示用纯函数：只筛选当前 Top 100，不改名次、不查询行情或修改自选配置。
 */
import type { LeaderboardEntry, RecentRankWindow } from '~~/shared/types/fund-flow-leaderboard'
import type { RankMovements } from './fund-flow-movement'

export type RankFilter = 'all' | 'new' | 'fast' | 'watchlist'

/**
 * 只在当前百强的收盘统计完整时按上榜次数降序展示，同频按原名次排序。
 * @param entries 已按当前排名排列的榜单。
 * @param history 实际收盘统计窗口。
 * @returns 新列表及排序说明；缺失统计时保留原始顺序，不把未知次数当零。
 */
export function recentLeaderboard(entries: readonly LeaderboardEntry[], history?: RecentRankWindow) {
  const rows = entries.slice(0, 100)
  if (!history || history.status === 'UNAVAILABLE' || !history.windowDays) {
    return { rows, hint: '暂无收盘统计，按当前名次显示' }
  }
  if (history.status !== 'READY' || history.availableDays !== history.windowDays
    || rows.some(({ recentAppearances: n }) => n == null || !Number.isInteger(n) || n < 0 || n > history.windowDays)) {
    return { rows, hint: '收盘统计不完整，按当前名次显示' }
  }
  rows.sort((a, b) => b.recentAppearances! - a.recentAppearances! || a.rank - b.rank)
  return { rows, hint: `当前百强按近 ${history.windowDays} 个交易日收盘上榜次数排序，同频按当前名次` }
}

/**
 * 格式化榜单及动向中的净流入金额。
 * @param value 净流入金额（元）；null 表示上游无有效值。
 * @returns 带符号和单位的金额文本；缺失时返回 --。
 */
export function money(value: number | null) {
  if (value === null) return '--'
  const absolute = Math.abs(value)
  const divisor = absolute >= 1e8 ? 1e8 : 1e4
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${(absolute / divisor).toFixed(2)}${absolute >= 1e8 ? '亿' : '万'}`
}

/**
 * 在当前 Top 100 内按名称或代码进行本地搜索，保留原榜单顺序及名次。
 * @param entries 上游榜单，可能包含多于 100 条记录。
 * @param keyword 搜索内容，忽略首尾空白和英文大小写。
 * @param filter 当前分类，默认全部。
 * @param movements 本次盘中排名变化。
 * @param watchlistIds 全部分组的自选证券标识。
 * @returns 命中的前 100 名记录；不修改输入数据，不查询其他证券。
 */
export function filterLeaderboardEntries(entries: readonly LeaderboardEntry[], keyword: string, filter: RankFilter = 'all', movements?: RankMovements, watchlistIds?: ReadonlySet<string>): LeaderboardEntry[] {
  const normalized = keyword.trim().toLowerCase()
  return entries.slice(0, 100).filter((entry) => {
    if (filter === 'watchlist' && !watchlistIds?.has(entry.securityId)) return false
    if (filter === 'new' && !movements?.get(entry.securityId)?.isNew) return false
    if (filter === 'fast' && !movements?.get(entry.securityId)?.fast) return false
    return !normalized || entry.name.toLowerCase().includes(normalized) || entry.code.toLowerCase().includes(normalized)
  })
}
