import { fetchEastmoneyQuotes } from '../services/quotes/eastmoney.adapter'
import { fetchTencentQuotes } from '../services/quotes/tencent.adapter'
import { fetchEastmoneyIntradayTrend } from '../services/quotes/eastmoney-trends.adapter'
import { fetchTencentIntradayTrend } from '../services/quotes/tencent-trends.adapter'
import { resolveQuoteProvider } from '../services/quotes/provider-routing'
import { evaluateQuoteAlerts } from '../utils/alert-engine'
import { SmartAlertEngine } from '../utils/smart-alert-engine'
import { defaultSmartSettings } from '../utils/smart-alerts'
import { getMarketSessionState, getNextAutomaticRefreshAt, isContinuousAuction } from '../utils/market-calendar'
import { shouldRefreshTrendAfterActivation } from '../utils/trend-refresh-policy'
import type { QuoteProviderMode, QuoteWorkerRequest, QuoteWorkerResponse, SecurityIntradayTrend } from '../services/quotes/types'
import type { SecurityAlerts, SecurityItem } from '~~/shared/types/stock'

let securities: SecurityItem[] = []
let trendSecurities: SecurityItem[] = []
let alertConfigs: Record<string, SecurityAlerts> = {}
const alertBaselinePending = new Set<string>()
let quoteTimer: ReturnType<typeof setTimeout> | undefined
let trendTimer: ReturnType<typeof setTimeout> | undefined
let running = false
let paused = false
let windowActive = false
let suppressNextAlerts = false
let trendRefreshInFlight = false
let trendRefreshPending = false
let trendRefreshPendingForce = false
const trendRefreshWaiters: Array<() => void> = []
let trendRequestVersion = 0
let lastTrendRefreshedAt = 0
let providerMode: QuoteProviderMode = 'MIXED'
let pollingIntervalMs = 5000
let smartSettings = defaultSmartSettings()
const smartEngine = new SmartAlertEngine()
let smartVersion = 0

/** 使在途旧批次失效并释放异动样本。@returns 无返回值。 */
function resetSmartAlerts() {
  smartVersion++
  smartEngine.reset()
}

/**
 * 分发监测指令，智能异动设置独立于用户规则。
 * @param event 主线程消息。
 * @returns 指令处理完成的 Promise。
 */
self.onmessage = async (event: MessageEvent<QuoteWorkerRequest>) => {
  const message = event.data
  if (message.type === 'UPDATE_SMART_ALERTS') {
    smartSettings = message.settings
    resetSmartAlerts()
    return
  }

  if (message.type === 'START' || message.type === 'UPDATE_SECURITIES') {
    securities = message.securities
    if (message.type === 'START') {
      smartSettings = message.smartAlerts ?? defaultSmartSettings()
      resetSmartAlerts()
    } else {
      smartVersion++
      smartEngine.prune(securities, alertConfigs)
    }
    if (message.providerMode) providerMode = message.providerMode
    if (message.type === 'START' && message.alerts) alertConfigs = message.alerts
    if (message.type === 'START') pollingIntervalMs = normalizePollingInterval(message.pollingIntervalMs)
    suppressNextAlerts = true
    if (message.type === 'START') {
      alertBaselinePending.clear()
      running = true
      paused = false
    }
    if (running) await refreshQuotes()
    scheduleQuotes()
    return
  }

  if (message.type === 'UPDATE_PROVIDER_MODE') {
    resetSmartAlerts()
    providerMode = message.providerMode
    suppressNextAlerts = true
    trendRequestVersion += 1
    await refreshQuotes()
    await refreshTrends(true)
    scheduleQuotes()
    scheduleTrends()
    return
  }

  if (message.type === 'UPDATE_POLLING_INTERVAL') {
    pollingIntervalMs = normalizePollingInterval(message.pollingIntervalMs)
    scheduleQuotes()
    return
  }

  if (message.type === 'UPDATE_ALERTS') {
    const securityIds = new Set([...Object.keys(alertConfigs), ...Object.keys(message.alerts)])
    for (const securityId of securityIds) {
      if (alertRulesFingerprint(alertConfigs[securityId]) !== alertRulesFingerprint(message.alerts[securityId])) {
        alertBaselinePending.add(securityId)
      }
    }
    alertConfigs = message.alerts
    smartVersion++
    smartEngine.prune(securities, alertConfigs)
    return
  }

  if (message.type === 'UPDATE_TREND_SECURITIES') {
    const securitiesChanged = !hasSameSecurityIds(trendSecurities, message.securities)
    trendSecurities = message.securities
    if (!securitiesChanged) return

    trendRequestVersion += 1
    // 首次进入或切换分组属于主动请求：休市也拉取一次当日分时；后续自动刷新仍只在连续竞价时段执行。
    if (running && windowActive) await refreshTrends(true)
    scheduleTrends()
    return
  }

  if (message.type === 'UPDATE_WINDOW_ACTIVITY') {
    const wasWindowActive = windowActive
    windowActive = message.active
    // 活跃状态仅影响自动轮询；不能废弃进入页面时已发出的强制趋势请求。
    if (isContinuousAuction() && shouldRefreshTrendAfterActivation(wasWindowActive, windowActive, lastTrendRefreshedAt)) {
      await refreshTrends()
    }
    scheduleTrends()
    return
  }

  if (message.type === 'STOP') {
    resetSmartAlerts()
    running = false
    trendRequestVersion += 1
    trendRefreshPending = false
    trendRefreshPendingForce = false
    clearQuoteTimer()
    clearTrendTimer()
    post({ type: 'STATUS', status: 'IDLE' })
    return
  }

  if (message.type === 'PAUSE') {
    resetSmartAlerts()
    paused = true
    clearQuoteTimer()
    clearTrendTimer()
    post({ type: 'STATUS', status: 'PAUSED' })
    return
  }

  if (message.type === 'RESUME') {
    paused = false
    suppressNextAlerts = true
    if (isContinuousAuction()) await refreshQuotes()
    else postMarketStatus()
    scheduleQuotes()
    scheduleTrends()
    return
  }

  if (message.type === 'REFRESH_SECURITIES') {
    // 分组切换的行情快照与趋势订阅分离；趋势统一由 UPDATE_TREND_SECURITIES 驱动，避免双请求竞态。
    await refreshQuotes(message.securities)
    return
  }

  if (message.type === 'FORCE_REFRESH') {
    try {
      await refreshQuotes()
      await refreshTrends(true)
    } finally {
      scheduleQuotes()
      scheduleTrends()
      // 手动刷新由 requestId 确认完成，页面 Loading 不再依赖固定时长猜测。
      post({ type: 'REFRESH_COMPLETED', requestId: message.requestId })
    }
  }
}

