import { acceptHMRUpdate, defineStore } from 'pinia'
import { patchSecurityAlerts } from '~/utils/patch-security-alerts'
import { addStockMemberRequest, ClientApiError, createStockGroupRequest, deleteStockGroupRequest, deleteStockMemberRequest, fetchStockConfig, renameStockGroupRequest, reorderStockGroupMembersRequest, reorderStockGroupsRequest, replaceStockGroupsRequest, transferStockMemberRequest, updateStockAlertsRequest } from '~/services/api/stock-config'
import type { WatchGroup } from '~/types/market'
import type { AlertRule, SecurityItem, StockGroup, StockGroupsExportFile, UserStockConfig } from '~~/shared/types/stock'

export const useUserConfigStore = defineStore('user-config', () => {
  const config = ref<UserStockConfig | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  const errorMessage = ref('')

  const stockGroups = computed(() => [...(config.value?.groups ?? [])].sort((a, b) => a.sortOrder - b.sortOrder))
  const watchGroups = computed<WatchGroup[]>(() => {
    const groups = stockGroups.value.map(toWatchGroup)
    const uniqueSecurityCount = new Set(stockGroups.value.flatMap(group => group.members.map(member => member.securityId))).size

    return [
      {
        id: 'all',
        name: '全部证券',
        count: uniqueSecurityCount
      },
      ...groups
    ]
  })

  async function loadConfig() {
    loading.value = true
    errorMessage.value = ''

    try {
      config.value = await fetchStockConfig()
    } catch (error) {
      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      loading.value = false
    }
  }

  async function createGroup(name: string) {
    if (!config.value) {
      await loadConfig()
    }

    if (!config.value) {
      throw new Error('用户配置尚未加载')
    }

    const snapshot = cloneUserStockConfig(config.value)
    const tempGroup: StockGroup = {
      id: `temp_${Date.now()}`,
      name,
      sortOrder: config.value.groups.length,
      members: []
    }

    saving.value = true
    errorMessage.value = ''
    config.value.groups.push(tempGroup)

    try {
      const result = await createStockGroupRequest(name, snapshot.configVersion)
      config.value = result.config
      return result.group
    } catch (error) {
      config.value = snapshot

      if (isVersionConflict(error)) {
        return await retryCreateGroupAfterConflict(name)
      }

      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  async function retryCreateGroupAfterConflict(name: string) {
    await loadConfig()

    if (!config.value) {
      throw new Error('用户配置尚未加载')
    }

    const snapshot = cloneUserStockConfig(config.value)
    const tempGroup: StockGroup = {
      id: `temp_${Date.now()}`,
      name,
      sortOrder: config.value.groups.length,
      members: []
    }

    config.value.groups.push(tempGroup)

    try {
      const result = await createStockGroupRequest(name, snapshot.configVersion)
      config.value = result.config
      return result.group
    } catch (error) {
      config.value = snapshot
      errorMessage.value = getErrorMessage(error)
      throw error
    }
  }

  async function renameGroup(groupId: string, name: string) {
    await ensureConfigLoaded()

    const currentConfig = config.value!
    const snapshot = cloneUserStockConfig(currentConfig)
    const targetGroup = currentConfig.groups.find(group => group.id === groupId)

    if (!targetGroup) {
      throw new Error('分组不存在')
    }

    saving.value = true
    errorMessage.value = ''
    targetGroup.name = name

    try {
      const result = await renameStockGroupRequest(groupId, name, snapshot.configVersion)
      config.value = result.config
      return result.group
    } catch (error) {
      config.value = snapshot

      if (isVersionConflict(error)) {
        return await retryRenameGroupAfterConflict(groupId, name)
      }

      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  async function deleteGroup(groupId: string) {
    await ensureConfigLoaded()

    const currentConfig = config.value!
    const snapshot = cloneUserStockConfig(currentConfig)

    saving.value = true
    errorMessage.value = ''
    currentConfig.groups = currentConfig.groups.filter(group => group.id !== groupId)

    try {
      const result = await deleteStockGroupRequest(groupId, snapshot.configVersion)
      config.value = result.config
      return result.group
    } catch (error) {
      config.value = snapshot

      if (isVersionConflict(error)) {
        return await retryDeleteGroupAfterConflict(groupId)
      }

      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  async function reorderGroups(groupIds: string[]) {
    await ensureConfigLoaded()

    const currentConfig = config.value!
    const snapshot = cloneUserStockConfig(currentConfig)
    const groupsById = new Map(currentConfig.groups.map(group => [group.id, group]))
    if (groupIds.length !== groupsById.size || groupIds.some(groupId => !groupsById.has(groupId))) {
      throw new Error('分组顺序不合法')
    }

    saving.value = true
    errorMessage.value = ''
    currentConfig.groups = groupIds.map((groupId, sortOrder) => ({ ...groupsById.get(groupId)!, sortOrder }))

    try {
      const result = await reorderStockGroupsRequest(groupIds, snapshot.configVersion)
      config.value = result.config
      return result.groups
    } catch (error) {
      config.value = snapshot

      if (isVersionConflict(error)) {
        await loadConfig()
        if (!config.value) throw new Error('用户配置尚未加载')
        const result = await reorderStockGroupsRequest(groupIds, config.value.configVersion)
        config.value = result.config
        return result.groups
      }

      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }
  async function reorderGroupMembers(groupId: string, securityIds: string[]) {
    await ensureConfigLoaded()

    const currentConfig = config.value!
    const snapshot = cloneUserStockConfig(currentConfig)
    const targetGroup = currentConfig.groups.find(group => group.id === groupId)
    if (!targetGroup) throw new Error('分组不存在')

    const membersById = new Map(targetGroup.members.map(member => [member.securityId, member]))
    if (securityIds.length !== membersById.size || securityIds.some(securityId => !membersById.has(securityId))) {
      throw new Error('证券顺序不合法')
    }

    saving.value = true
    errorMessage.value = ''
    targetGroup.members = securityIds.map(securityId => membersById.get(securityId)!)

    try {
      const result = await reorderStockGroupMembersRequest(groupId, securityIds, snapshot.configVersion)
      config.value = result.config
      return result.group
    } catch (error) {
      config.value = snapshot

      if (isVersionConflict(error)) {
        await loadConfig()
        if (!config.value) throw new Error('用户配置尚未加载')
        const result = await reorderStockGroupMembersRequest(groupId, securityIds, config.value.configVersion)
        config.value = result.config
        return result.group
      }

      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }
  async function addMember(groupId: string, security: SecurityItem) {
    await ensureConfigLoaded()
    const snapshot = cloneUserStockConfig(config.value!)
    const targetGroup = config.value!.groups.find(group => group.id === groupId)
    if (!targetGroup) throw new Error('分组不存在')

    saving.value = true
    errorMessage.value = ''
    try {
      const result = await addStockMemberRequest(groupId, security, snapshot.configVersion)
      config.value = result.config
      return result.member
    } catch (error) {
      config.value = snapshot
      if (isVersionConflict(error)) {
        return await retryAddMemberAfterConflict(groupId, security)
      }
      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  async function deleteMember(groupId: string, securityId: string) {
    await ensureConfigLoaded()
    const snapshot = cloneUserStockConfig(config.value!)
    const targetGroup = config.value!.groups.find(group => group.id === groupId)
    if (!targetGroup) throw new Error('分组不存在')

    saving.value = true
    errorMessage.value = ''
    targetGroup.members = targetGroup.members.filter(member => member.securityId !== securityId)
    try {
      const result = await deleteStockMemberRequest(groupId, securityId, snapshot.configVersion)
      config.value = result.config
      return result.member
    } catch (error) {
      config.value = snapshot
      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  async function transferMember(groupId: string, securityId: string, targetGroupId: string, mode: 'MOVE' | 'COPY') {
    await ensureConfigLoaded()
    const snapshot = cloneUserStockConfig(config.value!)
    saving.value = true
    errorMessage.value = ''
    try {
      const result = await transferStockMemberRequest(groupId, securityId, targetGroupId, mode, snapshot.configVersion)
      config.value = result.config
      return result.member
    } catch (error) {
      config.value = snapshot
      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  /**
   * 保存单证券提醒，成功后局部更新；失败不应用提交内容，版本冲突时加载配置后重试。
   * @param securityId 待保存证券 ID。
   * @param rules 已确认的提醒规则。
   * @param costPrice 省略保留、null 清空、数字更新。
   * @returns 保存后的本地提醒配置；无规则且无成本时返回 null。
   */
  async function saveSecurityAlerts(securityId: string, rules: AlertRule[], costPrice?: number | null) {
    await ensureConfigLoaded()
    const snapshot = cloneUserStockConfig(config.value!)

    saving.value = true
    errorMessage.value = ''

    try {
      const result = await updateStockAlertsRequest(securityId, rules, costPrice, snapshot.configVersion)
      config.value = patchSecurityAlerts(config.value!, securityId, rules, costPrice, result.configVersion)
      return config.value.alerts[securityId] ?? null
    } catch (error) {
      config.value = snapshot

      if (isVersionConflict(error)) {
        return await retrySaveSecurityAlertsAfterConflict(securityId, rules, costPrice)
      }

      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  async function replaceGroups(payload: StockGroupsExportFile) {
    await ensureConfigLoaded()
    saving.value = true
    errorMessage.value = ''

    try {
      const result = await replaceStockGroupsRequest(payload, config.value!.configVersion)
      config.value = result.config
      return result.groups
    } catch (error) {
      if (isVersionConflict(error)) {
        await loadConfig()
        const result = await replaceStockGroupsRequest(payload, config.value!.configVersion)
        config.value = result.config
        return result.groups
      }
      errorMessage.value = getErrorMessage(error)
      throw error
    } finally {
      saving.value = false
    }
  }

  async function retryRenameGroupAfterConflict(groupId: string, name: string) {
    await loadConfig()

    if (!config.value) {
      throw new Error('用户配置尚未加载')
    }

    const snapshot = cloneUserStockConfig(config.value)
    const targetGroup = config.value.groups.find(group => group.id === groupId)

    if (!targetGroup) {
      throw new Error('分组不存在')
    }

    targetGroup.name = name

    try {
      const result = await renameStockGroupRequest(groupId, name, snapshot.configVersion)
      config.value = result.config
      return result.group
    } catch (error) {
      config.value = snapshot
      errorMessage.value = getErrorMessage(error)
      throw error
    }
  }

  async function retryDeleteGroupAfterConflict(groupId: string) {
    await loadConfig()

    if (!config.value) {
      throw new Error('用户配置尚未加载')
    }

    const currentConfig = config.value
    const snapshot = cloneUserStockConfig(currentConfig)
    currentConfig.groups = currentConfig.groups.filter(group => group.id !== groupId)

    try {
      const result = await deleteStockGroupRequest(groupId, snapshot.configVersion)
      config.value = result.config
      return result.group
    } catch (error) {
      config.value = snapshot
      errorMessage.value = getErrorMessage(error)
      throw error
    }
  }

  async function retryAddMemberAfterConflict(groupId: string, security: SecurityItem) {
    await loadConfig()
    if (!config.value) throw new Error('用户配置尚未加载')

    try {
      const result = await addStockMemberRequest(groupId, security, config.value.configVersion)
      config.value = result.config
      return result.member
    } catch (error) {
      errorMessage.value = getErrorMessage(error)
      throw error
    }
  }

  /**
   * 冲突后重新加载配置再保存，保留其他修改及省略成本价的语义。
   * @param securityId 待保存证券 ID。
   * @param rules 本次确认的提醒规则。
   * @param costPrice 原始保存意图，重试清空时仍为 null。
   * @returns 重试成功后的本地提醒；失败记录原因并抛出。
   */
  async function retrySaveSecurityAlertsAfterConflict(securityId: string, rules: AlertRule[], costPrice: number | null | undefined) {
    await loadConfig()
    if (!config.value) throw new Error('鐢ㄦ埛閰嶇疆灏氭湭鍔犺浇')

    try {
      const result = await updateStockAlertsRequest(securityId, rules, costPrice, config.value.configVersion)
      config.value = patchSecurityAlerts(config.value, securityId, rules, costPrice, result.configVersion)
      return config.value.alerts[securityId] ?? null
    } catch (error) {
      errorMessage.value = getErrorMessage(error)
      throw error
    }
  }

  async function ensureConfigLoaded() {
    if (!config.value) {
      await loadConfig()
    }

    if (!config.value) {
      throw new Error('用户配置尚未加载')
    }
  }

  function reset() {
    config.value = null
    loading.value = false
    saving.value = false
    errorMessage.value = ''
  }

  return {
    config,
    loading,
    saving,
    errorMessage,
    stockGroups,
    watchGroups,
    loadConfig,
    createGroup,
    renameGroup,
    deleteGroup,
    reorderGroups,
    reorderGroupMembers,
    addMember,
    deleteMember,
    transferMember,
    saveSecurityAlerts,
    replaceGroups,
    reset
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useUserConfigStore, import.meta.hot))
}

function toWatchGroup(group: StockGroup): WatchGroup {
  return {
    id: group.id,
    name: group.name,
    count: group.members.length,
    isDefault: group.isDefault
  }
}

function getErrorMessage(error: unknown) {
  if (error instanceof ClientApiError) {
    return error.apiError.message
  }

  if (error instanceof Error) {
    return error.message
  }

  return '操作失败，请稍后重试'
}

function isVersionConflict(error: unknown) {
  return error instanceof ClientApiError && error.apiError.code === 'CONFIG_VERSION_CONFLICT'
}

function cloneUserStockConfig(config: UserStockConfig): UserStockConfig {
  return JSON.parse(JSON.stringify(config)) as UserStockConfig
}
