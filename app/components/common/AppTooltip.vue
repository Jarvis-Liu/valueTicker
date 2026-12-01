<!--
@file 统一 Tooltip：提供触发按钮、主题/宽度配置及 Teleport 气泡定位。
气泡不拦截鼠标，点击事件交给宿主处理；不包含业务请求。
-->
<script setup lang="ts">
const props = withDefaults(defineProps<{
  /** 触发按钮的无障碍名称，建议与气泡内容含义一致。 */
  label: string
  /** 首选出现方向；空间不足时翻转或约束在视口内，默认 top。 */
  placement?: 'bottom' | 'left' | 'top'
  /** 气泡配色：浅色、深绿或黑色；默认 light。 */
  variant?: 'dark' | 'light' | 'black'
  /** 气泡宽度预设；auto 按内容宽度展示，均限制在视口内。 */
  width?: 'sm' | 'lg' | 'auto'
  /** 追加到触发按钮的样式类，用于紧凑图标或自选角标。 */
  triggerClass?: string
  /** 禁用原生触发按钮，阻止新增交互与点击。 */
  disabled?: boolean
}>(), {
  placement: 'top',
  variant: 'light',
  width: 'sm',
  triggerClass: '',
  disabled: false
})

const emit = defineEmits<{
  /** 触发按钮被点击时通知宿主；无参数，不自行执行业务动作。 */
  click: []
}>()

/** 气泡唯一标识，与触发按钮的 aria-describedby 关联。 */
const tooltipId = useId()
/** 触发按钮 DOM，用于计算定位基准。 */
const trigger = ref<HTMLButtonElement | null>(null)
/** Teleport 后的气泡 DOM，用于读取实际尺寸。 */
const tooltip = ref<HTMLElement | null>(null)
/** 鼠标悬浮或键盘聚焦时显示气泡。 */
const visible = ref(false)
/** 气泡相对于视口的像素坐标，用于 fixed 定位。 */
const position = reactive({ top: '0px', left: '0px' })

/**
 * 显示气泡，等待挂载后按实际尺寸定位。
 * @returns 无返回值；定位在下一次 DOM 更新后执行。
 */
function show() {
  visible.value = true
  void nextTick(updatePosition)
}

/**
 * 隐藏气泡，但保留上次定位值供下次显示时更新。
 * @returns 无返回值；不改变触发按钮的焦点或宿主状态。
 */
function hide() {
  visible.value = false
}

/**
 * 按方向、触发位置与气泡尺寸重新计算视口坐标，并限制气泡不越界。
 * @returns 无返回值；触发按钮或气泡尚未挂载时不计算。
 */
function updatePosition() {
  if (!trigger.value || !tooltip.value) return
  const triggerRect = trigger.value.getBoundingClientRect()
  const tooltipRect = tooltip.value.getBoundingClientRect()
  const gap = 8
  const viewportPadding = 8
  let top = triggerRect.top - tooltipRect.height - gap
  let left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2

  if (props.placement === 'bottom') {
    top = triggerRect.bottom + gap
    left = triggerRect.left
  } else if (props.placement === 'left') {
    top = triggerRect.top + triggerRect.height / 2 - tooltipRect.height / 2
    left = triggerRect.left - tooltipRect.width - gap
    if (left < viewportPadding) left = triggerRect.right + gap
  } else if (top < viewportPadding) {
    top = triggerRect.bottom + gap
  }

  position.top = `${Math.min(Math.max(top, viewportPadding), window.innerHeight - tooltipRect.height - viewportPadding)}px`
  position.left = `${Math.min(Math.max(left, viewportPadding), window.innerWidth - tooltipRect.width - viewportPadding)}px`
}

/** 挂载后监听捕获阶段滚动和窗口缩放，使 Teleport 气泡跟随触发位置；无返回值。 */
onMounted(() => {
  window.addEventListener('scroll', updatePosition, true)
  window.addEventListener('resize', updatePosition)
})

/** 卸载前移除同一组事件监听，避免组件销毁后遗留回调；无返回值。 */
onBeforeUnmount(() => {
  window.removeEventListener('scroll', updatePosition, true)
  window.removeEventListener('resize', updatePosition)
})
</script>

<template>
  <span class="inline-flex shrink-0">
    <button
      ref="trigger"
      type="button"
      class="grid h-5 w-5 place-items-center rounded-md outline-none transition focus-visible:ring-2"
      :class="[variant === 'dark'
        ? 'text-emerald-100/55 hover:bg-white/10 hover:text-emerald-200 focus-visible:ring-emerald-300/40'
        : 'text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 focus-visible:ring-emerald-300', triggerClass]"
      :disabled="disabled"
      :aria-label="label"
      :aria-describedby="visible ? tooltipId : undefined"
      @mouseenter="show"
      @mouseleave="hide"
      @focus="show"
      @blur="hide"
      @click="emit('click')"
    >
      <slot name="trigger" />
    </button>

    <Teleport to="body">
      <Transition
        enter-active-class="transition duration-150 ease-out"
        enter-from-class="translate-y-1 opacity-0"
        enter-to-class="translate-y-0 opacity-100"
        leave-active-class="transition duration-100 ease-in"
        leave-from-class="translate-y-0 opacity-100"
        leave-to-class="translate-y-1 opacity-0"
      >
        <div
          v-if="visible"
          :id="tooltipId"
          ref="tooltip"
          role="tooltip"
          class="pointer-events-none fixed z-[120] rounded-xl border px-3 py-2.5 text-left shadow-xl"
          :class="[
            width === 'lg' ? 'w-80 max-w-[calc(100vw-2rem)]' : width === 'auto' ? 'w-max max-w-[calc(100vw-2rem)]' : 'w-64 max-w-[calc(100vw-2rem)]',
            variant === 'black'
              ? 'border-slate-900 bg-slate-900 text-white shadow-slate-900/15'
              : variant === 'dark'
                ? 'border-emerald-300/15 bg-[#102f2a] text-emerald-50/75 shadow-slate-950/35'
                : 'border-slate-200 bg-white text-slate-500 shadow-slate-900/10'
          ]"
          :style="position"
        >
          <slot />
        </div>
      </Transition>
    </Teleport>
  </span>
</template>
