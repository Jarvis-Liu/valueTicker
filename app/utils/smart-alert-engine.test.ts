import { expect, it } from 'vitest'
import type { NormalizedQuote } from '../services/quotes/types'
import type { SecurityAlerts, SecurityItem } from '~~/shared/types/stock'
import { SmartAlertEngine } from './smart-alert-engine'
import { copySmartSettings, defaultSmartSettings, validThreshold } from './smart-alerts'

const security: SecurityItem = {
  securityId: 'SSE:600865', exchange: 'SSE', code: '600865', name: '百大集团',
  securityType: 'STOCK', board: 'MAIN', boardLabel: '', pricePrecision: 2, providerSymbols: {}
}
const alerts: SecurityAlerts = {
  securityId: security.securityId, updatedAt: '',
  rules: [{ type: 'PRICE_UPPER', enabled: true, value: 120, note: '' }]
}
const start = Date.parse('2026-12-17T10:00:00+08:00')

/** 构造独立 Worker 状态。@returns 可调设置和顺序回放方法。 */
function setup() {
  const engine = new SmartAlertEngine()
  const settings = defaultSmartSettings()
  /**
   * 回放单次报价，默认最高最低均为现价。
   * @param seconds 起始后的秒数。
   * @param price 当前价格。
   * @param overrides 指定行情字段。
   * @param config 当前自定义规则。
   * @returns 智能异动事件。
   */
  function tick(seconds: number, price: number, overrides: Partial<NormalizedQuote> = {}, config = alerts) {
    const now = start + seconds * 1000
    const quote: NormalizedQuote = {
      securityId: security.securityId, price, high: price, low: price, open: price, status: 'TRADING',
      sourceTimeMs: now, updatedAt: '', provider: 'TENCENT', providerCode: security.code, providerMarket: 1,
      providerName: security.name, change: 0, changePercent: 0, volume: 0, amount: 0, turnoverRate: 0,
      previousClose: 100, totalMarketValue: 0, peTtm: 0, ...overrides
    }
    return engine.evaluate(quote, security, config, settings, 5000, now)
  }
  return { tick, settings, engine }
}

/** 校验总开关默认值、关闭持久化及草稿隔离；无返回值。 */
it('默认全开，复制偏好不会覆盖手动关闭', () => {
  const settings = defaultSmartSettings()
  expect(settings.enabled).toBe(true)
  const copy = copySmartSettings(settings)
  copy.enabled = false
  copy.rapidRise.enabled = false
  expect(copySmartSettings(JSON.parse(JSON.stringify(copy)))).toEqual(copy)
  expect(settings.rapidRise.enabled).toBe(true)
  expect([0, -1, '', 0.001, Infinity].some(validThreshold)).toBe(false)
})

/** 校验自定义覆盖、首批、等号和恢复阈值；无返回值。 */
it('高点回落只提醒一次，降至阈值六成后恢复', () => {
  const { tick } = setup()
  expect(tick(0, 97, { high: 100 })).toEqual([])
  expect(tick(5, 96, { high: 100 })).toEqual([])
  tick(10, 98.2, { high: 100 })
  expect(tick(15, 97.01, { high: 100 })).toEqual([])
  expect(tick(20, 97, { high: 100 })[0]?.title).toContain('最高回落 3.00%')
  tick(25, 97.2, { high: 100 })
  expect(tick(30, 96, { high: 100 })).toEqual([])
})

/** 验证无规则、关闭、无效源时间和禁用条件不会触发；无返回值。 */
it('仅处理已开启规则的有效报价，低点反弹与自定义目标无关', () => {
  const { tick, settings } = setup()
  tick(0, 100)
  expect(tick(5, 103, { low: 100 }, { ...alerts, rules: [] })).toEqual([])
  expect(tick(6, 103, { low: 100 }, { ...alerts, rules: [{ ...alerts.rules[0]!, enabled: false }] })).toEqual([])
  expect(tick(10, 103, { low: 100, sourceTimeMs: undefined })).toEqual([])
  expect(tick(11, 103, { low: 100, status: 'STALE' })).toEqual([])
  settings.enabled = false
  expect(tick(12, 103, { low: 100 })).toEqual([])
  settings.enabled = true
  expect(tick(15, 100)).toEqual([])
  expect(tick(20, 103, { low: 100 })[0]?.title).toContain('最低反弹 3.00%')
  settings.highDrawdown.enabled = false
  expect(tick(25, 97, { high: 100 })).toEqual([])
})

/** 回放双向短窗边界和断档；无返回值。 */
it('按源时间累计五分钟，不重复触发或跨断档计算', () => {
  for (const price of [98, 102]) {
    const { tick } = setup()
    for (let t = 0; t < 300; t += 5) expect(tick(t, 100)).toEqual([])
    expect(tick(300, price)[0]?.tone).toBe(price > 100 ? 'up' : 'down')
    expect(tick(305, price)).toEqual([])
    expect(tick(605, 120)).toEqual([])
    expect(tick(10800, 97, { high: 100 })).toEqual([])
  }
})

/** 缺口超过两个轮询周期及抖动容差后重新累计；无返回值。 */
it('不跨中间缺样的五分钟窗口计算，也不采纳过期报价', () => {
  const { tick } = setup()
  for (let t = 0; t < 300; t += 5) {
    if (t < 90 || t > 110) tick(t, 100)
  }
  expect(tick(300, 105)).toEqual([])
  expect(tick(305, 105, { low: 100, sourceTimeMs: start + 240000 })).toEqual([])
})

/** 校验最后一条规则移除后释放基准；无返回值。 */
it('移除证券或规则后重新校准', () => {
  const { engine, tick } = setup()
  tick(0, 100)
  engine.prune([security], {})
  expect(tick(5, 103, { low: 100 })).toEqual([])
  engine.prune([], { [security.securityId]: alerts })
  expect(tick(10, 97, { high: 100 })).toEqual([])
})
