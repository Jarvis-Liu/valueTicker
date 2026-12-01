/**
 * @file 排行榜展示用纯函数：只筛选当前 Top 100，不改名次、不查询行情或修改自选配置。
 */
import type { LeaderboardEntry } from '~~/shared/types/fund-flow-leaderboard'

/**
 * 在当前 Top 100 内按名称或代码进行本地搜索，保留原榜单顺序及名次。
 * @param entries 上游榜单，可能包含多于 100 条记录。
 * @param keyword 搜索内容，忽略首尾空白和英文大小写。
 * @returns 命中的前 100 名记录；不修改输入数据，不查询其他证券。
 */
export function filterLeaderboardEntries(entries: readonly LeaderboardEntry[], keyword: string): LeaderboardEntry[] {
  const normalized = keyword.trim().toLowerCase()
  return entries.slice(0, 100).filter(entry => !normalized
    || entry.name.toLowerCase().includes(normalized)
    || entry.code.toLowerCase().includes(normalized))
}
