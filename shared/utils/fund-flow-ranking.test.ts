import { describe, expect, it } from 'vitest'
import { normalizeRankSource, validateRankClose, withRankStreaks, type EastmoneyRankRow } from './fund-flow-ranking'
import { isRankTradingDay, previousRankTradingDay } from './rank-trading-calendar'
import type { FundFlowLeaderboard } from '../types/fund-flow-leaderboard'

const now = new Date('2026-11-30T07:05:00Z')
function payload() {
  const diff: EastmoneyRankRow[] = Array.from({ length: 100 }, (_, i) => ({
    f12: String(600000 + i), f13: 1, f14: `股票${i}`, f62: 1_000_000 - i,
    f184: 1.5, f2: 12.5, f3: 2, f124: new Date('2026-11-30T07:01:00Z').getTime() / 1000
  }))
  return { rc: 0, data: { total: 5000, diff } }
}
function reference(): FundFlowLeaderboard {
  return { ...normalizeRankSource(payload(), now), phase: 'CLOSE', tradeDate: '2026-11-27', stale: false, streakReferenceDate: '2026-11-26' }
}

describe('fund flow leaderboard', () => {
  it('accepts an actual 100-row response even when requesting 500 and preserves source time', () => {
    const source = normalizeRankSource(payload(), now)
    expect(source.entries).toHaveLength(100)
    expect(source.entries[0]?.securityId).toBe('SSE:600000')
    expect(source.tradeDate).toBe('2026-11-30')
    expect(source.sourceUpdatedAt).toBe('2026-11-30T07:01:00.000Z')
    expect(() => validateRankClose(source, '2026-11-30')).not.toThrow()
  })

  it('rejects truncated, duplicate, unsorted and mixed-date snapshots', () => {
    const short = payload()
    short.data.diff.pop()
    expect(() => normalizeRankSource(short, now)).toThrow()
    const duplicate = payload()
    duplicate.data.diff[1]!.f12 = duplicate.data.diff[0]!.f12
    expect(() => normalizeRankSource(duplicate, now)).toThrow()
    const unsorted = payload()
    unsorted.data.diff[1]!.f62 = 9_000_000
    expect(() => normalizeRankSource(unsorted, now)).toThrow()
    const stale = payload()
    stale.data.diff[99]!.f124 = new Date('2026-11-27T07:01:00Z').getTime() / 1000
    expect(() => normalizeRankSource(stale, now)).toThrow()
  })

  it('does not seal a snapshot if even one entry is still before close', () => {
    const data = payload()
    data.data.diff[99]!.f124 = new Date('2026-11-30T06:59:59Z').getTime() / 1000
    const source = normalizeRankSource(data, now)
    expect(() => validateRankClose(source, '2026-11-30')).toThrow()
    expect(() => validateRankClose(source, '2026-12-01')).toThrow()
  })

  it('increments only against the exact previous trading date', () => {
    const source = normalizeRankSource(payload(), now)
    const previous = reference()
    previous.entries[0]!.streakDays = 3
    previous.entries[0]!.streakStatus = 'CONFIRMED'
    const board = withRankStreaks(source, previous, '2026-11-27', false)
    expect(board.entries[0]).toMatchObject({ streakDays: 4, streakStatus: 'CONFIRMED' })
    expect(withRankStreaks(source, previous, '2026-11-26', false).entries[0]).toMatchObject({ streakDays: 1, streakStatus: 'INCOMPLETE' })
  })

  it('distinguishes first collection, confirmed re-entry and missing collection', () => {
    const source = normalizeRankSource(payload(), now)
    const previous = reference()
    previous.entries = []
    expect(withRankStreaks(source, null, '2026-11-27', true).entries[0]?.streakStatus).toBe('SINCE_START')
    expect(withRankStreaks(source, null, '2026-11-27', false).entries[0]?.streakStatus).toBe('INCOMPLETE')
    expect(withRankStreaks(source, previous, '2026-11-27', false).entries[0]).toMatchObject({ streakDays: 1, streakStatus: 'CONFIRMED' })
  })

  it('skips weekends and official holidays and refuses unknown years', () => {
    expect(previousRankTradingDay('2026-11-30')).toBe('2026-11-27')
    expect(previousRankTradingDay('2026-10-08')).toBe('2026-09-30')
    expect(previousRankTradingDay('2026-09-28')).toBe('2026-09-24')
    expect(isRankTradingDay('2026-10-10')).toBe(false)
    expect(isRankTradingDay('2026-10-01')).toBe(false)
    expect(isRankTradingDay('2027-01-04')).toBeNull()
    expect(isRankTradingDay('2026-02-30')).toBeNull()
  })
})
