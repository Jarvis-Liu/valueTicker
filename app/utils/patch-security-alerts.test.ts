/** @file 验证精简保存响应下的局部更新：清空、保留、数字更新及不修改其他证券配置。 */
import { describe, expect, it } from 'vitest'
import { patchSecurityAlerts } from './patch-security-alerts'
import type { AlertRule, UserStockConfig } from '~~/shared/types/stock'

/** 用于确认清空成本不会删除原有提醒规则。 */
const rules: AlertRule[] = [{ type: 'PRICE_UPPER', enabled: true, value: 208, note: 'signal' }]
/**
 * 创建不依赖真实用户的配置样本。
 * @returns 当前成本为 1 且包含其他证券的配置。
 */
function config(): UserStockConfig {
  return { schemaVersion: 2, configVersion: 1, userId: 'test', updatedAt: '2026-01-01T00:00:00Z', groups: [], alerts: {
    'SZSE:300502': { securityId: 'SZSE:300502', rules, costPrice: 1, updatedAt: '2026-01-01T00:00:00Z' },
    'SSE:600000': { securityId: 'SSE:600000', rules: [], costPrice: 10, updatedAt: '2026-01-01T00:00:00Z' }
  } }
}

describe('confirmed alert patch', () => {
  it('clears cost while preserving rules, other securities and the original object', () => {
    const original = config()
    const saved = patchSecurityAlerts(original, 'SZSE:300502', rules, null, 2)
    expect(saved.alerts['SZSE:300502']).not.toHaveProperty('costPrice')
    expect(saved.alerts['SZSE:300502']?.rules).toEqual(rules)
    expect(saved.alerts['SSE:600000']).toEqual(original.alerts['SSE:600000'])
    expect(original.alerts['SZSE:300502']?.costPrice).toBe(1)
    expect(saved.configVersion).toBe(2)
    expect(saved.groups).toBe(original.groups)
  })
  it('preserves the newest loaded cost when omitted during a conflict retry', () => {
    const reloaded = config()
    reloaded.alerts['SZSE:300502']!.costPrice = 15
    expect(patchSecurityAlerts(reloaded, 'SZSE:300502', rules, undefined, 3).alerts['SZSE:300502']?.costPrice).toBe(15)
    expect(patchSecurityAlerts(reloaded, 'SZSE:300502', rules, null, 3).alerts['SZSE:300502']).not.toHaveProperty('costPrice')
  })
  it('updates numeric cost and removes an empty alert record only after clearing its cost', () => {
    expect(patchSecurityAlerts(config(), 'SZSE:300502', [], 12.345, 2).alerts['SZSE:300502']?.costPrice).toBe(12.345)
    expect(patchSecurityAlerts(config(), 'SZSE:300502', [], null, 2).alerts).not.toHaveProperty('SZSE:300502')
  })
})
