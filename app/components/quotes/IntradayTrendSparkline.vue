<!--
@file 分时小趋势图：绘制昨收基准与价格曲线，可点击打开详情，刷新时用半透明流光提示加载。
loading 由宿主根据真实请求状态传入，组件自身不请求数据、不改变轮询策略。
-->
<script setup lang="ts">
import type { IntradayTrendPoint, SecurityIntradayTrend } from '~/services/quotes/types'

const props = defineProps<{
  trend?: SecurityIntradayTrend
  interactive?: boolean
  /** 实际请求期间显示半透明流光遮罩，保留旧曲线；缺省关闭，不影响其他调用方。 */
  loading?: boolean
}>()

const emit = defineEmits<{
  open: []
}>()

const chartWidth = 96
const chartHeight = 32
const padding = 2
// 东财分时均价字段待核对，暂不绘制，避免错误数据影响走势展示。
const showAverageLine = false

const chartData = computed(() => {
  const points = props.trend?.points ?? []
  const prices = points.map(point => point.price).filter(isFiniteNumber)
  if (!prices.length) return null

  const reference = Number.isFinite(props.trend?.previousClose) ? props.trend!.previousClose : prices[0]!
  const averagePrices = showAverageLine && props.trend?.provider === 'EASTMONEY'
    ? points.map(point => point.averagePrice).filter(isFiniteNumber)
    : []
  const distance = Math.max(...[...prices, ...averagePrices].map(price => Math.abs(price - reference)), 0.01)
  const usableWidth = chartWidth - padding * 2
  const usableHeight = chartHeight - padding * 2
  const toX = (index: number) => padding + (points.length <= 1 ? usableWidth / 2 : index / (points.length - 1) * usableWidth)
  const toY = (price: number) => padding + (distance - (price - reference)) / (distance * 2) * usableHeight

  const toPolyline = (value: 'price' | 'averagePrice') => points
    .map((point, index) => ({ index, value: point[value] }))
    .filter((point): point is { index: number, value: number } => isFiniteNumber(point.value))
    .map(point => `${toX(point.index).toFixed(2)},${toY(point.value).toFixed(2)}`)
    .join(' ')

  return {
    pricePoints: toPolyline('price'),
    averagePoints: showAverageLine && props.trend?.provider === 'EASTMONEY' ? toPolyline('averagePrice') : '',
    previousCloseY: toY(reference)
  }
})

const toneClass = computed(() => {
  const trend = props.trend
  const lastPrice = lastFinitePrice(trend?.points ?? [])
  if (!trend || !Number.isFinite(lastPrice) || !Number.isFinite(trend.previousClose)) return 'text-slate-300'
  if (lastPrice > trend.previousClose) return 'text-rose-500'
  if (lastPrice < trend.previousClose) return 'text-emerald-500'
  return 'text-slate-400'
})

function isFiniteNumber(value: number | null | undefined): value is number {
  return Number.isFinite(value)
}

function lastFinitePrice(points: IntradayTrendPoint[]) {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const price = points[index]?.price
    if (isFiniteNumber(price)) return price
  }
  return Number.NaN
}
</script>

<template>
  <component
    :is="interactive ? 'button' : 'div'"
    :type="interactive ? 'button' : undefined"
    class="relative flex h-9 w-24 items-center justify-center rounded-lg"
    :class="[
      loading && 'overflow-hidden',
      interactive && 'group/chart outline-none transition hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-1'
    ]"
    :aria-label="interactive ? '打开当日分时详情' : undefined"
    :title="interactive ? '查看当日分时详情' : undefined"
    :aria-busy="Boolean(loading)"
    @click="interactive && emit('open')"
  >
    <svg
      v-if="trend?.status === 'READY' && chartData?.pricePoints"
      :viewBox="`0 0 ${chartWidth} ${chartHeight}`"
      class="h-8 w-24 overflow-visible transition-transform group-hover/chart:scale-[1.03]"
      aria-label="当日分时走势"
      role="img"
    >
      <line
        x1="0"
        :y1="chartData.previousCloseY"
        :x2="chartWidth"
        :y2="chartData.previousCloseY"
        class="stroke-slate-200"
        stroke-dasharray="2 2"
      />
      <polyline
        :points="chartData.pricePoints"
        class="fill-none stroke-current"
        :class="toneClass"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="1.8"
      />
      <polyline
        v-if="showAverageLine && chartData.averagePoints"
        :points="chartData.averagePoints"
        class="fill-none"
        stroke="#fbbf24"
        stroke-dasharray="3 1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="1.5"
      />
    </svg>
    <span
      v-else
      class="text-[11px] text-slate-300"
    >--</span>
    <span
      v-if="loading"
      class="trend-loading-overlay pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-lg"
      role="status"
      aria-label="分时走势加载中"
    >
      <span class="sr-only">分时走势加载中</span>
    </span>
  </component>
</template>

<style scoped>
/* 整块遮罩持续覆盖图表；旧曲线仍可透出，不依赖移动光带才产生遮挡，也不拦截点击。 */
.trend-loading-overlay {
  background: rgb(248 250 252 / 45%);
}

/* 光带只平移、不动画背景位置；限制在小图区域，避免影响表格布局和相邻内容。 */
.trend-loading-overlay::after {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 100%;
  background: linear-gradient(
    105deg,
    transparent,
    rgb(226 232 240 / 8%) 30%,
    rgb(255 255 255 / 65%) 50%,
    rgb(226 232 240 / 8%) 70%,
    transparent
  );
  transform: translateX(-100%);
  animation: trend-loading-shimmer 3.6s linear infinite;
}

@keyframes trend-loading-shimmer {
  to {
    transform: translateX(100%);
  }
}

/* 减少动态效果时保留静态加载提示，避免持续运动。 */
@media (prefers-reduced-motion: reduce) {
  .trend-loading-overlay::after {
    animation: none;
    transform: translateX(0);
  }
}
</style>
