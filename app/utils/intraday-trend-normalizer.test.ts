import { describe, expect, it } from 'vitest'
import { INTRADAY_TICK_COUNT, INTRADAY_TIMELINE, createTimelineFromBeticks, normalizeIntradayTrendPoints } from './intraday-trend-normalizer'
import type { IntradayTrendPoint } from '~/services/quotes/types'

function point(time: string, price: number): IntradayTrendPoint {
  return { time, price, averagePrice: price, volume: 100, amount: 1000 }
}

describe('intraday trend normalizer', () => {
  it('preserves futures midnight order, lunch points and empty future minutes', () => {
    const timeline = createTimelineFromBeticks('25200|25200|108000|25200|108000')!
    expect(timeline).toHaveLength(1381)
    expect(timeline[0]).toBe('07:00')
    expect(timeline.at(-1)).toBe('06:00')
    const result = normalizeIntradayTrendPoints([
      point('2026-12-07 07:00', 26900),
      point('2026-12-07 12:00', 26910),
      point('2026-12-07 23:59', 26920),
      point('2026-12-08 00:00', 26930)
    ], { timeline, foldAfternoonOpen: false })
    const midnight = result.findIndex(item => item.time === '00:00')
    expect(result[midnight - 1]).toMatchObject({ time: '23:59', price: 26920 })
    expect(result[midnight]).toMatchObject({ time: '00:00', price: 26930 })
    expect(result.find(item => item.time === '12:00')?.price).toBe(26910)
    expect(result.at(-1)?.price).toBeNull()
    expect(createTimelineFromBeticks('0|86400')).toBeNull()
  })
  it('builds a fixed 241-tick trading timeline', () => {
    expect(INTRADAY_TIMELINE).toHaveLength(INTRADAY_TICK_COUNT)
    expect(INTRADAY_TIMELINE[0]).toBe('09:30')
    expect(INTRADAY_TIMELINE[120]).toBe('11:30')
    expect(INTRADAY_TIMELINE[121]).toBe('13:01')
    expect(INTRADAY_TIMELINE.at(-1)).toBe('15:00')
  })

  it('supports Eastmoney overseas index timelines from beticks', () => {
    const timeline = createTimelineFromBeticks('28800|28800|52200|28800|52200')
    expect(timeline).toHaveLength(391)
    expect(timeline?.[0]).toBe('08:00')
    expect(timeline?.at(-1)).toBe('14:30')

    const result = normalizeIntradayTrendPoints([
      point('2026-07-23 08:00', 6963.35),
      point('2026-07-23 09:25', 6980.12),
      point('2026-07-23 14:30', 7012.34)
    ], { timeline: timeline ?? [], foldAfternoonOpen: false })

    expect(result[0]).toMatchObject({ time: '08:00', price: 6963.35 })
    expect(result[85]).toMatchObject({ time: '09:25', price: 6980.12 })
    expect(result.at(-1)).toMatchObject({ time: '14:30', price: 7012.34 })
  })
  it('filters pre-open and lunch-break points and keeps future ticks empty', () => {
    const result = normalizeIntradayTrendPoints([
      point('2026-07-23 09:25', 9.9),
      point('2026-07-23 09:30', 10),
      point('2026-07-23 11:31', 10.2),
      point('2026-07-23 13:00', 10.3),
      point('2026-07-23 15:00', 10.8)
    ])

    expect(result).toHaveLength(241)
    expect(result[0]).toMatchObject({ time: '09:30', price: 10 })
    expect(result.find(item => item.time === '09:25')).toBeUndefined()
    expect(result.find(item => item.time === '11:31')).toBeUndefined()
    expect(result[121]).toMatchObject({ time: '13:01', price: 10.3 })
    expect(result.at(-1)).toMatchObject({ time: '15:00', price: 10.8 })
    expect(result[1]).toMatchObject({ time: '09:31', price: null })
  })
})
