<!--
@file 完整 Top 100 榜单弹框：负责名称/代码本地搜索、列表滚动及二次入组弹框的事件转发。
不直接请求榜单或保存用户配置，添加完成后保留搜索条件和榜单滚动位置。
-->
<script setup lang="ts">
import { Dialog, DialogPanel, DialogTitle, TransitionRoot } from '@headlessui/vue'
import { IconSearch, IconX } from '@tabler/icons-vue'
import type { FundFlowLeaderboard, LeaderboardEntry } from '~~/shared/types/fund-flow-leaderboard'
import { filterLeaderboardEntries } from '~/utils/fund-flow-leaderboard-view'
import FundFlowLeaderboardList from './FundFlowLeaderboardList.vue'
import AddSecurityToGroup from '~/components/securities/AddSecurityToGroup.vue'
import type { AddSecurityToGroupResult } from '~/types/security-group'

const props = defineProps<{
  /** 是否展示完整榜单弹框。 */
  open: boolean
  /** 父页面共享的榜单数据，不因搜索或打开弹框重新获取。 */
  board: FundFlowLeaderboard | null
  /** 全部分组内的自选证券标识，用于对勾与添加入口判定。 */
  watchlistIds: ReadonlySet<string>
  /** 正在查询或保存的证券 ID；非空时禁止关闭上层弹框。 */
  addingSecurityId: string | null
  /** 二次入组弹框对应的证券；非空时保留上层榜单。 */
  pendingEntry: LeaderboardEntry | null
  /** 是否禁用榜单内所有添加按钮。 */
  addDisabled: boolean
  /** 宿主提供的添加成功或已在自选中的提示。 */
  addFeedback: string
}>()
const emit = defineEmits<{
  /** 无二次弹框及提交任务时请求关闭完整榜单。 */
  close: []
  /** 用户点击添加入口，将证券交给宿主建立待添加状态。 */
  add: [entry: LeaderboardEntry]
  trendOpen: [entry: LeaderboardEntry]
  /** 转发公共组件的成功结果，由宿主更新反馈并清空待添加状态。 */
  added: [result: AddSecurityToGroupResult]
  /** 转发查询及保存状态，协调行内加载和上层关闭保护。 */
  busyChange: [busy: boolean]
  /** 用户取消二次弹框，通知宿主清空待添加证券。 */
  cancelAdd: []
}>()
/** 当前本地搜索关键字，仅作用于当前 Top 100。 */
const search = ref('')
/** 搜索框 DOM，供初始焦点和清空后的焦点恢复使用。 */
const searchInput = ref<HTMLInputElement | null>(null)
/** 无障碍 label 与搜索框关联的唯一标识。 */
const searchInputId = useId()
/** 榜单滚动容器，搜索条件变化时将其滚回顶部。 */
const listViewport = ref<HTMLElement | null>(null)
/** 搜索结果数量只统计当前榜单的前 100 名。 */
const matchCount = computed(() => filterLeaderboardEntries(props.board?.entries ?? [], search.value).length)

// 等 DOM 更新后还原搜索和滚动，不监听二次弹框显隐，避免打断浏览位置。
watch(() => props.open, resetSearchOnOpen, { flush: 'post' })
watch(search, resetListScroll, { flush: 'post' })

/**
 * 每次打开完整榜单时还原搜索，避免沿用上次的筛选条件。
 * @param open 弹框当前是否打开。
 * @returns 无返回值；关闭时保留内部状态，重新打开时清空并回到列表顶部。
 */
function resetSearchOnOpen(open: boolean) {
  if (!open) return
  search.value = ''
  resetListScroll()
}

/**
 * 将结果区滚动到顶部，方便从第一条匹配结果开始查看。
 * @returns 无返回值；列表未挂载时不执行任何操作。
 */
function resetListScroll() {
  if (listViewport.value) listViewport.value.scrollTop = 0
}

/**
 * 清空本地搜索并将焦点还给输入框，支持继续键盘输入。
 * @returns 无返回值，不触发网络请求。
 */
function clearSearch() {
  search.value = ''
  searchInput.value?.focus()
}

/**
 * 处理关闭按钮、遮罩和 Escape；保存期间保留面板，避免请求完成后无处显示结果。
 * @returns 无返回值；仅在二次弹框已关闭且没有提交任务时通知父组件关闭。
 */
function requestClose() {
  if (!props.pendingEntry && !props.addingSecurityId) emit('close')
}
</script>

<template>
  <TransitionRoot
    as="template"
    :show="open"
  >
    <Dialog
      class="relative z-[70]"
      :initial-focus="searchInput"
      @close="requestClose"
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
              :disabled="Boolean(addingSecurityId)"
              @click="requestClose"
            >
              <IconX :size="18" />
            </button>
          </div>
          <div class="shrink-0 border-b border-slate-100 px-5 py-3">
            <div class="relative">
              <label
                :for="searchInputId"
                class="sr-only"
              >搜索当前 Top 100 中的股票名称或代码</label>
              <IconSearch
                :size="16"
                class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                :id="searchInputId"
                ref="searchInput"
                v-model="search"
                type="text"
                role="searchbox"
                autocomplete="off"
                :spellcheck="false"
                placeholder="搜索榜内股票名称 / 代码"
                class="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-10 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-400 focus:bg-white focus:outline-none"
              >
              <button
                v-if="search"
                type="button"
                class="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="清空榜单搜索"
                @click="clearSearch"
              >
                <IconX :size="14" />
              </button>
            </div>
            <p
              class="mt-2 text-[11px] text-slate-400"
              aria-live="polite"
            >
              {{ search.trim() ? `找到 ${matchCount} 只股票 · 保留原榜单名次` : '搜索范围：当前榜单前 100 名' }}
            </p>
            <p class="mt-1 text-[11px] leading-4 text-slate-400">
              点击代码旁的“＋”，选择分组后确认加入自选
            </p>
            <p
              v-if="addFeedback"
              role="status"
              class="mt-2 text-xs text-emerald-700"
            >
              {{ addFeedback }}
            </p>
          </div>
          <div
            ref="listViewport"
            class="hover-scrollbar min-h-0 overflow-y-auto px-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
            tabindex="0"
            role="region"
            aria-label="完整主力净流入榜单"
          >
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
              :watchlist-ids="watchlistIds"
              :search="search"
              allow-add
              add-label="选择分组后加入自选"
              :add-disabled="addDisabled"
              :adding-security-id="addingSecurityId"
              @add="emit('add', $event)"
              @trend-open="emit('trendOpen', $event)"
            />
            <p
              v-if="search.trim() && matchCount === 0"
              class="py-10 text-center text-sm text-slate-400"
            >
              当前 Top 100 中未找到匹配的股票
            </p>
          </div>
        </DialogPanel>
      </div>
      <AddSecurityToGroup
        v-if="pendingEntry"
        :key="pendingEntry.securityId"
        :code="pendingEntry.code"
        @added="emit('added', $event)"
        @busy-change="emit('busyChange', $event)"
        @cancel="emit('cancelAdd')"
      />
    </Dialog>
  </TransitionRoot>
</template>
