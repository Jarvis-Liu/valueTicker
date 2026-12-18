import { fetchFundFlowRanks } from '~/services/api/fund-flow-ranks'
import { getNextAutomaticRefreshAt, isContinuousAuction } from '~/utils/market-calendar'
import type { FundFlowRankEntry } from '~~/shared/types/fund-flow'
import type { FundFlowLeaderboard } from '~~/shared/types/fund-flow-leaderboard'
import { shanghaiDate } from '~~/shared/utils/fund-flow-ranking'
import { isRankTradingDay } from '~~/shared/utils/rank-trading-calendar'
import { RankMovementWindow } from '~/utils/fund-flow-movement'

/** 维护页面级榜单订阅，收盘后同步封存结果。@returns 共享榜单、会话动向与订阅控制方法。 */
export function useFundFlowRanks() {
  const history = new RankMovementWindow()
  const movements = shallowRef(history.reset())
  let generation = 0

  /** 使中断前的在途请求不能写入新窗口。@returns 无返回值，同时清空动向。 */
  function resetMovements() {
    generation++
    movements.value = history.reset()
  }
  const rankByCode = useState<Record<string, FundFlowRankEntry>>('fund-flow-rank-by-code', () => ({}))
  const leaderboard = useState<FundFlowLeaderboard | null>('fund-flow-leaderboard', () => null)
  const total = useState<number>('fund-flow-rank-total', () => 0)
  const updatedAt = useState<string>('fund-flow-rank-updated-at', () => '')
  const loading = useState<boolean>('fund-flow-rank-loading', () => false)
  const errorMessage = useState<string>('fund-flow-rank-error', () => '')
  let codes: string[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let started = false
  let active = false
  let paused = false
  let pendingRequest: Promise<void> | null = null

  function start(nextCodes: string[]) {
    codes = normalizeCodes(nextCodes)
    started = true
    if (active) {
      void refresh()
      schedule()
    }
  }

  /** 停止订阅并释放比较窗口。@returns 无返回值。 */
  function stop() {
    resetMovements()
    started = false
    clearTimeout(timer)
    timer = undefined
  }

  function updateCodes(nextCodes: string[]) {
    const normalized = normalizeCodes(nextCodes)
    if (normalized.join(',') === codes.join(',')) return
    codes = normalized
    // 无自选股票也需要公共榜单；关注证券变化不再额外请求同一个完整榜单。
  }

  /**
   * 失焦时中断比较，恢复后重新采样。
   * @param value 窗口是否活跃。
   * @returns 无返回值。
   */
  function setWindowActive(value: boolean) {
    if (active === value) return
    active = value
    if (!active) {
      resetMovements()
      clearTimeout(timer)
      timer = undefined
      return
    }
    if (started && !paused) {
      void refresh()
      schedule()
    }
  }

  /**
   * 暂停时清除动向，不影响静态榜单。
   * @param value 是否暂停。
   * @returns 无返回值。
   */
  function setPaused(value: boolean) {
    paused = value
    if (paused) {
      resetMovements()
      clearTimeout(timer)
      timer = undefined
    } else if (started && active) {
      void refresh()
      schedule()
    }
  }

  /** 复用同一请求刷新榜单，只在连续活跃期间计算动向。@returns 本轮同步完成的 Promise。 */
  async function refresh() {
    if (pendingRequest) return pendingRequest

    const current = generation
    const track = started && active && !paused
    pendingRequest = (async () => {
      loading.value = true
      errorMessage.value = ''
      try {
        const snapshot = await fetchFundFlowRanks()
        if (track && current === generation) movements.value = history.update(snapshot)
        leaderboard.value = snapshot
        total.value = snapshot.total
        updatedAt.value = snapshot.sourceUpdatedAt
        rankByCode.value = Object.fromEntries(snapshot.entries.map(entry => [entry.code, entry]))
      } catch (error) {
        resetMovements()
        errorMessage.value = error instanceof Error ? error.message : '全市场资金流排名请求失败'
      } finally {
        loading.value = false
        pendingRequest = null
      }
    })()
    return pendingRequest
  }

  /** 沿用原有分钟调度，午休与收盘边界清除动向。@returns 无返回值。 */
  function schedule() {
    clearTimeout(timer)
    if (!started || !active || paused) return
    const now = new Date()
    if (!isContinuousAuction(now)) resetMovements()
    const nextRunAt = isCloseSyncWindow(now)
      ? new Date(now.getTime() + 60_000)
      : getNextAutomaticRefreshAt(now, 60_000)
    timer = setTimeout(async () => {
      const current = new Date()
      if (isRankTradingDay(shanghaiDate(current)) !== false && (isContinuousAuction(current) || isCloseSyncWindow(current))) await refresh()
      schedule()
    }, Math.max(1000, nextRunAt.getTime() - Date.now()))
  }

  function isCloseSyncWindow(now: Date) {
    const date = shanghaiDate(now)
    return isRankTradingDay(date) === true
      && now >= new Date(`${date}T15:00:00+08:00`)
      && now < new Date(`${date}T15:32:00+08:00`)
  }

  function normalizeCodes(values: string[]) {
    return [...new Set(values.filter(code => /^\d{6}$/.test(code)))].sort()
  }

  return { rankByCode, leaderboard, movements, total, updatedAt, loading, errorMessage, start, stop, updateCodes, setWindowActive, setPaused, refresh }
}
