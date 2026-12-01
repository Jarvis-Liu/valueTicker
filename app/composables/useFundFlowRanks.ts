import { fetchFundFlowRanks } from '~/services/api/fund-flow-ranks'
import { getNextAutomaticRefreshAt, isContinuousAuction } from '~/utils/market-calendar'
import type { FundFlowRankEntry } from '~~/shared/types/fund-flow'
import type { FundFlowLeaderboard } from '~~/shared/types/fund-flow-leaderboard'
import { shanghaiDate } from '~~/shared/utils/fund-flow-ranking'
import { isRankTradingDay } from '~~/shared/utils/rank-trading-calendar'

/** 维护页面级榜单订阅；收盘后保留至 15:31 的低频同步窗口，以显示 Cron 新封存的结果。 */
export function useFundFlowRanks() {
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

  function stop() {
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

  function setWindowActive(value: boolean) {
    if (active === value) return
    active = value
    if (!active) {
      clearTimeout(timer)
      timer = undefined
      return
    }
    if (started && !paused) {
      void refresh()
      schedule()
    }
  }

  function setPaused(value: boolean) {
    paused = value
    if (paused) {
      clearTimeout(timer)
      timer = undefined
    } else if (started && active) {
      void refresh()
      schedule()
    }
  }

  async function refresh() {
    if (pendingRequest) return pendingRequest

    pendingRequest = (async () => {
      loading.value = true
      errorMessage.value = ''
      try {
        const snapshot = await fetchFundFlowRanks()
        leaderboard.value = snapshot
        total.value = snapshot.total
        updatedAt.value = snapshot.sourceUpdatedAt
        rankByCode.value = Object.fromEntries(snapshot.entries.map(entry => [entry.code, entry]))
      } catch (error) {
        errorMessage.value = error instanceof Error ? error.message : '全市场资金流排名请求失败'
      } finally {
        loading.value = false
        pendingRequest = null
      }
    })()
    return pendingRequest
  }

  function schedule() {
    clearTimeout(timer)
    if (!started || !active || paused) return
    const now = new Date()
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

  return { rankByCode, leaderboard, total, updatedAt, loading, errorMessage, start, stop, updateCodes, setWindowActive, setPaused, refresh }
}
