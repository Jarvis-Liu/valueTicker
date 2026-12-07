import type { SecurityItem } from '~~/shared/types/stock'
import type { QuoteProvider, QuoteProviderMode } from './types'

/**
 * 将用户选择的数据源模式解析为单只证券实际使用的 Provider。
 * 默认混合：北交所、海外指数和纳指期货走东财，其余走腾讯。
 * @param security 待请求证券及其显式 Provider 标识。
 * @param mode 用户选择的数据源模式。
 * @returns 实际 Provider；强制单一模式不会自动回退。
 */
export function resolveQuoteProvider(security: SecurityItem, mode: QuoteProviderMode): QuoteProvider {
  if (mode !== 'MIXED') return mode

  return security.exchange === 'BSE' || /^(100|103)\./.test(security.providerSymbols.eastmoney ?? '')
    ? 'EASTMONEY'
    : 'TENCENT'
}
