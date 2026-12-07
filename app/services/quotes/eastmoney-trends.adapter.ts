import type { SecurityItem } from '~~/shared/types/stock'
import { createTimelineFromBeticks, normalizeIntradayTrendPoints } from '../../utils/intraday-trend-normalizer'
import type { IntradayTrendPoint, SecurityIntradayTrend } from './types'

const ENDPOINT = 'https://push2.eastmoney.com/api/qt/stock/trends2/get'
const TIMEOUT_MS = 5000

/**
 * 请求东财单只证券当日分时；海外指数与期货按 Provider 时间轴清洗，不套用 A 股午休规则。
 * @param security 包含东财 secid 的证券或概览品种。
 * @returns 已清洗并补齐未来空点的当日曲线；上游失败时抛出错误。
 */
export async function fetchEastmoneyIntradayTrend(security: SecurityItem): Promise<SecurityIntradayTrend> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const url = new URL(ENDPOINT)
    url.searchParams.set('secid', toEastmoneySecId(security))
    url.searchParams.set('fields1', 'f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13')
    url.searchParams.set('fields2', 'f51,f52,f53,f54,f55,f56,f57,f58')
    url.searchParams.set('ndays', '1')

    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error(`东财分时接口返回 HTTP ${response.status}`)

    const payload = await response.json() as EastmoneyTrendResponse
    if (payload.rc !== 0 || !payload.data) throw new Error(`东财分时接口返回错误码 ${payload.rc}`)

    const rawPoints = (payload.data.trends ?? []).map(parseTrendPoint).filter((point): point is IntradayTrendPoint => point !== null)
    const tradeDate = extractTradeDate(rawPoints)
    const customTimeline = shouldUseProviderTimeline(security) ? createTimelineFromBeticks(payload.data.beticks) : null
    // 期货时段无效时不能退回 A 股时间轴，以免展示一段被错误截取的走势。
    if (security.providerSymbols.eastmoney?.startsWith('103.') && !customTimeline) throw new Error('期货分时时段缺失或无效')
    const points = normalizeIntradayTrendPoints(rawPoints, customTimeline ? { timeline: customTimeline, foldAfternoonOpen: false } : undefined)

    return {
      securityId: security.securityId,
      tradeDate,
      previousClose: number(payload.data.preClose),
      openingPrice: firstFinitePrice(points),
      points,
      updatedAt: formatLocalDateTime(new Date()),
      provider: 'EASTMONEY',
      status: 'READY'
    }
  } finally {
    clearTimeout(timeout)
  }
}

function toEastmoneySecId(security: SecurityItem) {
  return security.providerSymbols.eastmoney ?? `${security.exchange === 'SSE' ? '1' : '0'}.${security.code}`
}

/**
 * 判断是否采用东财提供的原生时间轴。
 * @param security 待处理证券。
 * @returns 海外指数及国际期货返回 true，普通 A 股维持固定 241 节点。
 */
function shouldUseProviderTimeline(security: SecurityItem) {
  return /^(100|103)\./.test(security.providerSymbols.eastmoney ?? '')
}

function parseTrendPoint(value: string): IntradayTrendPoint | null {
  const fields = value.split(',')
  const time = fields[0]?.trim()
  const price = number(fields[1])
  if (!time || !Number.isFinite(price)) return null

  return {
    time,
    price,
    averagePrice: number(fields[7]),
    volume: number(fields[5]),
    amount: number(fields[6])
  }
}

function firstFinitePrice(points: IntradayTrendPoint[]) {
  return points.find(point => Number.isFinite(point.price))?.price ?? Number.NaN
}

function extractTradeDate(points: IntradayTrendPoint[]) {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const matched = points[index]?.time.match(/^(\d{4}-\d{2}-\d{2})(?:\s|$)/)
    if (matched?.[1]) return matched[1]
  }
  return null
}

function number(value: number | string | undefined) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

function formatLocalDateTime(value: Date) {
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
}

interface EastmoneyTrendResponse {
  rc: number
  data?: {
    preClose?: number | string
    beticks?: string
    trends?: string[]
  }
}
