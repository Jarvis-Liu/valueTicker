import type { FundFlowRankEntry } from './fund-flow'

export type StreakStatus = 'CONFIRMED' | 'SINCE_START' | 'INCOMPLETE'

export interface LeaderboardEntry extends FundFlowRankEntry {
  securityId: string
  price: number | null
  changePercent: number | null
  sourceUpdatedAt: string
  streakDays: number
  streakStatus: StreakStatus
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
}

export interface RankSourceSnapshot {
  tradeDate: string
  sourceUpdatedAt: string
  capturedAt: string
  total: number
  entries: LeaderboardEntry[]
}