/**
 * 刷新行情，智能异动仅采集全量订阅，切组快照不推进五分钟窗口。
 * @param nextSecurities 当前批次，默认全部订阅。
 * @returns 报价与提醒处理完成的 Promise。
 */
async function refreshQuotes(nextSecurities = securities) {
  if (!running || !nextSecurities.length) {
    postMarketStatus()
    return
  }

  try {
    const startedAt = Date.now()
    const version = smartVersion
    const trackSmart = !paused && nextSecurities === securities && smartSettings.enabled
    const quotes = await fetchQuotes(nextSecurities)
    post({ type: 'METRICS', providerLatencyMs: Date.now() - startedAt })
    post({ type: 'QUOTE_SNAPSHOT', quotes, securityIds: nextSecurities.map(item => item.securityId) })

    const now = Date.now()
    if (!isContinuousAuction() || paused || !running) {
      suppressNextAlerts = true
    } else {
      const securitiesById = new Map(nextSecurities.map(security => [security.securityId, security]))
      for (const quote of quotes) {
        const security = securitiesById.get(quote.securityId)
        if (security && trackSmart && version === smartVersion) {
          const smartEvents = smartEngine.evaluate(quote, security, alertConfigs[quote.securityId], smartSettings, pollingIntervalMs, now)
          for (const event of smartEvents) post({ type: 'ALERT_TRIGGERED', event })
        }
        // 新增、启用或修改规则后的第一批行情只为该证券建立基准，不影响其他证券正常提醒。
        if (suppressNextAlerts || alertBaselinePending.has(quote.securityId)) continue
        const events = evaluateQuoteAlerts(quote, security, alertConfigs[quote.securityId])
        for (const alertEvent of events) post({ type: 'ALERT_TRIGGERED', event: alertEvent })
      }
      suppressNextAlerts = false
    }

    for (const quote of quotes) alertBaselinePending.delete(quote.securityId)

    post({ type: 'STATUS', status: quotes.length ? currentMonitorStatus() : 'STALE' })
  } catch (error) {
    post({ type: 'METRICS', providerLatencyMs: null })
    post({ type: 'ERROR', message: error instanceof Error ? error.message : '行情请求失败' })
    post({ type: 'STATUS', status: 'ERROR' })
  }
}

/**
 * 串行执行分时批次并报告加载状态，已有任务期间合并后续请求。
 * @param force 是否允许在非自动刷新时段执行一次主动刷新。
 * @returns 批次结束后完成；成功、失败或结果失效都会清除本批次 loading。
 */
async function refreshTrends(force = false) {
  const canAutomaticallyRefresh = !paused && windowActive && isContinuousAuction()
  if (!running || !trendSecurities.length || (!force && !canAutomaticallyRefresh)) return
  if (trendRefreshInFlight) {
    // 不丢弃请求期间到达的新分组/Provider 任务；当前请求结束后只补发一次最新快照。
    trendRefreshPending = true
    trendRefreshPendingForce ||= force
    await new Promise<void>(resolve => trendRefreshWaiters.push(resolve))
    return
  }

  trendRefreshInFlight = true
  const requestVersion = trendRequestVersion
  const requestedSecurities = [...trendSecurities]
  const requestedSecurityIds = requestedSecurities.map(item => item.securityId)
  post({ type: 'TREND_LOADING', securityIds: requestedSecurityIds, loading: true })

  try {
    const trends = await fetchIntradayTrends(requestedSecurities)
    lastTrendRefreshedAt = Date.now()
    if (requestVersion !== trendRequestVersion || (!force && (!windowActive || !isContinuousAuction()))) return
    post({ type: 'TREND_SNAPSHOT', trends, securityIds: requestedSecurities.map(item => item.securityId) })
  } finally {
    post({ type: 'TREND_LOADING', securityIds: requestedSecurityIds, loading: false })
    trendRefreshInFlight = false
    if (trendRefreshPending) {
      const pendingForce = trendRefreshPendingForce
      trendRefreshPending = false
      trendRefreshPendingForce = false
      await refreshTrends(pendingForce)
    } else {
      for (const resolve of trendRefreshWaiters.splice(0)) resolve()
    }
  }
}

