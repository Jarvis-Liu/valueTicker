<script setup lang="ts">
import { IconTrophy } from '@tabler/icons-vue'
import type { FundFlowLeaderboard } from '~~/shared/types/fund-flow-leaderboard'
import FundFlowLeaderboardList from './FundFlowLeaderboardList.vue'
import FundFlowLeaderboardDialog from './FundFlowLeaderboardDialog.vue'

defineProps<{ board: FundFlowLeaderboard | null, loading: boolean, error: string }>()
const expanded = ref(false)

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
        class="max-h-[360px] overflow-y-auto"
      >
        <FundFlowLeaderboardList
          :board="board"
          :limit="10"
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
      :open="expanded"
      :board="board"
      @close="expanded = false"
    />
  </section>
</template>
