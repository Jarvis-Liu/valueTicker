<script setup lang="ts">
import { IconArrowDown, IconArrowUp, IconFlame, IconSparkles } from '@tabler/icons-vue'
import AppTooltip from '~/components/common/AppTooltip.vue'
import type { RankMovement } from '~/utils/fund-flow-movement'
import { money } from '~/utils/fund-flow-leaderboard-view'

const props = defineProps<{ movement: RankMovement, compact?: boolean }>()
const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit' })
/** @returns 十分钟名次差；新进且缺少历史名次时不展示差值。 */
const rise = computed(() => props.movement.tenMinuteRise ?? 0)
/** @returns 优先展示新进，其次为快速提升和普通升降。 */
const title = computed(() => props.movement.isNew ? '新进 Top 100' : props.movement.fast ? '排名快速提升' : rise.value > 0 ? '排名上升' : '排名下降')
</script>

<template>
  <AppTooltip
    :label="'主力净流入 · ' + title"
    variant="black"
    :trigger-class="compact ? '!rounded-full bg-white shadow-sm ring-1 ring-slate-100' : '!w-auto px-1 text-[10px] font-semibold tabular-number'"
  >
    <template #trigger>
      <span
        class="inline-flex items-center"
        :class="[compact ? 'rounded-full p-0.5' : 'rounded-md px-1 py-0.5',
                 movement.isNew ? 'bg-sky-50 text-sky-700' : movement.fast ? 'bg-orange-50 text-orange-600' : rise > 0 ? 'text-rose-600' : 'text-emerald-600']"
      >
        <IconSparkles
          v-if="compact && movement.isNew"
          :size="13"
        />
        <template v-else-if="movement.isNew">新进</template>
        <template v-else>
          <IconFlame
            v-if="movement.fast"
            :size="12"
          />
          <component
            :is="rise > 0 ? IconArrowUp : IconArrowDown"
            v-if="!compact || !movement.fast"
            :size="12"
          />
          <template v-if="!compact">{{ Math.abs(rise) }}</template>
        </template>
      </span>
    </template>
    <div class="text-xs leading-5 tabular-number">
      <strong>主力净流入 · {{ title }}{{ movement.isNew ? '' : ' ' + Math.abs(rise) + ' 名' }}</strong>
      <p class="text-slate-300">
        {{ movement.isNew ? '相邻榜单' : '约 10 分钟' }} · {{ clock.format(movement.from) }} → {{ clock.format(movement.to) }}
      </p>
      <p>名次：{{ movement.before ? '#' + movement.before.rank : '百强外' }} → #{{ movement.current.rank }}</p>
      <p>净流入：{{ money(movement.before?.amount ?? null) }} → {{ money(movement.current.amount) }}</p>
      <p v-if="movement.before">
        金额变化：{{ money(movement.current.amount - movement.before.amount) }}
      </p>
      <p v-if="movement.isNew && movement.fast">
        约 10 分钟提升 {{ rise }} 名
      </p>
    </div>
  </AppTooltip>
</template>
