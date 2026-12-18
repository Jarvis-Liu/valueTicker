import type { AlertRule, SecurityAlerts, SecurityItem } from '~~/shared/types/stock'
import type { SmartSettings } from '../../utils/smart-alerts'

export type MonitorStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'MARKET_CLOSED' | 'STALE' | 'ERROR'
export type QuoteProvider = 'TENCENT' | 'EASTMONEY'
export type QuoteProviderMode = 'MIXED' | QuoteProvider

export interface NormalizedQuote {
  securityId: string
  price: number
  change: number
  changePercent: number
  volume: number
  amount: number
  turnoverRate: number
  open: number
  high: number
  low: number
  previousClose: number
  totalMarketValue: number
  peTtm: number
  providerCode: string
  providerMarket: number
  providerName: string
  /** 源行情时间戳（毫秒），缺失时不能以接收时间代替。 */
  sourceTimeMs?: number
  updatedAt: string
  status: 'TRADING' | 'STALE' | 'SUSPENDED' | 'ERROR'
  provider: QuoteProvider
}

export interface IntradayTrendPoint {
  time: string
  price: number | null
  averagePrice: number | null
  volume: number | null
  amount: number | null
}

export interface SecurityIntradayTrend {
  securityId: string
  /** Provider 返回的曲线实际交易日期；用于区分当天分时与上一交易日历史曲线。 */
  tradeDate: string | null
  previousClose: number
  openingPrice: number
  points: IntradayTrendPoint[]
  updatedAt: string
  provider: QuoteProvider
  status: 'READY' | 'STALE' | 'ERROR'
}

export interface QuoteAlertEvent {
  id: string
  securityId: string
  securityName: string
  code: string
  /** 使用证券配置精度展示提醒中的当前价和目标价。 */
  pricePrecision: 2 | 3
  rule: AlertRule
  price: number
  changePercent: number
  triggeredAt: string
  provider: QuoteProvider
}

export interface SmartAlertEvent {
  id: string
  securityId: string
  triggeredAt: string
  title: string
  detail: string
  tone: 'up' | 'down'
}

export type MonitorAlertEvent = QuoteAlertEvent | SmartAlertEvent

export type QuoteWorkerRequest
  = | { type: 'START', securities: SecurityItem[], providerMode: QuoteProviderMode, alerts?: Record<string, SecurityAlerts>, pollingIntervalMs?: number, smartAlerts?: SmartSettings }
    | { type: 'UPDATE_SMART_ALERTS', settings: SmartSettings }
    | { type: 'STOP' }
    | { type: 'PAUSE' }
    | { type: 'RESUME' }
    | { type: 'FORCE_REFRESH', requestId: string }
    | { type: 'REFRESH_SECURITIES', securities: SecurityItem[] }
    | { type: 'UPDATE_TREND_SECURITIES', securities: SecurityItem[] }
    | { type: 'UPDATE_WINDOW_ACTIVITY', active: boolean }
    | { type: 'UPDATE_PROVIDER_MODE', providerMode: QuoteProviderMode }
    | { type: 'UPDATE_POLLING_INTERVAL', pollingIntervalMs: number }
    | { type: 'UPDATE_SECURITIES', securities: SecurityItem[], providerMode?: QuoteProviderMode }
    | { type: 'UPDATE_ALERTS', alerts: Record<string, SecurityAlerts> }

export type QuoteWorkerResponse
  = | { type: 'QUOTE_SNAPSHOT', quotes: NormalizedQuote[], securityIds: string[] }
    | { type: 'TREND_SNAPSHOT', trends: SecurityIntradayTrend[], securityIds: string[] }
    /** 分时批次的实际请求状态，按证券 ID 更新 UI，不替换已有曲线。 */
    | { type: 'TREND_LOADING', securityIds: string[], loading: boolean }
    | { type: 'ALERT_TRIGGERED', event: MonitorAlertEvent }
    | { type: 'STATUS', status: MonitorStatus, message?: string }
    | { type: 'METRICS', providerLatencyMs: number | null }
    | { type: 'REFRESH_COMPLETED', requestId: string }
    | { type: 'ERROR', message: string }
