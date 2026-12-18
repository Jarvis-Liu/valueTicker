import type { SecurityAlerts } from '~~/shared/types/stock'

export const smartLabels = {
  highDrawdown: '从今日最高回落',
  lowRebound: '从今日最低反弹',
  rapidRise: '近5分钟快速上涨',
  rapidFall: '近5分钟快速下跌'
}
export type SmartKind = keyof typeof smartLabels
export const smartKinds = Object.keys(smartLabels) as SmartKind[]
export type SmartSettings = { enabled: boolean } & Record<SmartKind, { enabled: boolean, threshold: number }>

/** 创建互相独立的设置草稿。@returns 首次使用默认开启日内 3%、短时 2%。 */
export function defaultSmartSettings(): SmartSettings {
  return {
    enabled: true,
    highDrawdown: { enabled: true, threshold: 3 },
    lowRebound: { enabled: true, threshold: 3 },
    rapidRise: { enabled: true, threshold: 2 },
    rapidFall: { enabled: true, threshold: 2 }
  }
}

/**
 * 校验百分比，最多两位小数，排除空输入。
 * @param value 输入或缓存值。
 * @returns 是否为有效阈值。
 */
export function validThreshold(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && Number(value.toFixed(2)) === value
}

/**
 * 复制浏览器设置，去掉响应式代理，容忍旧缓存缺少部分字段。
 * @param input 当前设置或未初始化数据。
 * @returns 可独立修改、可传入 Worker 的对象。
 */
export function copySmartSettings(input?: SmartSettings): SmartSettings {
  const result = defaultSmartSettings()
  if (typeof input?.enabled === 'boolean') result.enabled = input.enabled
  for (const kind of smartKinds) {
    const item = input?.[kind]
    if (typeof item?.enabled === 'boolean') result[kind].enabled = item.enabled
    if (validThreshold(item?.threshold)) result[kind].threshold = item.threshold
  }
  return result
}

/**
 * 统一界面与引擎的覆盖口径。
 * @param alerts 单只证券的自定义提醒。
 * @returns 至少有一条已启用的规则时为真，单独设置成本价不算。
 */
export function hasActiveRules(alerts?: SecurityAlerts) {
  return alerts?.rules.some(rule => rule.enabled) ?? false
}
