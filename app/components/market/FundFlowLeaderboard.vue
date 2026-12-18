<!--
@file 主力净流入榜卡片：展示前十名及数据时间，协调完整榜单和公共入组弹框。
复用父页面传入的榜单，不因打开弹框额外请求行情。
-->
<script setup lang="ts">
import { IconTrophy } from '@tabler/icons-vue'
import type { RankMovements } from '~/utils/fund-flow-movement'
import type { FundFlowLeaderboard, LeaderboardEntry } from '~~/shared/types/fund-flow-leaderboard'
import { useLeaderboardWatchlist } from '~/composables/useLeaderboardWatchlist'
import FundFlowLeaderboardList from './FundFlowLeaderboardList.vue'
import FundFlowLeaderboardDialog from './FundFlowLeaderboardDialog.vue'
import type { AddSecurityToGroupResult } from '~/types/security-group'

defineProps<{
  movements: RankMovements
  /** 当前共享榜单；null 时展示加载或空态。 */
  board: FundFlowLeaderboard | null
  /** 父页面是否正在读取榜单，用于无数据时的加载文案。 */
  loading: boolean
  /** 榜单获取失败的提示，优先于榜单内的历史数据告警。 */
  error: string
}>()
const emit = defineEmits<{
  /** 将入组结果交给页面现有的 message 提示，避免另建提示样式。 */
  notify: [message: string]
  trendOpen: [entry: LeaderboardEntry]
}>()
/** 完整 Top 100 榜单弹框的显隐状态。 */
const expanded = ref(false)
/** 跨组自选标识、入组弹框状态及结果协调动作，不包含行情请求。 */
const { watchlistIds, pendingEntry, addingSecurityId, feedback, addDisabled, requestAdd, cancelAdd, setBusy, handleAdded } = useLeaderboardWatchlist()
// 榜单显隐变化时清理空闲的添加任务，避免重新打开沿用旧证券。
watch(expanded, cancelAdd)

/**
 * 收起完整榜单并转交股票趋势入口，避免两个详情弹框争夺焦点。
 * @param entry 用户点击的榜单股票。
 * @returns 无返回值，趋势加载由页面协调。
 */
function openTrend(entry: LeaderboardEntry) {
  expanded.value = false
  emit('trendOpen', entry)
}

/**
 * 接收入组成功结果，保留榜单状态更新，并请求页面显示统一 message。
 * @param result 公共组件返回的证券、分组及同组是否已存在。
 * @returns 无返回值；失败不会触发此方法，同组已存在时提示实际状态而非虚报新增。
 */
function completeAdd(result: AddSecurityToGroupResult) {
  handleAdded(result)
  emit('notify', result.alreadyExists
    ? `${result.security.name} 已在「${result.groupName}」中`
    : `${result.security.name} 已成功加入「${result.groupName}」`)
}

/**
 * 将榜单来源时间转换为上海时区的时分显示。
 * @param value 来源接口提供的有效时间字符串。
 * @returns 上海时间的 HH:mm 文本，不使用浏览器所在时区。
 */
function sourceTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}
</script>

<template>
  <section class="surface-card overflow-hidden">
    <div class="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-4">
      <div class="flex min-w-0 items-center gap-2">
        <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-600"><IconTrophy :size="17" /></span>
        <div class="min-w-0">
          <h2 class="text-[13px] font-semibold text-slate-900">
            主力净流入榜
          </h2>
          <p class="mt-0.5 text-[10px] text-slate-400">
            东财 · Top 100 · 默认前 10 名
          </p>
        </div>
      </div>
      <button
        type="button"
        class="shrink-0 rounded-md px-1 py-2 text-[11px] font-medium text-emerald-700 disabled:text-slate-300"
        :disabled="!board"
        @click="expanded = true"
      >
        查看全部
      </button>
    </div>
    <div class="px-4">
      <p
        v-if="board"
        class="pt-3 text-[10px] text-slate-400 tabular-number"
      >
        {{ board.tradeDate }} {{ sourceTime(board.sourceUpdatedAt) }} · {{ board.phase === 'CLOSE' ? '收盘榜单' : '盘中暂榜' }}
      </p>
      <p
        v-if="error || board?.warning"
        role="status"
        class="pt-2 text-[11px] leading-4 text-amber-700"
      >
        {{ error || board?.warning }}
      </p>
      <div
        v-if="board"
        class="hover-scrollbar -mr-2 max-h-[360px] overflow-y-auto pr-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
        tabindex="0"
        role="region"
        aria-label="主力净流入榜单"
      >
        <FundFlowLeaderboardList
          :board="board"
          :entries="board.entries.slice(0, 10)"
          :movements="movements"
          :watchlist-ids="watchlistIds"
          @trend-open="openTrend"
        />
      </div>
      <p
        v-else
        class="py-8 text-center text-xs text-slate-400"
      >
        {{ loading ? '正在获取榜单…' : '暂无有效榜单' }}
      </p>
    </div>
    <FundFlowLeaderboardDialog
      :movements="movements"
      :open="expanded"
      :board="board"
      :watchlist-ids="watchlistIds"
      :adding-security-id="addingSecurityId"
      :pending-entry="pendingEntry"
      :add-disabled="addDisabled"
      :add-feedback="feedback"
      @close="expanded = false"
      @add="requestAdd"
      @trend-open="openTrend"
      @added="completeAdd"
      @busy-change="setBusy"
      @cancel-add="cancelAdd"
    />
  </section>
</template>
