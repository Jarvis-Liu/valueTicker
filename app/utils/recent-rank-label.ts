/** @file 近期上榜标签文案和分级：统计的是收盘 Top 100 频次，不代表连续净流入或股价上涨。 */
import type { RecentRankWindow } from '~~/shared/types/fund-flow-leaderboard'

/**
 * 生成紧凑标签及 Tooltip，区分实际窗口不足七日与窗口内采集缺失。
 * @param count 证券上榜次数；缺少统计时为 null/undefined。
 * @param window 服务端实际统计窗口及完整性。
 * @param phase 盘中不计今天，收盘包含该榜单日期。
 * @returns 标签文字、说明和图标/配色分级；不使用旧 streakDays 兜底。
 */
export function recentRankLabel(count: number | null | undefined, window: RecentRankWindow | undefined, phase: 'LIVE' | 'CLOSE') {
  const basis = phase === 'LIVE' ? '仅统计已收盘交易日，今天的盘中暂榜不计入。' : '统计截至本榜单日期的已收盘交易日，包含本次收盘榜。'
  if (!window || window.status === 'UNAVAILABLE' || count == null) {
    return { label: '暂无上榜统计', tone: 'incomplete', hint: `尚无可用的收盘频次统计，可能是首次采集或历史存储暂不可用。${basis}` }
  }
  const range = `${window.startDate} 至 ${window.endDate}`
  if (window.status === 'INCOMPLETE') {
    return { label: '统计暂不完整', tone: 'incomplete', hint: `${range}：${window.windowDays} 个交易日中仅 ${window.availableDays} 日已归档，已确认上榜 ${count} 次。缺失采集不按未上榜计算。${basis}` }
  }
  return {
    label: `近${window.windowDays}日上榜${count}次`,
    tone: count >= 5 ? 'hot' : count >= 2 ? 'warm' : 'muted',
    hint: `${range}：${window.windowDays} 个交易日内进入主力净流入收盘 Top 100 共 ${count} 次，不代表连续净流入。${basis}`
  }
}
