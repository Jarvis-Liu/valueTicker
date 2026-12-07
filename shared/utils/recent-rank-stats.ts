/** @file 最近七个交易日上榜频次：仅使用已封存日榜，不把盘中上榜或采集缺失当作历史事实。 */
import type { FundFlowLeaderboard, RecentRankHistory } from '../types/fund-flow-leaderboard'
import { isRankTradingDay, previousRankTradingDay } from './rank-trading-calendar'

/**
 * 获取统计用交易日，盘中排除今天，收盘榜包含榜单当日，不跨越未知年度猜测。
 * @param date 榜单实际交易日期，不使用浏览器当前日期。
 * @param includeCurrent 是否包含当日已封存快照。
 * @returns 按由近到远排列的至多七个已校准交易日。
 */
export function recentRankTradingDates(date: string, includeCurrent: boolean): string[] {
  const dates: string[] = []
  if (isRankTradingDay(date) !== true) return dates
  let cursor: string | null = includeCurrent ? date : previousRankTradingDay(date)
  while (cursor && dates.length < 7) {
    dates.push(cursor)
    cursor = previousRankTradingDay(cursor)
  }
  return dates
}

/**
 * 为当前榜单附加独立频次字段，不覆盖旧连续统计或历史快照。
 * @param board 当前盘中或历史收盘榜。
 * @param history 数据库只读聚合结果；null 表示存储未配置或请求失败。
 * @returns 带统计窗口、完整性与每股上榜次数的新榜单。
 */
export function applyRecentRankStats(board: FundFlowLeaderboard, history: RecentRankHistory | null): FundFlowLeaderboard {
  const expected = recentRankTradingDates(board.tradeDate, board.phase === 'CLOSE')
  const dates = history?.firstCapturedDate ? expected.filter(date => date >= history.firstCapturedDate!) : []
  const available = new Set(history?.days.filter(day => day.available).map(day => day.tradeDate) ?? [])
  const availableDays = dates.filter(date => available.has(date)).length
  const status = !dates.length || !availableDays ? 'UNAVAILABLE' : availableDays === dates.length ? 'READY' : 'INCOMPLETE'
  return {
    ...board,
    recentRanking: { windowDays: dates.length, availableDays, startDate: dates.at(-1) ?? null, endDate: dates[0] ?? null, status },
    entries: board.entries.map(entry => ({
      ...entry,
      recentAppearances: status === 'UNAVAILABLE' || entry.rank > 100 ? null : history?.counts[entry.securityId] ?? 0
    }))
  }
}
