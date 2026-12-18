import { expect, it } from 'vitest'
import type { StockGroupMember } from '~~/shared/types/stock'
import { countGroupHeat } from './group-heat'

/**
 * 构造自选分组成员。
 * @param code 测试股票代码。
 * @returns 统一格式的股票成员。
 */
function member(code: string): StockGroupMember {
  return {
    securityId: 'SSE:' + code, code, name: code, exchange: 'SSE', securityType: 'STOCK',
    board: 'MAIN', boardLabel: '', pricePrecision: 2, providerSymbols: {}, addedAt: ''
  }
}

const a = member('600001')
const b = member('600002')
const hot = { status: 'TRADING', price: 10, changePercent: 5.01 } as const

/** 分组独立统计，“全部”不重复计算，回落到阈值时隐藏角标；无返回值。 */
it('按证券去重并跟随涨幅变化', () => {
  const groups = [
    { id: 'one', name: '一', sortOrder: 0, members: [a, b] },
    { id: 'two', name: '二', sortOrder: 1, members: [a] }
  ]
  const quotes = { [a.securityId]: { ...hot, changePercent: 6 }, [b.securityId]: hot }
  expect(Object.fromEntries(countGroupHeat(groups, quotes))).toEqual({ one: 2, two: 1, all: 2 })
  quotes[a.securityId] = { ...hot, changePercent: 5 }
  expect(Object.fromEntries(countGroupHeat(groups, quotes))).toEqual({ one: 1, all: 1 })
})

/** 验证缺失、异常、ETF 和下跌不计入；无返回值。 */
it('只统计有效上涨股票', () => {
  const groups = [{ id: 'one', name: '一', sortOrder: 0, members: [a, { ...b, securityType: 'ETF' as const }] }]
  expect(countGroupHeat(groups, {}).size).toBe(0)
  for (const quote of [
    { ...hot, status: 'STALE' as const }, { ...hot, status: 'SUSPENDED' as const },
    { ...hot, price: 0 }, { ...hot, changePercent: Infinity }, { ...hot, changePercent: -8 }
  ]) {
    expect(countGroupHeat(groups, { [a.securityId]: quote, [b.securityId]: hot }).size).toBe(0)
  }
})
