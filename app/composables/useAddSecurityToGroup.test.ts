/**
 * @file 通用证券入组业务单元测试：覆盖默认选组与改选、精确查询、ETF、同组防重、
 * 分组失效、并发提交及失败反馈；全部使用隔离 Store 和请求替身，不访问真实账户。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAddSecurityToGroup } from './useAddSecurityToGroup'
import type { SecurityGroupTarget } from '../types/security-group'
import type { SecurityItem } from '~~/shared/types/stock'

/** 提升到模块模拟前创建的搜索请求替身，每个测试独立设置返回值。 */
const search = vi.hoisted(() => vi.fn())
vi.mock('../services/api/stock-config', () => ({ searchSecuritiesRequest: search }))
/** 用于元数据精确匹配与保存断言的股票样本；ETF 用例基于该样本覆盖差异字段。 */
const security: SecurityItem = {
  /** 包含交易所的唯一证券标识。 */
  securityId: 'SSE:603986',
  /** 搜索输入与返回记录需要精确一致的代码。 */
  code: '603986',
  /** 搜索返回的可信展示名称。 */
  name: '兆易创新',
  /** 证券所属交易所。 */
  exchange: 'SSE',
  /** 样本所属主板。 */
  board: 'MAIN',
  /** 主板无需额外展示板块标签。 */
  boardLabel: '',
  /** 基准样本为普通股票。 */
  securityType: 'STOCK',
  /** 普通股票默认两位价格精度，ETF 测试改为三位。 */
  pricePrecision: 2,
  /** 保存时应完整保留的数据源证券标识。 */
  providerSymbols: { tencent: 'sh603986' }
}

/**
 * 创建隔离测试使用的 ref 容器。
 * @param value 初始状态。
 * @returns 可读写的 value 容器。
 */
function fakeRef<T>(value: T) {
  return { value }
}

/**
 * 每次读取时计算派生状态，用于模拟配置更新。
 * @param getter 派生状态读取器。
 * @returns 只读 value 容器。
 */
function fakeComputed<T>(getter: () => T) {
  return {
    /** 每次读取重新求值，模拟响应式配置变更；返回 getter 的当前结果。 */
    get value() {
      return getter()
    }
  }
}

/**
 * 构建独立分组 Store，避免测试访问真实用户配置或网络。
 * @param target 入口传入的证券标识，默认包含交易所。
 * @param targetGroupId 调用方指定的目标分组 ID；省略时不预选。
 * @returns Store 替身及通用添加控制器。
 */
function setup(target: SecurityGroupTarget = security, targetGroupId?: string) {
  const store = {
    /** 默认模拟用户配置已经加载，初始化失败用例会清空此属性。 */
    config: {},
    /** 模拟配置加载状态。 */
    loading: false,
    /** 模拟其他配置写入任务，供提交保护判断。 */
    saving: false,
    /** Store 提供的兜底错误信息。 */
    errorMessage: '',
    /** 两个独立目标分组，用于验证不预选、改选及跨组添加。 */
    stockGroups: [
      { id: 'default', name: '默认', members: [] as SecurityItem[] },
      { id: 'tech', name: '科技', members: [] as SecurityItem[] }
    ],
    /** 模拟配置加载动作，默认成功，可在用例中注入错误。 */
    loadConfig: vi.fn().mockResolvedValue(undefined),
    /** 模拟持久化动作，记录最终分组和完整证券信息。 */
    addMember: vi.fn().mockResolvedValue(security)
  }
  vi.stubGlobal('ref', fakeRef)
  vi.stubGlobal('computed', fakeComputed)
  vi.stubGlobal('useUserConfigStore', () => store)
  return { store, control: useAddSecurityToGroup(() => target, () => targetGroupId) }
}

// 每个用例恢复默认搜索结果，结束后移除 Nuxt 自动导入的全局替身，防止状态串扰。
beforeEach(() => search.mockReset().mockResolvedValue({ items: [security] }))
afterEach(() => vi.unstubAllGlobals())

