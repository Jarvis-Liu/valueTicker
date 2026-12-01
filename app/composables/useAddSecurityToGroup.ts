/**
 * @file 通用证券入组业务：初始化分组、维护选择、精确查询证券并通过用户配置 Store 保存。
 * 不负责弹框显隐，不发起行情轮询；传入分组仅作为可修改的默认值。
 */
import { searchSecuritiesRequest } from '../services/api/stock-config'
import type { AddSecurityToGroupResult, SecurityGroupTarget } from '../types/security-group'

/**
 * 管理通用的证券入组流程，复用 Store 的用户隔离、校验及配置版本冲突处理。
 * @param getTarget 读取当前证券；仅用于查询，不信任调用方提供的名称等元数据。
 * @param getGroupId 读取调用方提供的默认分组；用户可更改，未指定时须手动选择。
 * @returns 分组选项、选择状态、加载/错误状态及初始化、重置和确认添加方法。
 */
export function useAddSecurityToGroup(getTarget: () => SecurityGroupTarget, getGroupId: () => string | undefined = () => undefined) {
  /** 当前登录用户的配置 Store，复用保存校验与版本冲突处理。 */
  const store = useUserConfigStore()
  /** 可写入的真实分组列表，不包含界面的“全部证券”虚拟分组。 */
  const groups = computed(() => store.stockGroups)
  /** 当前下拉框选择；初始沿用传入分组，未传入则保持空值。 */
  const selectedGroupId = ref(getGroupId() || '')
  /** 本次查询及保存任务是否执行中，用于防止重复提交。 */
  const loading = ref(false)
  /** 当前组件展示的初始化、校验或保存失败原因。 */
  const error = ref('')
  /** 缺少有效证券/分组或配置正在读写时禁止确认。 */
  const confirmDisabled = computed(() => loading.value || store.loading || store.saving
    || !getTarget().code.trim() || !groups.value.some(group => group.id === selectedGroupId.value))

  /**
   * 在独立入口挂载时补载用户配置；已有配置或正在加载时不重复请求。
   * @returns 加载结束后完成；失败写入本地错误，避免未处理的 Promise。
   */
  async function initialize() {
    if (store.config || store.loading) return
    try {
      await store.loadConfig()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载分组失败，请重新打开后重试'
    }
  }

  /**
   * 清除上一个证券的错误，恢复调用方指定的分组；未指定则清空选择。
   * @returns 无返回值；保存期间不重置正在执行的操作。
   */
  function reset() {
    if (loading.value) return
    selectedGroupId.value = getGroupId() || ''
    error.value = ''
  }

  /**
   * 精确查询股票或 ETF 并加入明确选中的分组，同组重复不写入，跨组允许添加。
   * @returns 成功的证券及分组信息；失败或重复提交返回 null，错误保留在组件中。
   */
  async function submit(): Promise<AddSecurityToGroupResult | null> {
    if (loading.value) return null
    error.value = ''
    // 固定本次提交的证券与分组，避免异步查询期间的界面变化影响写入目标。
    const target = { ...getTarget(), code: getTarget().code.trim() }
    const groupId = selectedGroupId.value
    if (!groups.value.some(group => group.id === groupId)) {
      error.value = '请先选择有效的目标分组'
      return null
    }
    if (store.loading || store.saving) {
      error.value = '正在加载或保存其他设置，请稍后再试'
      return null
    }
    if (!target.code) {
      error.value = '证券代码不能为空'
      return null
    }
    loading.value = true
    try {
      const result = await searchSecuritiesRequest(target.code)
      const candidates = result.items.filter(item => item.code === target.code
        && (!target.securityId || item.securityId === target.securityId)
        && (item.securityType === 'STOCK' || item.securityType === 'ETF'))
      // 相同证券的重复搜索结果合并；跨交易所的歧义代码拒绝自动选择。
      const unique = [...new Map(candidates.map(item => [item.securityId, item])).values()]
      if (!unique.length) throw new Error('未找到匹配的股票或 ETF 信息，请检查证券代码')
      if (unique.length !== 1) throw new Error('证券代码对应多个市场，请提供完整证券标识后重试')
      const security = unique[0]!
      // 查询期间分组可能被其他操作删除或更新，保存前重新检查，不回退到其他分组。
      const group = groups.value.find(item => item.id === groupId)
      if (!group) throw new Error('目标分组已不存在，请重新选择')
      if (store.saving) throw new Error('正在保存其他设置，请稍后再试')
      const alreadyExists = group.members.some(member => member.securityId === security.securityId)
      if (!alreadyExists) await store.addMember(groupId, security)
      return { security, groupId, groupName: group.name, alreadyExists }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : store.errorMessage || '添加自选失败，请重试'
      return null
    } finally {
      loading.value = false
    }
  }

  return { groups, selectedGroupId, loading, error, confirmDisabled, initialize, reset, submit }
}
