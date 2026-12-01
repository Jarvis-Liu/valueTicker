<!--
@file 榜单卡片与完整榜单复用列表：展示原始名次、自选对勾、净流入和连续在榜说明。
支持 Top 100 本地筛选及添加入口事件，不直接查询行情或修改分组。
-->
<script setup lang="ts">
import type { FundFlowLeaderboard, LeaderboardEntry } from '~~/shared/types/fund-flow-leaderboard'
import { filterLeaderboardEntries } from '~/utils/fund-flow-leaderboard-view'
import { IconCheck, IconLoader2, IconPlus } from '@tabler/icons-vue'
import AppTooltip from '~/components/common/AppTooltip.vue'

const props = withDefaults(defineProps<{
  /** 待展示的共享榜单及其连续统计参考信息。 */
  board: FundFlowLeaderboard
  /** 本次最多显示的匹配记录数，卡片为 10、完整弹框为 100。 */
  limit: number
  /** 全部分组内的自选证券 ID 集合。 */
  watchlistIds: ReadonlySet<string>
  /** 名称或代码关键字，仅在当前前 100 名内本地筛选。 */
  search?: string
  /** 是否为非自选证券显示添加入口，默认关闭。 */
  allowAdd?: boolean
  /** 添加入口的 Tooltip 与无障碍提示文案。 */
  addLabel?: string
  /** 是否禁用添加按钮，防止配置保存期间重复发起操作。 */
  addDisabled?: boolean
  /** 当前正在添加的证券 ID，对应行显示加载图标。 */
  addingSecurityId?: string | null
}>(), { search: '', allowAdd: false, addLabel: '加入自选', addDisabled: false, addingSecurityId: null })

const emit = defineEmits<{
  /** 请求宿主打开此证券的分组选择弹框；本列表不执行保存。 */
  add: [entry: LeaderboardEntry]
}>()

/** 搜索只作用于本组件的 Top 100 展示，原始名次保持不变。 */
const visibleEntries = computed(() => filterLeaderboardEntries(props.board.entries, props.search).slice(0, props.limit))

/**
 * 格式化净流入金额，以万或亿展示并保留正负号和两位小数。
 * @param value 净流入金额（元）；null 表示上游无有效值。
 * @returns 带符号和单位的金额文本；缺失时返回 --。
 */
function money(value: number | null) {
  if (value === null) return '--'
  const absolute = Math.abs(value)
  const divisor = absolute >= 1e8 ? 1e8 : 1e4
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${(absolute / divisor).toFixed(2)}${absolute >= 1e8 ? '亿' : '万'}`
}

/**
 * 根据盘中/收盘阶段及历史完整性生成连续在榜说明，不把盘中记录当作收盘确认。
 * @param entry 当前证券的连续天数及统计状态。
 * @param board 榜单阶段与历史参考日期。
 * @returns 区分暂榜、已确认、采集以来及历史缺失情况的提示文本。
 */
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
      v-for="entry in visibleEntries"
      :key="entry.securityId"
      class="group/rank flex items-center gap-2.5 py-3"
    >
      <span
        class="relative grid h-6 w-6 shrink-0 place-items-center rounded-lg text-xs font-semibold tabular-number"
        :class="entry.rank <= 3 ? 'bg-amber-50 text-amber-700' : 'bg-slate-50 text-slate-400'"
      >
        {{ entry.rank }}
        <AppTooltip
          v-if="watchlistIds.has(entry.securityId)"
          class="absolute -bottom-1 -right-1"
          label="已加入自选"
          width="auto"
          variant="black"
          trigger-class="!h-3 !w-3 !rounded-full !bg-emerald-500 !text-white ring-2 ring-white"
        >
          <template #trigger><IconCheck
            :size="8"
            stroke="3"
          /></template>
          <span class="text-[11px]">已加入自选</span>
        </AppTooltip>
      </span>
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-semibold text-slate-800">
          {{ entry.name }}
        </p>
        <div class="mt-0.5 flex h-5 items-center gap-1 text-[10px] text-slate-400 tabular-number">
          <span>{{ entry.code }}</span>
          <AppTooltip
            v-if="allowAdd && !watchlistIds.has(entry.securityId)"
            class="transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover/rank:pointer-events-auto group-hover/rank:opacity-100 group-focus-within/rank:pointer-events-auto group-focus-within/rank:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
            :class="addingSecurityId === entry.securityId ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'"
            :label="`${entry.name}：${addLabel}`"
            :disabled="addDisabled"
            width="auto"
            variant="black"
            @click="emit('add', entry)"
          >
            <template #trigger>
              <IconLoader2
                v-if="addingSecurityId === entry.securityId"
                :size="13"
                class="animate-spin"
              />
              <IconPlus
                v-else
                :size="14"
              />
            </template>
            <span class="text-[11px]">{{ addLabel }}</span>
          </AppTooltip>
        </div>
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
