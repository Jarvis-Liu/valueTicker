/** @file 市场概览展示顺序及数据源标识；海外品种仅用于概览，不加入用户分组。 */
import type { SecurityItem } from '~~/shared/types/stock'

export const MARKET_INDEX_SECURITIES = [
  createMarketIndex('SSE:000001', '上证指数', 'SSE', '000001', { tencent: 'sh000001' }),
  createMarketIndex('SZSE:399001', '深证成指', 'SZSE', '399001', { tencent: 'sz399001' }),
  createMarketIndex('SZSE:399006', '创业板指', 'SZSE', '399006', { tencent: 'sz399006' }),
  createMarketIndex('SSE:000688', '科创50', 'SSE', '000688', { tencent: 'sh000688' }),
  createMarketIndex('KOSPI:KS11', '韩国KOSPI', 'SSE', 'KS11', { eastmoney: '100.KS11' }),
  // 沿用概览的 SecurityItem 结构，真实市场由 eastmoney 标识指定，SSE 不是期货交易所。
  createMarketIndex('FUTURES:NQ00Y', '纳指100期货', 'SSE', 'NQ00Y', { eastmoney: '103.NQ00Y' })
] satisfies SecurityItem[]

/**
 * 构建概览品种，显式数据源标识优先于沪深回退规则。
 * @param securityId 概览内唯一标识。
 * @param name 展示名称。
 * @param exchange 兼容现有证券结构的交易所字段，海外品种以 Provider 标识为准。
 * @param code 上游品种代码。
 * @param providerSymbols 支持的数据源标识；无腾讯标识时仅腾讯模式不提供数据。
 * @returns 不参与普通股票板块或筹码计算的概览证券。
 */
function createMarketIndex(
  securityId: string,
  name: string,
  exchange: SecurityItem['exchange'],
  code: string,
  providerSymbols: { tencent?: string, eastmoney?: string }
): SecurityItem {
  return {
    securityId,
    exchange,
    code,
    name,
    securityType: 'UNKNOWN',
    board: 'UNKNOWN',
    boardLabel: '',
    pricePrecision: 2,
    providerSymbols: {
      ...providerSymbols,
      eastmoney: providerSymbols.eastmoney ?? `${exchange === 'SSE' ? '1' : '0'}.${code}`
    }
  }
}
