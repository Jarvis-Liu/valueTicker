/**
 * @file 榜单本地搜索测试：验证名称/代码匹配、空白及大小写归一化、前 100 名边界和原名次保留。
 */
import { describe, expect, it } from 'vitest'
import type { LeaderboardEntry } from '~~/shared/types/fund-flow-leaderboard'
import { filterLeaderboardEntries, recentLeaderboard } from './fund-flow-leaderboard-view'

/** 验证统计排序不改变原榜及搜索范围，缺失时保留名次；无返回值。 */
it('按实际窗口排序，支持同频、搜索、自选交集和统计降级', () => {
  const rows = Array.from({ length: 101 }, (_, i) => ({
    ...entry(i + 1, '股票', String(600000 + i)), recentAppearances: i === 100 ? 3 : i === 1 || i === 3 ? 2 : 0
  }))
  const history = { windowDays: 3, availableDays: 3, status: 'READY' as const, startDate: null, endDate: null }
  const result = recentLeaderboard(rows, history)
  expect(result.hint).toContain('3 个交易日')
  expect(result.rows).toHaveLength(100)
  expect(result.rows.slice(0, 3).map(row => row.rank)).toEqual([2, 4, 1])
  expect(rows[0]?.rank).toBe(1)
  const ids = new Set(['SSE:600000', 'SSE:600003', 'SSE:600020'])
  expect(filterLeaderboardEntries(result.rows, '60000', 'watchlist', undefined, ids).map(row => row.rank)).toEqual([4, 1])
  expect(recentLeaderboard(rows, undefined).rows[0]?.rank).toBe(1)
  expect(recentLeaderboard(rows, { ...history, status: 'INCOMPLETE', availableDays: 2 }).rows[0]?.rank).toBe(1)
  expect(recentLeaderboard([entry(1, '缺失', '600000'), rows[1]!], history).hint).toContain('不完整')
})

/**
 * 构造保持原始名次的榜单展示记录。
 * @param rank 原榜单名次。
 * @param name 证券名称。
 * @param code 六位证券代码。
 * @returns 用于本地搜索验证的完整榜单记录。
 */
function entry(rank: number, name: string, code: string): LeaderboardEntry {
  return {
    rank, name, code, securityId: `SSE:${code}`, mainNetInflow: 1_000_000, mainNetInflowPercent: 1,
    price: 10, changePercent: 1, sourceUpdatedAt: '2026-11-30T07:00:00Z', streakDays: 1, streakStatus: 'CONFIRMED'
  }
}

describe('leaderboard local search', () => {
  it('matches partial names and codes without changing the original ranks', () => {
    const entries = [entry(2, '兆易创新', '603986'), entry(8, '长鑫科技', '688825')]
    expect(filterLeaderboardEntries(entries, '创新')).toEqual([entries[0]])
    expect(filterLeaderboardEntries(entries, '6888')).toEqual([entries[1]])
    expect(entries.map(item => item.rank)).toEqual([2, 8])
  })

  it('ignores leading spaces and English letter case', () => {
    const entries = [entry(4, 'ST测试', '600001')]
    expect(filterLeaderboardEntries(entries, ' st测 ')).toEqual(entries)
    expect(filterLeaderboardEntries(entries, '   ')).toEqual(entries)
  })

  it('never searches beyond the current Top 100', () => {
    const entries = Array.from({ length: 101 }, (_, index) => entry(index + 1, `股票${index + 1}`, String(600000 + index)))
    expect(filterLeaderboardEntries(entries, '600100')).toEqual([])
    expect(filterLeaderboardEntries(entries, '')).toHaveLength(100)
  })

  it('returns an empty result for an absent stock', () => {
    expect(filterLeaderboardEntries([entry(1, '兆易创新', '603986')], '不存在')).toEqual([])
    expect(filterLeaderboardEntries([], '')).toEqual([])
  })
})
