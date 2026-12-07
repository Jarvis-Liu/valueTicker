<!--
@file 近期上榜频次标签：图标和浅色底区分频率，复用统一 Tooltip，不发起请求。
-->
<script setup lang="ts">
import { IconCalendarCheck, IconChartBar, IconFlame, IconInfoCircle } from '@tabler/icons-vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import { recentRankLabel } from '~/utils/recent-rank-label'
import type { RecentRankWindow } from '~~/shared/types/fund-flow-leaderboard'

const props = defineProps<{
  /** 证券在实际窗口内的上榜次数，无统计时为空。 */
  count?: number | null
  /** 服务端返回的窗口、成功归档日数和完整性。 */
  window?: RecentRankWindow
  /** 决定 Tooltip 是否说明排除今日盘中暂榜。 */
  phase: 'LIVE' | 'CLOSE'
}>()
/** 统一生成文字、频率层级和具体统计口径。 */
const presentation = computed(() => recentRankLabel(props.count, props.window, props.phase))
/** 图标只表达上榜频次，不使用容易被理解为股价上涨的箭头。 */
const icons = { hot: IconFlame, warm: IconChartBar, muted: IconCalendarCheck, incomplete: IconInfoCircle }
/** 可枚举配色类，确保 Tailwind 构建时完整收集。 */
const tones = { hot: 'bg-amber-50 text-amber-700', warm: 'bg-blue-50 text-blue-600', muted: 'bg-slate-50 text-slate-500', incomplete: 'bg-slate-50 text-slate-400' }
</script>

<template>
  <AppTooltip
    :label="presentation.hint"
    variant="black"
    trigger-class="!h-auto !w-auto !rounded-md !p-0"
  >
    <template #trigger>
      <span
        class="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[11px] font-medium leading-none tabular-nums"
        :class="tones[presentation.tone as keyof typeof tones]"
      >
        <component
          :is="icons[presentation.tone as keyof typeof icons]"
          :size="12"
          class="shrink-0"
          aria-hidden="true"
        />
        {{ presentation.label }}
      </span>
    </template>
    <span class="text-[11px] leading-5">{{ presentation.hint }}</span>
  </AppTooltip>
</template>
