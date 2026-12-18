<script setup lang="ts">
import { Switch } from '@headlessui/vue'
import { smartLabels, validThreshold, type SmartSettings } from '~/utils/smart-alerts'

defineProps<{ coverage: number }>()
const draft = defineModel<SmartSettings>({ required: true })
const groups = [
  { name: '日内异动', keys: ['highDrawdown', 'lowRebound'] },
  { name: '短时异动', keys: ['rapidRise', 'rapidFall'] }
] as const
</script>

<template>
  <div class="space-y-4 px-5 py-5 sm:px-6">
    <div class="rounded-xl bg-emerald-50/70 p-3">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-semibold text-emerald-950">
          智能异动提醒
        </h3>
        <div class="flex items-center gap-2">
          <span
            class="text-[11px] font-medium"
            :class="draft.enabled ? 'text-emerald-700' : 'text-slate-500'"
          >
            {{ draft.enabled ? '已开启' : '已关闭' }}
          </span>
          <Switch
            v-model="draft.enabled"
            aria-label="智能异动提醒总开关"
            class="inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors"
            :class="draft.enabled ? 'bg-emerald-600' : 'bg-slate-300'"
          >
            <span
              aria-hidden="true"
              class="h-5 w-5 rounded-full bg-white shadow-sm transition-transform"
              :class="draft.enabled && 'translate-x-5'"
            />
          </Switch>
        </div>
      </div>
      <p class="mt-1 text-[11px] leading-5 text-emerald-800">
        仅监测已开启自定义提醒的证券，全部分组共 {{ coverage }} 只。
      </p>
    </div>
    <section
      v-for="group in groups"
      :key="group.name"
      :class="{ 'opacity-50': !draft.enabled }"
    >
      <h4 class="mb-2 text-xs font-semibold text-slate-800">
        {{ group.name }}
      </h4>
      <div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3">
        <div
          v-for="key in group.keys"
          :key="key"
          class="flex items-center gap-3 py-2.5"
        >
          <label class="flex flex-1 items-center justify-between gap-2 text-xs font-medium text-slate-700">
            {{ smartLabels[key] }}
            <span class="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-slate-400 transition-shadow focus-within:border-emerald-500 focus-within:text-emerald-600 focus-within:ring-2 focus-within:ring-emerald-100">
              <input
                v-model.number="draft[key].threshold"
                type="number"
                min="0.01"
                step="0.01"
                inputmode="decimal"
                :aria-invalid="!validThreshold(draft[key].threshold)"
                :disabled="!draft.enabled || !draft[key].enabled"
                class="threshold-input w-12 bg-transparent text-right text-slate-800 tabular-nums disabled:text-slate-400"
              >
              %
            </span>
          </label>
          <Switch
            v-model="draft[key].enabled"
            :disabled="!draft.enabled"
            :aria-label="smartLabels[key] + '开关'"
            class="inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:cursor-not-allowed"
            :class="draft[key].enabled ? 'bg-emerald-600' : 'bg-slate-300'"
          >
            <span
              aria-hidden="true"
              class="h-4 w-4 rounded-full bg-white shadow-sm transition-transform"
              :class="draft[key].enabled && 'translate-x-4'"
            />
          </Switch>
        </div>
      </div>
    </section>
    <p class="text-[11px] leading-5 text-slate-500">
      日内以今日最高、最低价为准；短时异动需连续积累约 5 分钟行情。每种异动持续期间只提醒一次，幅度降至阈值的 60% 后可再次提醒。
    </p>
  </div>
</template>

<style scoped>
.threshold-input {
  appearance: textfield;
}
.threshold-input:focus {
  outline: none;
  box-shadow: none;
}
.threshold-input::-webkit-inner-spin-button,
.threshold-input::-webkit-outer-spin-button {
  appearance: none;
  margin: 0;
}
</style>
