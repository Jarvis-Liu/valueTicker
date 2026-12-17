/** @file 保存确认后局部更新单证券提醒，保留其他分组和证券配置，不依赖全量响应。 */
import type { AlertRule, SecurityAlerts, UserStockConfig } from '~~/shared/types/stock'

/**
 * 根据已成功提交的内容更新本地配置，清空成本时移除属性，不保留旧值或存入 null。
 * @param config 当前本地配置，冲突重试后使用重新加载的版本。
 * @param securityId 本次保存证券。
 * @param rules 已保存提醒规则。
 * @param costPrice 省略保留当前成本，null 清空，数字更新。
 * @param configVersion 服务端确认的新版本。
 * @returns 新配置对象；不修改原对象或其他证券。updatedAt 为本地确认时间。
 */
export function patchSecurityAlerts(config: UserStockConfig, securityId: string, rules: AlertRule[], costPrice: number | null | undefined, configVersion: number): UserStockConfig {
  const updatedAt = new Date().toISOString()
  const nextCostPrice = costPrice === undefined ? config.alerts[securityId]?.costPrice : costPrice
  const alerts = { ...config.alerts }
  if (rules.length || nextCostPrice != null) {
    const saved: SecurityAlerts = { securityId, rules: rules.map(rule => ({ ...rule })), updatedAt }
    if (nextCostPrice != null) saved.costPrice = nextCostPrice
    alerts[securityId] = saved
  } else {
    Reflect.deleteProperty(alerts, securityId)
  }
  return { ...config, configVersion, updatedAt, alerts }
}
