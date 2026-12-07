/** @file 验证七交易日窗口与统计附加逻辑；盘中不计今天，缺失采集不视为未上榜。 */
import { describe, expect, it } from 'vitest'
import { applyRecentRankStats, recentRankTradingDates } from './recent-rank-stats'
import type { FundFlowLeaderboard, RecentRankHistory } from '../types/fund-flow-leaderboard'

/** 最小榜单样本，旧连续天数故意很大，确保不作为新频次来源。 */
const board: FundFlowLeaderboard = {
  tradeDate: '2026-12-07', phase: 'LIVE', sourceUpdatedAt: '', capturedAt: '', total: 100,
  stale: false, streakReferenceDate: null,
  entries: [{ securityId: 'SSE:600001', code: '600001', name: '测试', rank: 1, mainNetInflow: 1, mainNetInflowPercent: 1, price: 1, changePercent: 1, sourceUpdatedAt: '', streakDays: 999, streakStatus: 'CONFIRMED' }]
}

/**
 * 构建按请求窗口成功归档的历史样本。
 * @param phase 盘中或收盘阶段。
 * @returns 全部日期可用的聚合结果，频次与连续天数无关。
 */
function history(phase: 'LIVE' | 'CLOSE' = 'LIVE'): RecentRankHistory {
  return { firstCapturedDate: '2026-11-01', days: recentRankTradingDates(board.tradeDate, phase === 'CLOSE').map(tradeDate => ({ tradeDate, available: true })), counts: { 'SSE:600001': 5 } }
}

describe('recent rank frequency', () => {
  it('uses seven trading days and excludes the live day', () => {
    const dates = recentRankTradingDates(board.tradeDate, false)
    expect(dates).toHaveLength(7)
    expect(dates[0]).toBe('2026-12-04')
    expect(dates.at(-1)).toBe('2026-11-26')
    expect(recentRankTradingDates(board.tradeDate, true)[0]).toBe('2026-12-07')
    expect(recentRankTradingDates('2027-01-05', true)).toEqual([])
  })
  it('uses aggregated frequency without changing the old streak or snapshot', () => {
    const result = applyRecentRankStats(board, history())
    expect(result.entries[0]?.recentAppearances).toBe(5)
    expect(result.entries[0]?.streakDays).toBe(999)
    expect(board.entries[0]?.recentAppearances).toBeUndefined()
    expect(result.recentRanking).toMatchObject({ windowDays: 7, availableDays: 7, status: 'READY' })
  })
  it('shortens the window since first capture but does not skip later missing days', () => {
    const sample = history()
    sample.firstCapturedDate = '2026-12-02'
    sample.counts['SSE:600001'] = 2
    expect(applyRecentRankStats(board, sample).recentRanking).toMatchObject({ windowDays: 3, status: 'READY' })
    sample.days.find(day => day.tradeDate === '2026-12-03')!.available = false
    expect(applyRecentRankStats(board, sample).recentRanking).toMatchObject({ windowDays: 3, availableDays: 2, status: 'INCOMPLETE' })
  })
  it('treats zero hits as zero only when history exists, never falls back to streak', () => {
    const sample = history()
    sample.counts = {}
    expect(applyRecentRankStats(board, sample).entries[0]?.recentAppearances).toBe(0)
    expect(applyRecentRankStats(board, null).entries[0]?.recentAppearances).toBeNull()
    expect(applyRecentRankStats(board, { ...sample, firstCapturedDate: null }).recentRanking?.status).toBe('UNAVAILABLE')
  })
})
