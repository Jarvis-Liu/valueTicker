<!--
@file 公共证券入组二次弹框：通过 v-if 挂载打开，展示分组下拉框并处理查询、保存和错误反馈。
只接收证券代码及可选默认分组；保存成功或取消后由宿主卸载，保存期间不可关闭。
-->
<script setup lang="ts">
import { IconCheck, IconChevronDown, IconFolder, IconLoader2, IconX } from '@tabler/icons-vue'
import { Dialog, DialogPanel, DialogTitle, Listbox, ListboxButton, ListboxLabel, ListboxOption, ListboxOptions } from '@headlessui/vue'
import { useAddSecurityToGroup } from '~/composables/useAddSecurityToGroup'
import type { AddSecurityToGroupResult } from '~/types/security-group'

const props = defineProps<{
  /** 需要添加的证券代码；确认时查询完整股票或 ETF 元数据。 */
  code: string
  /** 可选默认分组 ID；传入时默认选中，用户仍可切换。 */
  targetGroupId?: string
}>()
const emit = defineEmits<{
  /** 添加或同组已存在时返回结果，通知宿主更新反馈并关闭弹框。 */
  added: [result: AddSecurityToGroupResult]
  /** 空闲状态下取消、点击遮罩或按 Escape 时通知宿主关闭。 */
  cancel: []
  /** 同步查询和保存的忙碌状态，避免宿主切换证券或提前销毁弹框。 */
  busyChange: [busy: boolean]
}>()
/** 复用入组状态与动作；默认分组与证券变化时由下方监听重置。 */
const { groups, selectedGroupId, loading, error, confirmDisabled, initialize, reset, submit } = useAddSecurityToGroup(() => ({ code: props.code }), () => props.targetGroupId)
/** 当前选中分组的完整信息，用于下拉按钮展示名称。 */
const selectedGroup = computed(() => groups.value.find(group => group.id === selectedGroupId.value))
/** 弹框初始焦点，保证无分组时依然存在可聚焦元素。 */
const cancelButton = ref<HTMLButtonElement | null>(null)

// 独立使用时补载用户配置；切换入参后恢复默认分组并清空上次错误。
onMounted(initialize)
watch(() => [props.code, props.targetGroupId], reset, { flush: 'post' })

/**
 * 向宿主同步提交状态，使其避免在提交期间切换证券或销毁面板。
 * @param busy 当前是否正在查询并保存。
 * @returns 无返回值，仅发送状态事件。
 */
function notifyBusy(busy: boolean) {
  emit('busyChange', busy)
}
// 同步通知宿主，确保任务开始后立即禁用上层关闭和其他添加入口。
watch(loading, notifyBusy, { flush: 'sync' })

/**
 * 执行入组并向宿主返回成功结果；失败留在当前面板，方便重试。
 * @returns 提交完成后结束；本组件不自行关闭父级弹框。
 */
async function confirmAdd() {
  const result = await submit()
  if (result) emit('added', result)
}

/**
 * 统一处理取消、遮罩与 Escape；提交期间禁止关闭，保证保存结果可见。
 * @returns 无返回值；空闲时发送 cancel，由调用方卸载弹框并恢复上层焦点。
 */
function requestClose() {
  if (!loading.value) emit('cancel')
}
</script>

<template>
  <Dialog
    :open="true"
    :initial-focus="cancelButton"
    class="relative z-[90]"
    @close="requestClose"
  >
    <div
      class="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px]"
      aria-hidden="true"
    />
    <div class="fixed inset-0 grid place-items-center overflow-y-auto p-4">
      <DialogPanel class="flex w-full max-w-md flex-col rounded-2xl bg-white shadow-2xl">
        <div class="shrink-0 border-b border-slate-100 px-5 py-4">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <DialogTitle class="truncate text-sm font-semibold text-slate-900">
                添加证券 · {{ code }}
              </DialogTitle>
              <p class="mt-1 text-[11px] text-slate-500">
                请选择目标分组，然后确认添加
              </p>
            </div>
            <button
              type="button"
              class="rounded p-1 text-slate-400 hover:text-slate-700 disabled:opacity-50"
              :disabled="loading"
              aria-label="取消选择分组"
              @click="requestClose"
            >
              <IconX :size="15" />
            </button>
          </div>
        </div>
        <div class="px-5 py-4">
          <Listbox
            v-model="selectedGroupId"
            as="div"
            class="relative"
            :disabled="loading || !groups.length"
          >
            <ListboxLabel class="block text-xs font-medium text-slate-600">
              目标分组
            </ListboxLabel>
            <ListboxButton
              class="group mt-2 flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 text-left outline-none transition hover:border-emerald-300 hover:bg-white focus-visible:border-emerald-400 focus-visible:ring-4 focus-visible:ring-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <IconFolder
                :size="18"
                class="shrink-0 text-emerald-700"
              />
              <span
                class="min-w-0 flex-1 truncate text-sm"
                :class="selectedGroup ? 'font-medium text-slate-800' : 'text-slate-400'"
              >
                {{ selectedGroup?.name || (groups.length ? '请选择目标分组' : '暂无可用分组') }}
              </span>
              <IconChevronDown
                :size="16"
                class="shrink-0 text-slate-400 transition group-data-[headlessui-state=open]:rotate-180"
              />
            </ListboxButton>
            <ListboxOptions class="hover-scrollbar absolute z-[100] mt-2 max-h-[min(15rem,35dvh)] w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10 outline-none">
              <ListboxOption
                v-for="group in groups"
                :key="group.id"
                v-slot="{ active, selected }"
                :value="group.id"
                as="template"
              >
                <li
                  class="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm"
                  :class="active ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700'"
                >
                  <span class="min-w-0 flex-1 truncate">{{ group.name }}</span>
                  <IconCheck
                    v-if="selected"
                    :size="16"
                    class="shrink-0 text-emerald-600"
                  />
                </li>
              </ListboxOption>
            </ListboxOptions>
          </Listbox>
          <p
            v-if="!groups.length"
            class="mt-2 text-xs text-amber-700"
          >
            暂无可用分组，请先创建分组。
          </p>
          <p
            v-if="error"
            role="alert"
            class="mt-2 text-xs text-rose-600"
          >
            {{ error }}
          </p>
        </div>
        <div class="flex shrink-0 justify-end gap-2 border-t border-slate-100 px-5 py-4">
          <button
            ref="cancelButton"
            type="button"
            class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 disabled:opacity-50"
            :disabled="loading"
            @click="requestClose"
          >
            取消
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="confirmDisabled"
            @click="confirmAdd"
          >
            <IconLoader2
              v-if="loading"
              :size="13"
              class="animate-spin"
            />
            {{ loading ? '正在添加…' : '确认添加' }}
          </button>
        </div>
      </DialogPanel>
    </div>
  </Dialog>
</template>
