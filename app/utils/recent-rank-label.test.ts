/** @file 验证图标标签的频次层级及历史不足/缺失提示，不把上榜频次写成连续流入。 */
import { describe, expect, it } from 'vitest'
import { recentRankLabel } from './recent-rank-label'
import type { RecentRankWindow } from '~~/shared/types/fund-flow-leaderboard'

/** 七日历史完整的展示样本。 */
const window: RecentRankWindow = { windowDays: 7, availableDays: 7, startDate: '2026-11-26', endDate: '2026-12-04', status: 'READY' }

describe('recent ranking labels', () => {
  it('grades high, medium, single and zero appearances', () => {
    expect(recentRankLabel(6, window, 'LIVE')).toMatchObject({ label: '近7日上榜6次', tone: 'hot' })
    expect(recentRankLabel(3, window, 'LIVE').tone).toBe('warm')
    expect(recentRankLabel(1, window, 'LIVE').tone).toBe('muted')
    expect(recentRankLabel(0, window, 'LIVE').label).toBe('近7日上榜0次')
  })
  it('explains the live/close boundary and shorter actual history', () => {
    expect(recentRankLabel(1, { ...window, windowDays: 3, availableDays: 3 }, 'LIVE').label).toBe('近3日上榜1次')
    expect(recentRankLabel(1, window, 'LIVE').hint).toContain('今天的盘中暂榜不计入')
    expect(recentRankLabel(1, window, 'CLOSE').hint).toContain('包含本次收盘榜')
  })
  it('never presents incomplete statistics as an exact seven-day frequency', () => {
    expect(recentRankLabel(6, { ...window, status: 'INCOMPLETE', availableDays: 6 }, 'LIVE')).toMatchObject({ label: '统计暂不完整', tone: 'incomplete' })
    expect(recentRankLabel(null, undefined, 'LIVE').label).toBe('暂无上榜统计')
  })
})
