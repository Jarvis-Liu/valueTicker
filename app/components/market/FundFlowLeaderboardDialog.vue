<script setup lang="ts">
import { Dialog, DialogPanel, DialogTitle, TransitionRoot } from '@headlessui/vue'
import { IconX } from '@tabler/icons-vue'
import type { FundFlowLeaderboard } from '~~/shared/types/fund-flow-leaderboard'
import FundFlowLeaderboardList from './FundFlowLeaderboardList.vue'

defineProps<{ open: boolean, board: FundFlowLeaderboard | null }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <TransitionRoot
    as="template"
    :show="open"
  >
    <Dialog
      class="relative z-[70]"
      @close="emit('close')"
    >
      <div class="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px]" />
      <div class="fixed inset-0 grid place-items-center p-3 sm:p-6">
        <DialogPanel class="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div class="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <DialogTitle class="text-sm font-semibold text-slate-900">
                主力净流入 Top 100
              </DialogTitle>
              <p class="mt-1 text-xs text-slate-400">
                {{ board?.tradeDate }} · 东财 · {{ board?.phase === 'CLOSE' ? '收盘榜单' : '盘中暂榜' }}
              </p>
            </div>
            <button
              type="button"
              class="icon-button shrink-0"
              aria-label="关闭排行榜"
              @click="emit('close')"
            >
              <IconX :size="18" />
            </button>
          </div>
          <div class="min-h-0 overflow-y-auto px-5">
            <p
              v-if="board?.warning"
              class="py-3 text-xs leading-5 text-amber-700"
            >
              {{ board.warning }}
            </p>
            <FundFlowLeaderboardList
              v-if="board"
              :board="board"
              :limit="100"
            />
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  </TransitionRoot>
</template>
