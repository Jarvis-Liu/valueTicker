import type { SecurityAlerts, SecurityItem } from '~~/shared/types/stock'
import type { QuoteProviderMode, QuoteWorkerRequest, QuoteWorkerResponse } from '~/services/quotes/types'
import type { Ref } from 'vue'
import { copySmartSettings, type SmartSettings } from '../utils/smart-alerts'

const FORCE_REFRESH_TIMEOUT_MS = 30_000

/**
 * 管理 Worker 与提醒派发。
 * @param systemNotificationsBlocked 编辑期间是否屏蔽系统通知。
 * @returns 行情与设置控制器。
 */
export function useQuoteMonitor(systemNotificationsBlocked?: Readonly<Ref<boolean>>) {
  const marketStore = useMarketStore()
  const browserNotifications = useBrowserNotifications()
  const worker = shallowRef<Worker | null>(null)
  const pendingRefreshes = new Map<string, PendingRefresh>()
  let refreshSequence = 0

  /**
   * 按需创建 Worker 并同步行情、分时数据及实际加载状态到 Store。
   * @returns 当前可复用的 Worker；异常事件会清理未完成的分时加载标记。
   */
  function ensureWorker() {
    if (!worker.value) {
      worker.value = new Worker(new URL('../workers/quote-monitor.worker.ts', import.meta.url), { type: 'module' })
      worker.value.onmessage = (event: MessageEvent<QuoteWorkerResponse>) => {
        const message = event.data
        if (message.type === 'QUOTE_SNAPSHOT') marketStore.updateQuotes(message.quotes, message.securityIds)
        if (message.type === 'TREND_SNAPSHOT') marketStore.updateTrends(message.trends, message.securityIds)
        if (message.type === 'TREND_LOADING') marketStore.setTrendLoading(message.securityIds, message.loading)
        if (message.type === 'ALERT_TRIGGERED') {
          marketStore.addAlertEvent(message.event)
          // 编辑提醒时仅阻止新系统通知，站内记录照常写入；阻止期间的通知不排队补发。
          if (!systemNotificationsBlocked?.value) browserNotifications.notifyAlert(message.event)
        }
        if (message.type === 'STATUS') marketStore.setStatus(message.status, message.message)
        if (message.type === 'METRICS') marketStore.setProviderLatency(message.providerLatencyMs)
        if (message.type === 'REFRESH_COMPLETED') settleRefresh(message.requestId)
        if (message.type === 'ERROR') marketStore.setStatus('ERROR', message.message)
      }
      worker.value.onerror = (event) => {
        marketStore.clearTrendLoading()
        console.error('[ValueTicker] quote worker error', event)
        marketStore.setStatus('ERROR', event.message || '行情 Worker 启动失败')
        rejectPendingRefreshes(new Error(event.message || '行情 Worker 启动失败'))
      }
      worker.value.onmessageerror = () => {
        marketStore.clearTrendLoading()
        marketStore.setStatus('ERROR', '行情 Worker 消息通信失败')
        rejectPendingRefreshes(new Error('行情 Worker 消息通信失败'))
      }
    }
    return worker.value
  }

  /**
   * 将可序列化消息发送给 Worker，失败时同步错误并清理加载状态。
   * @param message 监测控制命令。
   * @returns 是否成功发送，不代表远端数据请求成功。
   */
  function send(message: QuoteWorkerRequest) {
    const payload = toWorkerPayload(message)
    try {
      ensureWorker().postMessage(payload)
      return true
    } catch (error) {
      marketStore.clearTrendLoading()
      console.error('[ValueTicker] quote worker postMessage failed', error)
      marketStore.setStatus('ERROR', error instanceof Error ? error.message : '行情 Worker 消息发送失败')
      return false
    }
  }

  /**
   * 初始化订阅和两类提醒。
   * @param securities 去重订阅。
   * @param providerMode 行情源。
   * @param alerts 单股规则。
   * @param pollingIntervalMs 轮询毫秒数。
   * @param smartAlerts 当前浏览器偏好。
   * @returns 无返回值。
   */
  function start(securities: SecurityItem[], providerMode: QuoteProviderMode, alerts?: Record<string, SecurityAlerts>, pollingIntervalMs = 5000, smartAlerts?: SmartSettings) {
    send({ type: 'START', securities, providerMode, alerts, pollingIntervalMs, smartAlerts })
  }
  /**
   * 同步独立设置，不重启主轮询。
   * @param settings 当前智能异动配置。
   * @returns 无返回值。
   */
  function updateSmartAlerts(settings: SmartSettings) {
    send({ type: 'UPDATE_SMART_ALERTS', settings: copySmartSettings(settings) })
  }
  function updateSecurities(securities: SecurityItem[], providerMode?: QuoteProviderMode) {
    send({ type: 'UPDATE_SECURITIES', securities, providerMode })
  }
  function updateAlerts(alerts: Record<string, SecurityAlerts>) {
    send({ type: 'UPDATE_ALERTS', alerts })
  }
  function updateProviderMode(providerMode: QuoteProviderMode) {
    send({ type: 'UPDATE_PROVIDER_MODE', providerMode })
  }
  function updatePollingInterval(pollingIntervalMs: number) {
    send({ type: 'UPDATE_POLLING_INTERVAL', pollingIntervalMs })
  }
  function pause() {
    send({ type: 'PAUSE' })
  }
  function resume() {
    send({ type: 'RESUME' })
  }
  function forceRefresh() {
    const requestId = `${Date.now()}-${++refreshSequence}`
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRefreshes.delete(requestId)
        marketStore.setStatus('ERROR', '手动刷新超时')
        reject(new Error('手动刷新超时'))
      }, FORCE_REFRESH_TIMEOUT_MS)
      pendingRefreshes.set(requestId, { resolve, reject, timer })
      if (!send({ type: 'FORCE_REFRESH', requestId })) {
        settleRefresh(requestId, new Error('行情 Worker 消息发送失败'))
      }
    })
  }
  function refreshSecurities(securities: SecurityItem[]) {
    send({ type: 'REFRESH_SECURITIES', securities })
  }
  function updateTrendSecurities(securities: SecurityItem[]) {
    send({ type: 'UPDATE_TREND_SECURITIES', securities })
  }
  function updateWindowActivity(active: boolean) {
    send({ type: 'UPDATE_WINDOW_ACTIVITY', active })
  }
  /**
   * 停止并销毁 Worker，结束待处理的手动刷新及分时加载指示。
   * @returns 无返回值；保留 Store 中已获取的行情与曲线。
   */
  function stop() {
    marketStore.clearTrendLoading()
    rejectPendingRefreshes(new Error('行情监测已停止'))
    if (!worker.value) return
    worker.value.postMessage({ type: 'STOP' } satisfies QuoteWorkerRequest)
    worker.value.terminate()
    worker.value = null
  }

  return { start, updateSecurities, updateAlerts, updateSmartAlerts, updateProviderMode, updatePollingInterval, pause, resume, forceRefresh, refreshSecurities, updateTrendSecurities, updateWindowActivity, stop }

  function settleRefresh(requestId: string, error?: Error) {
    const pending = pendingRefreshes.get(requestId)
    if (!pending) return
    clearTimeout(pending.timer)
    pendingRefreshes.delete(requestId)
    if (error) pending.reject(error)
    else pending.resolve()
  }

  function rejectPendingRefreshes(error: Error) {
    for (const requestId of pendingRefreshes.keys()) settleRefresh(requestId, error)
  }
}

