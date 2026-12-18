import type { FundFlowLeaderboard } from '~~/shared/types/fund-flow-leaderboard'
import { RANK_LIMIT, RANK_FETCH_LIMIT, shanghaiDate } from '~~/shared/utils/fund-flow-ranking'
import { isRankTradingDay } from '~~/shared/utils/rank-trading-calendar'
import { isContinuousAuction } from './market-calendar'

const MINUTE = 60_000
// 允许一次分钟缓存重复及少量网络抖动，长时间断档不再比较。
const MAX_GAP = 2.5 * MINUTE
const WINDOW = 10 * MINUTE
const FAST_RISE = 30

interface Point {
  rank: number
  amount: number
}

interface Snapshot {
  time: number
  rows: Map<string, Point>
}

export interface RankMovement {
  isNew: boolean
  fast: boolean
  from: number
  to: number
  before?: Point
  current: Point
  /** 新进标记使用相邻快照，十分钟变化独立保留供筛选和提示。 */
  tenMinuteRise?: number
}

export type RankMovements = ReadonlyMap<string, RankMovement>

/**
 * 校验盘中榜单并压缩为原始名次与金额，拒绝过期、缺行和排序口径异常的响应。
 * @param board 共享榜单。
 * @param now 接收时间，仅用于校验时效。
 * @returns 可比较的快照；无效时返回 null。
 */
function compact(board: FundFlowLeaderboard, now: Date): Snapshot | null {
  const time = Date.parse(board.sourceUpdatedAt)
  const age = now.getTime() - time
  if (board.phase !== 'LIVE' || board.stale || !Number.isFinite(time)
    || age > MAX_GAP || age < -MINUTE || shanghaiDate(now) !== board.tradeDate
    || shanghaiDate(new Date(time)) !== board.tradeDate
    || isRankTradingDay(board.tradeDate) === false || !isContinuousAuction(now)
    || !isContinuousAuction(new Date(time)) || board.entries.length < RANK_LIMIT
    || board.entries.length > RANK_FETCH_LIMIT) return null

  const rows = new Map<string, Point>()
  let last = Infinity
  for (const { securityId, rank, mainNetInflow: amount } of board.entries) {
    if (!securityId || rows.has(securityId) || rank !== rows.size + 1
      || amount === null || !Number.isFinite(amount) || amount > last) return null
    rows.set(securityId, { rank, amount })
    last = amount
  }
  return { time, rows }
}

/** 每个订阅实例独立维护最近约 12 分钟的轻量快照，不持久化。 */
export class RankMovementWindow {
  private history: Snapshot[] = []
  private movements: RankMovements = new Map()

  /** 清除比较基准，@returns 空动向表，供暂停、失焦或异常时同步清屏。 */
  reset(): RankMovements {
    this.history = []
    this.movements = new Map()
    return this.movements
  }

  /**
   * 对比相邻完整百强及十分钟前最近的实际排名，缓存重复不推进时间窗。
   * @param board 本轮共享榜单。
   * @param now 当前接收时刻，测试时可指定。
   * @returns 实际返回范围内的动向，首轮或数据不可比时为空；新进仅针对百强。
   */
  update(board: FundFlowLeaderboard, now = new Date()): RankMovements {
    const next = compact(board, now)
    if (!next) return this.reset()
    const previous = this.history.at(-1)
    if (previous && next.time < previous.time) return new Map()
    if (previous && next.time === previous.time) return this.movements
    if (!previous || next.time - previous.time > MAX_GAP) {
      this.reset()
      this.history.push(next)
      return this.movements
    }

    const target = next.time - WINDOW
    while (this.history.length && this.history[0]!.time < target - MINUTE) this.history.shift()
    const baseline = this.history.findLast(snapshot => snapshot.time <= target)
    this.history.push(next)
    // 即使频繁手动刷新也限制内存占用。
    if (this.history.length > 24) this.history.shift()
    const changes = new Map<string, RankMovement>()
    for (const [id, current] of next.rows) {
      const isNew = current.rank <= RANK_LIMIT && (previous.rows.get(id)?.rank ?? Infinity) > RANK_LIMIT
      const old = baseline?.rows.get(id)
      const tenMinuteRise = old && old.rank - current.rank
      const reference = isNew ? previous : baseline
      if (!reference || (!isNew && !tenMinuteRise)) continue
      changes.set(id, {
        isNew, fast: (tenMinuteRise ?? 0) >= FAST_RISE, tenMinuteRise,
        from: reference.time, to: next.time, before: reference.rows.get(id), current
      })
    }
    this.movements = changes
    return changes
  }
}
