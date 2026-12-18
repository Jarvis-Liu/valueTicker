import type { MonitorAlertEvent, NormalizedQuote, MonitorStatus, QuoteAlertEvent, SecurityIntradayTrend } from '~/services/quotes/types'

import type { AlertNotification } from '~/types/market'

export const useMarketStore = defineStore('market', () => {
  const quotes = ref<Record<string, NormalizedQuote>>({})
  const intradayTrends = ref<Record<string, SecurityIntradayTrend>>({})
  /** 实际处于分时请求批次中的证券；独立于已有曲线，刷新时保留原图。 */
  const trendLoading = ref<Record<string, boolean>>({})
  const alertNotifications = ref<AlertNotification[]>([])
  const status = ref<MonitorStatus>('IDLE')
  const errorMessage = ref('')
  const lastUpdatedAt = ref<string | null>(null)
  const providerLatencyMs = ref<number | null>(null)

  function updateQuotes(nextQuotes: NormalizedQuote[], requestedSecurityIds?: string[]) {
    if (requestedSecurityIds) {
      const requested = new Set(requestedSecurityIds)
      const returned = new Set(nextQuotes.map(quote => quote.securityId))
      quotes.value = Object.fromEntries(Object.entries(quotes.value).filter(([securityId]) => {
        return !requested.has(securityId) || returned.has(securityId)
      }))
    }

    for (const quote of nextQuotes) quotes.value[quote.securityId] = quote
    const latestBatchUpdatedAt = nextQuotes
      .map(quote => quote.updatedAt)
      .filter(Boolean)
      .sort()
      .at(-1)
    if (latestBatchUpdatedAt && (!lastUpdatedAt.value || latestBatchUpdatedAt > lastUpdatedAt.value)) {
      lastUpdatedAt.value = latestBatchUpdatedAt
    }
  }

  function updateTrends(nextTrends: SecurityIntradayTrend[], requestedSecurityIds?: string[]) {
    if (requestedSecurityIds) {
      const requested = new Set(requestedSecurityIds)
      const returned = new Set(nextTrends.map(trend => trend.securityId))
      intradayTrends.value = Object.fromEntries(Object.entries(intradayTrends.value).filter(([securityId]) => {
        return !requested.has(securityId) || returned.has(securityId)
      }))
    }

    for (const trend of nextTrends) intradayTrends.value[trend.securityId] = trend
  }

  /**
   * 更新一批证券的分时加载状态，结束时移除对应标记而不清空曲线。
   * @param securityIds 本次分时批次涉及的证券 ID。
   * @param loading 是否仍在请求中。
   * @returns 无返回值；不影响其他批次或证券的状态。
   */
  function setTrendLoading(securityIds: string[], loading: boolean) {
    const next = { ...trendLoading.value }
    for (const securityId of securityIds) {
      if (loading) next[securityId] = true
      else Reflect.deleteProperty(next, securityId)
    }
    trendLoading.value = next
  }

  /**
   * Worker 停止或异常时清空分时加载状态，避免图表持续转圈。
   * @returns 无返回值；不删除已获取的曲线数据。
   */
  function clearTrendLoading() {
    trendLoading.value = {}
  }

  function setStatus(nextStatus: MonitorStatus, message = '') {
    status.value = nextStatus
    errorMessage.value = message
  }

  function setProviderLatency(nextLatencyMs: number | null) {
    providerLatencyMs.value = nextLatencyMs
  }

  function clearQuotes(securityIds: string[]) {
    const removed = new Set(securityIds)
    quotes.value = Object.fromEntries(Object.entries(quotes.value).filter(([securityId]) => !removed.has(securityId)))
  }

  /**
   * 追加最近提醒，不依赖桌面授权。
   * @param event 自定义或智能异动事件。
   * @returns 无返回值，保留最近二十条。
   */
  function addAlertEvent(event: MonitorAlertEvent) {
    alertNotifications.value = [
      toAlertNotification(event),
      ...alertNotifications.value
    ].slice(0, 20)
  }

  function clearAlertNotifications() {
    alertNotifications.value = []
  }

  /**
   * 重置本地行情、分时加载状态及提醒记录，用于退出登录等会话清理。
   * @returns 无返回值；不直接停止 Worker，由调用方管理监测生命周期。
   */
  function reset() {
    quotes.value = {}
    intradayTrends.value = {}
    clearTrendLoading()
    alertNotifications.value = []
    status.value = 'IDLE'
    errorMessage.value = ''
    lastUpdatedAt.value = null
    providerLatencyMs.value = null
  }

  return { quotes, intradayTrends, trendLoading, alertNotifications, status, errorMessage, lastUpdatedAt, providerLatencyMs, updateQuotes, updateTrends, setTrendLoading, clearTrendLoading, setStatus, setProviderLatency, clearQuotes, addAlertEvent, clearAlertNotifications, reset }
})

/**
 * 统一站内通知展示格式。
 * @param event Worker 提醒事件。
 * @returns 带本地时间的列表记录。
 */
function toAlertNotification(event: MonitorAlertEvent): AlertNotification {
  if ('title' in event) return { id: event.id, title: event.title, detail: event.detail, tone: event.tone, time: formatTime(event.triggeredAt) }
  const ruleName = getRuleName(event.rule.type)
  const unit = event.rule.type.startsWith('PRICE') ? '元' : '%'
  const tone = event.rule.type.endsWith('UPPER') ? 'up' : 'down'

  return {
    id: event.id,
    title: `${event.securityName}（${event.code}）${ruleName} ${formatRuleValue(event)}${unit}`,
    detail: `当前价格 ${formatPrice(event.price, event.pricePrecision)}，涨跌幅 ${formatSigned(event.changePercent)}%${event.rule.note ? `｜${event.rule.note}` : ''}`,
    time: formatTime(event.triggeredAt),
    tone
  }
}

function getRuleName(type: QuoteAlertEvent['rule']['type']) {
  if (type === 'PRICE_UPPER') return '价格涨至'
  if (type === 'PRICE_LOWER') return '价格跌至'
  if (type === 'CHANGE_UPPER') return '涨幅超过'
  return '跌幅超过'
}

/** 站内提醒与系统通知共用证券精度：普通证券两位，ETF 等三位。 */
function formatPrice(value: number, precision: QuoteAlertEvent['pricePrecision']) {
  return Number.isFinite(value) ? value.toFixed(precision) : '--'
}

function formatRuleValue(event: QuoteAlertEvent) {
  return event.rule.type.startsWith('PRICE') ? formatPrice(event.rule.value, event.pricePrecision) : event.rule.value
}
function formatSigned(value: number) {
  if (!Number.isFinite(value)) return '--'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`
}

function formatTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '--'
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`
}