async function fetchIntradayTrends(nextSecurities: SecurityItem[]) {
  const results: SecurityIntradayTrend[] = []
  let index = 0

  async function consume() {
    while (index < nextSecurities.length) {
      const security = nextSecurities[index++]!
      try {
        results.push(await fetchIntradayTrend(security))
      } catch {
        results.push({
          securityId: security.securityId,
          tradeDate: null,
          previousClose: Number.NaN,
          openingPrice: Number.NaN,
          points: [],
          updatedAt: '',
          provider: resolveQuoteProvider(security, providerMode),
          status: 'ERROR'
        })
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, nextSecurities.length) }, consume))
  return results
}

function fetchQuotes(nextSecurities: SecurityItem[]) {
  if (providerMode === 'TENCENT') return fetchTencentQuotes(nextSecurities)
  if (providerMode === 'EASTMONEY') return fetchEastmoneyQuotes(nextSecurities)

  const tencentSecurities: SecurityItem[] = []
  const eastmoneySecurities: SecurityItem[] = []
  for (const security of nextSecurities) {
    const target = resolveQuoteProvider(security, providerMode) === 'EASTMONEY' ? eastmoneySecurities : tencentSecurities
    target.push(security)
  }

  return fetchMixedQuotes(tencentSecurities, eastmoneySecurities)
}

async function fetchMixedQuotes(tencentSecurities: SecurityItem[], eastmoneySecurities: SecurityItem[]) {
  const requests = [
    tencentSecurities.length ? fetchTencentQuotes(tencentSecurities) : null,
    eastmoneySecurities.length ? fetchEastmoneyQuotes(eastmoneySecurities) : null
  ].filter((request): request is Promise<Awaited<ReturnType<typeof fetchTencentQuotes>>> => request !== null)
  const results = await Promise.allSettled(requests)
  const quotes = results.flatMap(result => result.status === 'fulfilled' ? result.value : [])

  if (results.length && results.every(result => result.status === 'rejected')) {
    throw new Error('混合行情数据源均请求失败')
  }

  return quotes
}

function fetchIntradayTrend(security: SecurityItem) {
  return resolveQuoteProvider(security, providerMode) === 'EASTMONEY'
    ? fetchEastmoneyIntradayTrend(security)
    : fetchTencentIntradayTrend(security)
}

function hasSameSecurityIds(left: SecurityItem[], right: SecurityItem[]) {
  return left.length === right.length && left.every((security, index) => security.securityId === right[index]?.securityId)
}

function scheduleQuotes() {
  clearQuoteTimer()
  if (!running || paused) return

  const nextRunAt = getNextAutomaticRefreshAt(new Date(), pollingIntervalMs)
  quoteTimer = setTimeout(async () => {
    if (!running || paused) return
    await refreshQuotes()
    scheduleQuotes()
  }, Math.max(0, nextRunAt.getTime() - Date.now()))
  postMarketStatus()
}

function scheduleTrends() {
  clearTrendTimer()
  if (!running || paused || !windowActive || !trendSecurities.length) return

  const nextRunAt = getNextAutomaticRefreshAt(new Date(), 60_000)
  trendTimer = setTimeout(async () => {
    if (running && !paused && windowActive && isContinuousAuction()) await refreshTrends()
    scheduleTrends()
  }, Math.max(0, nextRunAt.getTime() - Date.now()))
}

function currentMonitorStatus() {
  return isContinuousAuction() ? 'RUNNING' : 'MARKET_CLOSED'
}

function postMarketStatus() {
  if (!paused && running) post({ type: 'STATUS', status: currentMonitorStatus(), message: getMarketSessionState().label })
}

function clearQuoteTimer() {
  if (quoteTimer) clearTimeout(quoteTimer)
  quoteTimer = undefined
}

function clearTrendTimer() {
  if (trendTimer) clearTimeout(trendTimer)
  trendTimer = undefined
}

function normalizePollingInterval(value?: number) {
  if (!Number.isFinite(value)) return 5000
  return Math.max(5000, Math.floor(value as number))
}

function alertRulesFingerprint(alerts: SecurityAlerts | undefined) {
  const rules = (alerts?.rules ?? [])
    .map(rule => `${rule.type}:${rule.enabled ? 1 : 0}:${rule.value}`)
    .sort()
  return JSON.stringify(rules)
}

function post(message: QuoteWorkerResponse) {
  self.postMessage(message)
}