interface PendingRefresh {
  resolve: () => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * 解除 Vue 代理，避免结构化克隆失败。
 * @param message 控制指令。
 * @returns 可发送给 Worker 的普通对象。
 */
function toWorkerPayload(message: QuoteWorkerRequest): QuoteWorkerRequest {
  if (message.type === 'START') {
    return {
      type: 'START',
      securities: message.securities.map(toPlainSecurity),
      providerMode: message.providerMode,
      alerts: cloneAlerts(message.alerts),
      smartAlerts: copySmartSettings(message.smartAlerts),
      pollingIntervalMs: message.pollingIntervalMs
    }
  }

  if (message.type === 'REFRESH_SECURITIES') {
    return { type: 'REFRESH_SECURITIES', securities: message.securities.map(toPlainSecurity) }
  }

  if (message.type === 'UPDATE_TREND_SECURITIES') {
    return { type: 'UPDATE_TREND_SECURITIES', securities: message.securities.map(toPlainSecurity) }
  }

  if (message.type === 'UPDATE_SECURITIES') {
    return {
      type: 'UPDATE_SECURITIES',
      securities: message.securities.map(toPlainSecurity),
      providerMode: message.providerMode
    }
  }

  if (message.type === 'UPDATE_ALERTS') {
    return {
      type: 'UPDATE_ALERTS',
      alerts: cloneAlerts(message.alerts) ?? {}
    }
  }

  return message
}

function cloneAlerts(alerts?: Record<string, SecurityAlerts>) {
  if (!alerts) return undefined

  return Object.fromEntries(Object.entries(alerts).map(([securityId, config]) => [
    securityId,
    {
      securityId: config.securityId,
      updatedAt: config.updatedAt,
      rules: config.rules.map(rule => ({ ...rule }))
    }
  ]))
}

function toPlainSecurity(security: SecurityItem): SecurityItem {
  return {
    securityId: security.securityId,
    exchange: security.exchange,
    code: security.code,
    name: security.name,
    securityType: security.securityType,
    board: security.board,
    boardLabel: security.boardLabel,
    pricePrecision: security.pricePrecision,
    providerSymbols: {
      ...security.providerSymbols
    }
  }
}
