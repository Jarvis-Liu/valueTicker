/** @file 提醒保存确认型响应测试：不依赖 data/config，版本和失败校验不放宽其他接口。 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { updateStockAlertsRequest, fetchStockConfig } from './stock-config'

afterEach(() => vi.unstubAllGlobals())

describe('minimal alert save response', () => {
  it('accepts success plus version without data and sends null for clearing', async () => {
    const request = vi.fn().mockResolvedValue({ success: true, configVersion: 359 })
    vi.stubGlobal('$fetch', request)
    expect(await updateStockAlertsRequest('SZSE:300502', [], null, 358)).toEqual({ configVersion: 359 })
    expect(request.mock.calls[0]![1].body).toEqual({ rules: [], costPrice: null })
  })
  it('rejects missing version and preserves business conflict errors', async () => {
    const request = vi.fn().mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false, error: { code: 'CONFIG_VERSION_CONFLICT', message: 'conflict' } })
    vi.stubGlobal('$fetch', request)
    await expect(updateStockAlertsRequest('SZSE:300502', [], null, 1)).rejects.toThrow('配置版本')
    await expect(updateStockAlertsRequest('SZSE:300502', [], null, 1)).rejects.toMatchObject({ apiError: { code: 'CONFIG_VERSION_CONFLICT' } })
  })
  it('still requires data for full configuration reads', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({ success: true, configVersion: 2 }))
    await expect(fetchStockConfig()).rejects.toThrow('请求失败')
  })
})
