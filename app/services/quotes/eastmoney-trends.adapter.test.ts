/** @file 验证海外期货分时适配：原生时间轴、空点补齐、无效时段拒绝及概览位置；不请求真实接口。 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchEastmoneyIntradayTrend } from './eastmoney-trends.adapter'
import { MARKET_INDEX_SECURITIES } from '../../utils/market-indices'

/** 韩国指数后方新增的期货概览品种，沿用真实配置做回归。 */
const future = MARKET_INDEX_SECURITIES.find(item => item.securityId === 'FUTURES:NQ00Y')!

afterEach(() => vi.unstubAllGlobals())

describe('Eastmoney futures overview trend', () => {
  it('places futures below KOSPI and normalizes the upstream cross-midnight session', async () => {
    expect(MARKET_INDEX_SECURITIES.indexOf(future)).toBe(MARKET_INDEX_SECURITIES.findIndex(item => item.code === 'KS11') + 1)
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      rc: 0,
      data: { preClose: 26937.75, beticks: '25200|25200|108000|25200|108000', trends: [
        '2026-12-07 07:00,26962.84,26962.84,26962.84,26962.84,0,0,0',
        '2026-12-07 12:00,26910,26910,26910,26910,0,0,0'
      ] }
    }) })
    vi.stubGlobal('fetch', fetch)
    const result = await fetchEastmoneyIntradayTrend(future)
    const url = fetch.mock.calls[0]![0] as URL
    expect(url.searchParams.get('secid')).toBe('103.NQ00Y')
    expect(url.searchParams.get('ndays')).toBe('1')
    expect(result.points).toHaveLength(1381)
    expect(result.points[0]?.price).toBe(26962.84)
    expect(result.points.find(point => point.time === '12:00')?.price).toBe(26910)
    expect(result.points.at(-1)).toMatchObject({ time: '06:00', price: null })
    expect(result.previousClose).toBe(26937.75)
  })

  it('never silently applies the A-share axis when the futures session is missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ rc: 0, data: { trends: [] } }) }))
    await expect(fetchEastmoneyIntradayTrend(future)).rejects.toThrow('期货分时时段缺失或无效')
  })
})
