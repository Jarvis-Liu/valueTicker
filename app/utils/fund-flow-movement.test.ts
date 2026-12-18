import { expect, it } from 'vitest'
import type { FundFlowLeaderboard } from '~~/shared/types/fund-flow-leaderboard'
import { RankMovementWindow } from './fund-flow-movement'
import { filterLeaderboardEntries } from './fund-flow-leaderboard-view'

const id = 'SZSE:300502'
const start = Date.parse('2026-12-17T10:00:00+08:00')

/**
 * 构造有序榜单，其他股票顺序不变，目标股可在榜外。
 * @param minute 距基准时刻的分钟数。
 * @param rank 目标股票名次。
 * @param count 实际返回条数。
 * @returns 模拟盘中响应。
 */
function board(minute: number, rank: number, count = 128): FundFlowLeaderboard {
  const sourceUpdatedAt = new Date(start + minute * 60000).toISOString()
  const entries: FundFlowLeaderboard['entries'] = []
  for (let i = 1; i <= count; i++) {
    const code = i === rank ? '300502' : String(600000 + (i > rank ? i - 1 : i))
    entries.push({
      securityId: i === rank ? id : 'SSE:' + code, rank: i, code, name: i === rank ? '新易盛' : code,
      mainNetInflow: 10000 - minute * 20 - i, mainNetInflowPercent: null, price: null, changePercent: null,
      sourceUpdatedAt, streakStatus: 'INCOMPLETE', streakDays: 0
    })
  }
  return { entries, sourceUpdatedAt, capturedAt: sourceUpdatedAt, tradeDate: '2026-12-17', total: 5000, phase: 'LIVE', stale: false, streakReferenceDate: null }
}

/**
 * 模拟按来源时间接收榜单。
 * @param history 被测窗口。
 * @param snapshot 当前响应。
 * @returns 本次比较结果。
 */
function push(history: RankMovementWindow, snapshot: FundFlowLeaderboard) {
  return history.update(snapshot, new Date(snapshot.sourceUpdatedAt))
}

/** 验证百强外的自选股仅比较实际名次，不误标新进；无返回值。 */
it('百强外可显示动向但不进入热榜筛选', () => {
  const history = new RankMovementWindow()
  for (let i = 0; i < 10; i++) push(history, board(i, 128))
  const latest = board(10, 105)
  const moves = push(history, latest)
  expect(moves.get(id)).toMatchObject({ isNew: false, tenMinuteRise: 23 })
  expect(filterLeaderboardEntries(latest.entries, '300502')).toHaveLength(0)
})

/** 验证初次、缓存、榜外和重新进入；无返回值。 */
it('仅相邻完整榜单判新进，未知名次不补值', () => {
  const history = new RankMovementWindow()
  expect(push(history, board(0, 128, 100)).size).toBe(0)
  const first = push(history, board(1, 16))
  expect(first.get(id)).toMatchObject({ isNew: true, before: undefined, fast: false })
  expect(push(history, board(1, 16))).toBe(first)
  expect(push(history, board(2, 16)).has(id)).toBe(false)
  push(history, board(3, 128))
  expect(push(history, board(4, 16)).get(id)?.before?.rank).toBe(128)
})

/** 验证金额方向与排名分离、阈值及筛选交集；无返回值。 */
it('十分钟变化保留原始名次，支持关键词和分类交集', () => {
  const history = new RankMovementWindow()
  for (let i = 0; i < 10; i++) push(history, board(i, 86))
  const latest = board(10, 18)
  const moves = push(history, latest)
  const change = moves.get(id)!
  expect(change).toMatchObject({ isNew: false, fast: true, tenMinuteRise: 68 })
  expect(change.current.amount).toBeLessThan(change.before!.amount)
  expect(filterLeaderboardEntries(latest.entries, '新易', 'fast', moves)[0]?.rank).toBe(18)
  expect(filterLeaderboardEntries(latest.entries, '新易', 'new', moves)).toHaveLength(0)
  expect(filterLeaderboardEntries(latest.entries, '300', 'watchlist', moves, new Set([id]))).toHaveLength(1)
  expect(push(history, board(11, 56)).get(id)?.fast).toBe(true)
  expect(push(history, board(12, 57)).get(id)?.fast).toBe(false)
  expect(push(history, board(13, 90)).get(id)?.tenMinuteRise).toBe(-4)
})

/** 验证新进和快速提升同时成立时保留两项筛选；无返回值。 */
it('新进优先，快速提升仍可筛选', () => {
  const history = new RankMovementWindow()
  for (let i = 0; i < 10; i++) push(history, board(i, 128))
  const latest = board(10, 16)
  const moves = push(history, latest)
  expect(moves.get(id)).toMatchObject({ isNew: true, fast: true, tenMinuteRise: 112 })
  expect(filterLeaderboardEntries(latest.entries, '300502', 'new', moves)).toHaveLength(1)
})

/** 验证异常榜单不产生动向，中断恢复需重新建基准；无返回值。 */
it('跳过缺行、过期、收盘、乱序和跨时段数据', () => {
  const history = new RankMovementWindow()
  for (const invalid of [board(1, 128, 99), { ...board(1, 128), stale: true }, { ...board(1, 128), phase: 'CLOSE' as const }, { ...board(1, 128), tradeDate: '2026-12-16' }]) {
    push(history, board(0, 128))
    expect(push(history, invalid).size).toBe(0)
    expect(push(history, board(2, 16)).size).toBe(0)
    history.reset()
  }
  push(history, board(2, 128))
  expect(push(history, board(1, 16)).size).toBe(0)
  expect(push(history, board(6, 16)).size).toBe(0)
  push(history, board(89, 128))
  expect(push(history, board(180, 16)).size).toBe(0)
  push(history, board(181, 128))
  history.reset()
  expect(push(history, board(182, 16)).size).toBe(0)
})
