<script setup lang="ts">
import type { FundFlowLeaderboard, LeaderboardEntry } from '~~/shared/types/fund-flow-leaderboard'

defineProps<{ board: FundFlowLeaderboard, limit: number }>()

function money(value: number | null) {
  if (value === null) return '--'
  const absolute = Math.abs(value)
  const divisor = absolute >= 1e8 ? 1e8 : 1e4
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${(absolute / divisor).toFixed(2)}${absolute >= 1e8 ? '亿' : '万'}`
}

function streak(entry: LeaderboardEntry, board: FundFlowLeaderboard) {
  if (board.phase === 'LIVE') {
    if (!board.streakReferenceDate || entry.streakStatus === 'INCOMPLETE') return '今日暂在榜 · 连续记录待确认'
    if (entry.streakDays <= 1) return '今日暂在榜'
    return `此前${entry.streakStatus === 'SINCE_START' ? '至少' : ''}连续 ${entry.streakDays - 1} 天 · 今日暂在榜`
  }
  if (entry.streakStatus === 'INCOMPLETE') return `已确认 ${entry.streakDays} 天 · 此前记录缺失`
  return `${entry.streakStatus === 'SINCE_START' ? '采集以来' : ''}连续 ${entry.streakDays} 天`
}
</script>

<template>
  <ol class="divide-y divide-slate-100">
    <li
      v-for="entry in board.entries.slice(0, limit)"
      :key="entry.securityId"
      class="flex items-center gap-2.5 py-3"
    >
      <span
        class="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-xs font-semibold tabular-number"
        :class="entry.rank <= 3 ? 'bg-amber-50 text-amber-700' : 'bg-slate-50 text-slate-400'"
      >{{ entry.rank }}</span>
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-semibold text-slate-800">
          {{ entry.name }}
        </p>
        <p class="mt-0.5 text-[10px] text-slate-400 tabular-number">
          {{ entry.code }}
        </p>
      </div>
      <div class="min-w-0 text-right">
        <p
          class="text-xs font-semibold tabular-number"
          :class="(entry.mainNetInflow ?? 0) > 0 ? 'text-rose-600' : (entry.mainNetInflow ?? 0) < 0 ? 'text-emerald-600' : 'text-slate-500'"
        >
          {{ money(entry.mainNetInflow) }}
        </p>
        <p class="mt-0.5 text-[10px] leading-4 text-slate-400">
          {{ streak(entry, board) }}
        </p>
      </div>
    </li>
  </ol>
</template>
