import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getRankSource } from './fund-rank-source'
import { normalizeRankSource } from '~~/shared/utils/fund-flow-ranking'

const redis = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), eval: vi.fn() }))
vi.mock('../utils/redis', () => ({ getRedisClient: () => redis }))
vi.mock('../utils/api-response', () => ({
  ApiResponseError: class extends Error {
    constructor(public statusCode: number, public code: string, message: string) {
      super(message)
    }
  }
}))
const now = new Date('2026-11-30T07:05:00Z')
const payload = {
  rc: 0,
  data: { total: 5000, diff: Array.from({ length: 100 }, (_, i) => ({ f12: String(600000 + i), f13: 1, f14: `股票${i}`, f62: 1000 - i, f124: now.getTime() / 1000 })) }
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(now)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => payload }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('shared rank source cache', () => {
  it('serves fresh cache without hitting the upstream', async () => {
    redis.get.mockResolvedValueOnce({ source: normalizeRankSource(payload, now), expiresAt: now.getTime() + 60_000 })
    expect((await getRankSource()).stale).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('checks the cache again after acquiring the lock', async () => {
    redis.get.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({ source: normalizeRankSource(payload, now), expiresAt: now.getTime() + 60_000 })
    redis.set.mockResolvedValue('OK')
    await getRankSource()
    expect(fetch).not.toHaveBeenCalled()
    expect(redis.eval).toHaveBeenCalledOnce()
  })

  it('returns stale data during contention but refuses it for capture', async () => {
    redis.get.mockImplementation(async (key: string) => key.endsWith(':failed') ? null : { source: normalizeRankSource(payload, now), expiresAt: 0 })
    redis.set.mockResolvedValue(null)
    expect((await getRankSource()).stale).toBe(true)
    await expect(getRankSource(true)).rejects.toThrow()
  })

  it('validates and caches a complete response with a 60 second business expiry', async () => {
    redis.get.mockResolvedValue(null)
    redis.set.mockResolvedValue('OK')
    const result = await getRankSource()
    expect(result.source.entries).toHaveLength(100)
    expect(fetch).toHaveBeenCalledOnce()
    expect(redis.set).toHaveBeenCalledWith('value-ticker:fund-ranks:source:v1', expect.objectContaining({ expiresAt: now.getTime() + 60_000 }), { ex: 14 * 86400 })
  })

  it('keeps the stale source timestamp and sets backoff after an upstream failure', async () => {
    const source = normalizeRankSource(payload, now)
    redis.get.mockResolvedValueOnce({ source, expiresAt: 0 }).mockResolvedValueOnce(null).mockResolvedValueOnce({ source, expiresAt: 0 })
    redis.set.mockResolvedValue('OK')
    vi.mocked(fetch).mockRejectedValueOnce(new Error('network failure'))
    expect(await getRankSource()).toEqual({ source, stale: true })
    expect(redis.set).toHaveBeenCalledWith('value-ticker:fund-ranks:source:v1:failed', '1', { ex: 30 })
    expect(redis.set).not.toHaveBeenCalledWith('value-ticker:fund-ranks:source:v1', expect.anything(), expect.anything())
  })
})