describe('shared add security to group', () => {
  it('preselects the provided group, allows changing it and restores it on reset', async () => {
    const { store, control } = setup({ code: security.code }, 'tech')
    expect(control.selectedGroupId.value).toBe('tech')
    expect(control.confirmDisabled.value).toBe(false)
    control.selectedGroupId.value = 'default'
    await control.submit()
    expect(store.addMember).toHaveBeenCalledWith('default', security)
    control.reset()
    expect(control.selectedGroupId.value).toBe('tech')
  })

  it('does not replace an invalid provided group with another group', async () => {
    const { store, control } = setup({ code: security.code }, 'removed')
    expect(control.confirmDisabled.value).toBe(true)
    await control.submit()
    expect(search).not.toHaveBeenCalled()
    expect(store.addMember).not.toHaveBeenCalled()
    expect(control.error.value).toContain('请先选择')
  })

  it('does not preselect a group or request until confirmation', async () => {
    const { store, control } = setup()
    expect(control.selectedGroupId.value).toBe('')
    expect(control.confirmDisabled.value).toBe(true)
    await control.submit()
    expect(control.error.value).toContain('请先选择')
    expect(search).not.toHaveBeenCalled()
    expect(store.addMember).not.toHaveBeenCalled()
  })

  it('looks up exact metadata and saves to the selected group', async () => {
    const { store, control } = setup()
    control.selectedGroupId.value = 'tech'
    const result = await control.submit()
    expect(search).toHaveBeenCalledWith('603986')
    expect(store.addMember).toHaveBeenCalledWith('tech', security)
    expect(result).toEqual({ security, groupId: 'tech', groupName: '科技', alreadyExists: false })
    expect(control.loading.value).toBe(false)
  })

  it('allows adding to another group but does not write a same-group duplicate', async () => {
    const { store, control } = setup()
    store.stockGroups[0]!.members.push(security)
    control.selectedGroupId.value = 'tech'
    await control.submit()
    expect(store.addMember).toHaveBeenCalledTimes(1)
    control.selectedGroupId.value = 'default'
    expect((await control.submit())?.alreadyExists).toBe(true)
    expect(store.addMember).toHaveBeenCalledTimes(1)
  })

  it('supports code-only ETF input and preserves its precision and metadata', async () => {
    const etf: SecurityItem = { ...security, code: '510300', securityId: 'SSE:510300', securityType: 'ETF', board: 'ETF', pricePrecision: 3 }
    search.mockResolvedValueOnce({ items: [etf] })
    const { store, control } = setup({ code: '510300' })
    control.selectedGroupId.value = 'tech'
    await control.submit()
    expect(store.addMember).toHaveBeenCalledWith('tech', etf)
  })

  it('rejects a different exchange and ambiguous code-only matches', async () => {
    const other = { ...security, securityId: 'SZSE:603986' }
    const { store, control } = setup()
    control.selectedGroupId.value = 'tech'
    search.mockResolvedValueOnce({ items: [other] })
    await control.submit()
    expect(control.error.value).toContain('未找到匹配')
    const ambiguous = setup({ code: security.code }).control
    ambiguous.selectedGroupId.value = 'tech'
    search.mockResolvedValueOnce({ items: [security, other] })
    await ambiguous.submit()
    expect(ambiguous.error.value).toContain('多个市场')
    expect(store.addMember).not.toHaveBeenCalled()
  })

  it('does not fall back when the selected group is removed during lookup', async () => {
    const { store, control } = setup()
    control.selectedGroupId.value = 'tech'
    search.mockImplementationOnce(async () => {
      store.stockGroups.splice(1, 1)
      return { items: [security] }
    })
    await control.submit()
    expect(store.addMember).not.toHaveBeenCalled()
    expect(control.error.value).toContain('已不存在')
  })

  it('blocks concurrent submissions and retains actionable save errors', async () => {
    const { store, control } = setup()
    control.selectedGroupId.value = 'tech'
    let finishLookup: (value: { items: SecurityItem[] }) => void = () => {}
    search.mockReturnValueOnce(new Promise((resolve) => {
      finishLookup = resolve
    }))
    const pending = control.submit()
    await control.submit()
    expect(search).toHaveBeenCalledTimes(1)
    expect(control.confirmDisabled.value).toBe(true)
    store.addMember.mockRejectedValueOnce(new Error('分组已满'))
    finishLookup({ items: [security] })
    await pending
    expect(control.error.value).toBe('分组已满')
    expect(control.loading.value).toBe(false)
    control.reset()
    expect(control.error.value).toBe('')
    expect(control.selectedGroupId.value).toBe('')
  })

  it('does not reload existing config and reports initial load failure', async () => {
    const { store, control } = setup()
    await control.initialize()
    expect(store.loadConfig).not.toHaveBeenCalled()
    Object.assign(store, { config: null })
    store.loadConfig.mockRejectedValueOnce(new Error('加载失败'))
    await control.initialize()
    expect(control.error.value).toBe('加载失败')
  })
})
