import type { FundFlowRankEntry } from '../types/fund-flow'
import type { FundFlowLeaderboard, LeaderboardEntry, RankSourceSnapshot } from '../types/fund-flow-leaderboard'

export const RANK_LIMIT = 100
export const RANK_FETCH_LIMIT = 500
export const RANK_ENDPOINT = 'https://push2.eastmoney.com/api/qt/clist/get'

export interface EastmoneyRankRow {
  f12?: unknown
  f13?: unknown
  f14?: unknown
  f2?: unknown
  f3?: unknown
  f62?: unknown
  f184?: unknown
  f124?: unknown
}

export function rankNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || value === '-') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** 旧详情排名解析器：保留原有调用契约。 */
export function createFundFlowRankEntries(rows: EastmoneyRankRow[]): FundFlowRankEntry[] {
  const seen = new Set<string>()
  return rows.slice(0, RANK_FETCH_LIMIT).flatMap((row) => {
    const code = String(row.f12 ?? '').trim()
    if (!/^\d{6}$/.test(code) || seen.has(code)) return []
    seen.add(code)
    return [{ code, name: String(row.f14 ?? ''), rank: seen.size, mainNetInflow: rankNumber(row.f62), mainNetInflowPercent: rankNumber(row.f184) }]
  })
}

/** 前端和归档共用日期格式，绝不把请求时间作为上游数据时间。 */
export function shanghaiDate(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

/** 严格验证整个返回集合；缺行、重复、乱序或缺少来源时间均不生成正式榜单。 */
export function normalizeRankSource(payload: { rc?: number, data?: { total?: number, diff?: EastmoneyRankRow[] } }, now = new Date()): RankSourceSnapshot {
  const rows = payload.data?.diff
  if (payload.rc !== 0 || !Array.isArray(rows) || rows.length < RANK_LIMIT || rows.length > RANK_FETCH_LIMIT) throw new Error('资金榜单不足 100 条或返回结构异常')
  const seen = new Set<string>()
  const entries = rows.map((row, index): LeaderboardEntry => {
    const code = String(row.f12 ?? '')
    const market = Number(row.f13)
    const exchange = market === 1 ? 'SSE' : /^[489]/.test(code) ? 'BSE' : 'SZSE'
    const securityId = `${exchange}:${code}`
    const amount = rankNumber(row.f62)
    const seconds = rankNumber(row.f124)
    if (!/^\d{6}$/.test(code) || ![0, 1].includes(market) || seen.has(securityId) || !String(row.f14 ?? '').trim() || amount === null || seconds === null || seconds <= 0 || seconds * 1000 > now.getTime() + 60_000) throw new Error('资金榜单包含无效或重复证券、金额或行情时间')
    seen.add(securityId)
    const sourceUpdatedAt = new Date(seconds * 1000).toISOString()
    return { securityId, code, name: String(row.f14), rank: index + 1, mainNetInflow: amount, mainNetInflowPercent: rankNumber(row.f184), price: rankNumber(row.f2), changePercent: rankNumber(row.f3), sourceUpdatedAt, streakDays: 0, streakStatus: 'INCOMPLETE' }
  })
  if (entries.some((entry, i) => i > 0 && entry.mainNetInflow! > entries[i - 1]!.mainNetInflow!)) throw new Error('资金榜单未按主力净流入降序返回')
  const dates = new Set(entries.slice(0, RANK_LIMIT).map(entry => shanghaiDate(new Date(entry.sourceUpdatedAt))))
  if (dates.size !== 1) throw new Error('资金榜单混合了不同交易日数据')
  const sourceUpdatedAt = entries.slice(0, RANK_LIMIT).map(entry => entry.sourceUpdatedAt).sort().at(-1)!
  return { tradeDate: [...dates][0]!, sourceUpdatedAt, capturedAt: now.toISOString(), total: Number(payload.data?.total) || entries.length, entries }
}

/** 已封存榜单可作为下一交易日参考；缺失参考只返回已确认下限，不假装连续。 */
export function withRankStreaks(source: RankSourceSnapshot, reference: FundFlowLeaderboard | null, previousDate: string | null, firstCapture: boolean): FundFlowLeaderboard {
  const validReference = reference?.tradeDate === previousDate ? reference : null
  const previousEntries = new Map(validReference?.entries.map(entry => [entry.securityId, entry]) ?? [])
  return {
    ...source, phase: 'LIVE', stale: false, streakReferenceDate: validReference?.tradeDate ?? null,
    entries: source.entries.map((entry) => {
      if (entry.rank > RANK_LIMIT) return entry
      const previous = previousEntries.get(entry.securityId)
      return { ...entry, streakDays: previous ? previous.streakDays + 1 : 1, streakStatus: previous ? previous.streakStatus : validReference ? 'CONFIRMED' : firstCapture ? 'SINCE_START' : 'INCOMPLETE' }
    })
  }
}

/** 每一条正式榜单明细都须确认已达到收盘，不能只凭其中一只股票的更新时间封存整榜。 */
export function validateRankClose(source: RankSourceSnapshot, date: string) {
  const close = new Date(`${date}T15:00:00+08:00`).getTime()
  if (source.tradeDate !== date || source.entries.length < RANK_LIMIT
    || source.entries.slice(0, RANK_LIMIT).some(entry => new Date(entry.sourceUpdatedAt).getTime() < close || shanghaiDate(new Date(entry.sourceUpdatedAt)) !== date)) {
    throw new Error('上游资金榜单尚未全部更新到当天收盘，等待下一次重试')
  }
}
