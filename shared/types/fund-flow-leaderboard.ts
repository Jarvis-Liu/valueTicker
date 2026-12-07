import type { FundFlowRankEntry } from './fund-flow'

export type StreakStatus = 'CONFIRMED' | 'SINCE_START' | 'INCOMPLETE'

export interface LeaderboardEntry extends FundFlowRankEntry {
  securityId: string
  price: number | null
  changePercent: number | null
  sourceUpdatedAt: string
  streakDays: number
  streakStatus: StreakStatus
  /** 最近统计窗口内的收盘 Top 100 上榜次数；缺少统计时不提供。 */
  recentAppearances?: number | null
}

/** 完整响应保留上游实际返回的至多 500 条，正式榜单和连续统计仅使用前 100 条。 */
export interface FundFlowLeaderboard {
  tradeDate: string
  phase: 'LIVE' | 'CLOSE'
  sourceUpdatedAt: string
  capturedAt: string
  total: number
  entries: LeaderboardEntry[]
  stale: boolean
  warning?: string
  streakReferenceDate: string | null
  /** 近期频次的实际窗口与完整性；旧连续字段仅保留兼容，不用于新标签。 */
  recentRanking?: RecentRankWindow
}

/** 已采集历史范围内的最近至多七个交易日；缺失日不算未上榜。 */
export interface RecentRankWindow {
  /** 实际统计窗口交易日数（首采集不足七日时缩短）。 */
  windowDays: number
  /** 窗口内成功封存的交易日数。 */
  availableDays: number
  /** 窗口起止日期，用于解释盘中不计今天的统计口径。 */
  startDate: string | null
  endDate: string | null
  /** READY 可显示精确频次；INCOMPLETE 含采集缺失；UNAVAILABLE 无法计算。 */
  status: 'READY' | 'INCOMPLETE' | 'UNAVAILABLE'
}

/** 只读数据库聚合结果，不包含盘中行情或用户信息。 */
export interface RecentRankHistory {
  /** 系统首次成功归档日期，之前不伪造“未上榜”。 */
  firstCapturedDate: string | null
  /** 请求的真实交易日及其快照是否可用。 */
  days: Array<{ tradeDate: string, available: boolean }>
  /** 证券 ID 对应的上榜次数，只统计成功封存的日榜。 */
  counts: Record<string, number>
}

export interface RankSourceSnapshot {
  tradeDate: string
  sourceUpdatedAt: string
  capturedAt: string
  total: number
  entries: LeaderboardEntry[]
}
