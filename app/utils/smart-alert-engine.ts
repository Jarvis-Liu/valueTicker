import type { NormalizedQuote, SmartAlertEvent } from '../services/quotes/types'
import type { SecurityAlerts, SecurityItem } from '~~/shared/types/stock'
import { isRankTradingDay } from '~~/shared/utils/rank-trading-calendar'
import { hasActiveRules, smartKinds, smartLabels, type SmartKind, type SmartSettings } from './smart-alerts'

interface Sample { time: number, price: number }
interface State {
  last: number
  samples: Sample[]
  latched: Set<SmartKind>
}
const WINDOW = 300_000

/**
 * 使用上海时间划分交易日和午间边界，已知休市日不监测。
 * @param ms Unix 毫秒。
 * @returns 当前连续交易段标识，非交易时段返回空串。
 */
export function smartSession(ms: number) {
  const local = new Date(ms + 8 * 3600_000)
  if (!Number.isFinite(local.getTime()) || [0, 6].includes(local.getUTCDay())) return ''
  const day = local.toISOString().slice(0, 10)
  if (isRankTradingDay(day) === false) return ''
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes()
  if (minute >= 570 && minute < 690) return day + 'AM'
  return minute >= 780 && minute < 900 ? day + 'PM' : ''
}

/** 仅在当前 Worker 会话内保留按证券隔离的短窗和触发锁。 */
export class SmartAlertEngine {
  private states = new Map<string, State>()
  private session = ''

  /** 清空所有样本和触发锁。@returns 无返回值。 */
  reset() {
    this.states.clear()
    this.session = ''
  }

  /**
   * 移除失去订阅或最后一条开启规则的证券。
   * @param securities 全量去重订阅。
   * @param alerts 用户自定义提醒。
   * @returns 无返回值，其他证券窗口不变。
   */
  prune(securities: SecurityItem[], alerts: Record<string, SecurityAlerts>) {
    const ids = new Set(securities.map(item => item.securityId))
    for (const id of this.states.keys()) {
      if (!ids.has(id) || !hasActiveRules(alerts[id])) this.states.delete(id)
    }
  }

  /**
   * 以源时间采样，日内首个有效样本只校准；短窗首次凑足五分钟即可判定。
   * @param quote 标准化报价。
   * @param security 对应订阅证券。
   * @param alerts 当前证券的自定义规则。
   * @param settings 浏览器智能提醒偏好。
   * @param interval 正常轮询周期（毫秒）。
   * @param now 批次接收时间戳（毫秒）。
   * @returns 每类持续异动最多一条，恢复至阈值的 60% 后可再触发。
   */
  evaluate(quote: NormalizedQuote, security: SecurityItem, alerts: SecurityAlerts | undefined, settings: SmartSettings, interval: number, now: number): SmartAlertEvent[] {
    const { securityId: id, price, high, low, sourceTimeMs: time } = quote
    if (!settings.enabled || !hasActiveRules(alerts) || security.securityId !== id) return []
    const session = smartSession(now)
    if (session !== this.session) {
      this.reset()
      this.session = session
    }
    if (!session || quote.status !== 'TRADING' || !Number.isFinite(price) || price <= 0
      || !time || time > now + 5000 || now - time > Math.max(30_000, interval * 2)
      || smartSession(time) !== session) return []
    let state = this.states.get(id)
    if (state && time <= state.last) return []
    if (!state || time - state.last > interval * 2 + 3000) {
      state = { last: 0, samples: [], latched: new Set() }
      this.states.set(id, state)
    }
    const initial = state.last === 0
    state.last = time
    const samples = state.samples
    const target = time - WINDOW
    while (samples.length && samples[0]!.time < target - interval) samples.shift()
    let previous: number | undefined
    if (settings.rapidRise.enabled || settings.rapidFall.enabled) {
      previous = samples.findLast(item => item.time <= target)?.price
      samples.push({ time, price })
    }
    const events: SmartAlertEvent[] = []
    const precision = security.pricePrecision
    const scale = 10 ** precision
    for (const kind of smartKinds) {
      const { enabled, threshold } = settings[kind]
      if (!enabled) continue
      const daily = kind === 'highDrawdown' || kind === 'lowRebound'
      const up = kind === 'lowRebound' || kind === 'rapidRise'
      const base = kind === 'highDrawdown' ? high : kind === 'lowRebound' ? low : previous
      if (!base || !Number.isFinite(base) || base <= 0) continue
      if (daily && ((high > 0 && high < price) || (low > 0 && low > price))) continue
      const units = Math.round(base * scale)
      const change = (Math.round(price * scale) - units) * (up ? 1 : -1)
      const limit = units * Math.round(threshold * 100)
      if (change * 10000 <= limit * 0.6) state.latched.delete(kind)
      if (change * 10000 < limit || state.latched.has(kind)) continue
      state.latched.add(kind)
      if (initial) continue
      const reference = daily ? (up ? '日低' : '日高') : '5 分钟前'
      events.push({
        id: `smart:${id}:${kind}:${time}`, securityId: id, triggeredAt: new Date(now).toISOString(),
        title: `【智能异动】${security.name}（${security.code}）${smartLabels[kind]} ${(change * 100 / units).toFixed(2)}%`,
        detail: `${reference} ${base.toFixed(precision)} → 现价 ${price.toFixed(precision)}`,
        tone: up ? 'up' : 'down'
      })
    }
    return events
  }
}
