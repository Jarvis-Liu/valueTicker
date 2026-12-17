import type { ApiError, ApiResponse } from '~~/shared/types/api'
import type { AlertRule, SecurityItem, StockGroup, StockGroupsExportFile, UserStockConfig } from '~~/shared/types/stock'

export class ClientApiError extends Error {
  /** 创建包含服务端错误码的客户端 API 异常。 */
  constructor(public readonly apiError: ApiError) {
    super(apiError.message)
  }
}

export interface CreateStockGroupResult {
  config: UserStockConfig
  group: StockGroup
}

export interface AddStockMemberResult {
  config: UserStockConfig
  group: StockGroup
  member: SecurityItem & { addedAt: string }
}

export interface ReorderStockGroupMembersResult {
  config: UserStockConfig
  group: StockGroup
}

export interface UpdateStockAlertsResult {
  /** 提醒保存成功后的配置版本，后续写入使用此值做并发校验。 */
  configVersion: number
}

export interface SecuritySearchResult {
  items: SecurityItem[]
}

export interface ReplaceStockGroupsResult {
  config: UserStockConfig
  groups: StockGroup[]
}

export interface ReorderStockGroupsResult {
  config: UserStockConfig
  groups: StockGroup[]
}

/** 获取当前用户的完整股票配置。 */
export async function fetchStockConfig() {
  return requestApi<UserStockConfig>('/api/stock-config')
}

/** 使用导入文件的分组内容覆盖当前全部自选分组。 */
export async function replaceStockGroupsRequest(payload: StockGroupsExportFile, configVersion: number) {
  return requestApi<ReplaceStockGroupsResult>('/api/stock-groups/import', {
    method: 'PUT',
    headers: { 'X-Config-Version': String(configVersion) },
    body: payload
  })
}

/** 保存分组显示顺序。 */
export async function reorderStockGroupsRequest(groupIds: string[], configVersion: number) {
  return requestApi<ReorderStockGroupsResult>('/api/stock-groups/reorder', {
    method: 'PUT',
    headers: { 'X-Config-Version': String(configVersion) },
    body: { groupIds }
  })
}

/** 请求创建股票分组。 */
export async function createStockGroupRequest(name: string, configVersion: number) {
  return requestApi<CreateStockGroupResult>('/api/stock-groups', {
    method: 'POST',
    headers: {
      'X-Config-Version': String(configVersion)
    },
    body: {
      name
    }
  })
}

/** 请求重命名股票分组。 */
export async function renameStockGroupRequest(groupId: string, name: string, configVersion: number) {
  return requestApi<CreateStockGroupResult>(`/api/stock-groups/${encodeURIComponent(groupId)}`, {
    method: 'PATCH',
    headers: {
      'X-Config-Version': String(configVersion)
    },
    body: {
      name
    }
  })
}

/** 请求删除股票分组。 */
export async function deleteStockGroupRequest(groupId: string, configVersion: number) {
  return requestApi<CreateStockGroupResult>(`/api/stock-groups/${encodeURIComponent(groupId)}`, {
    method: 'DELETE',
    headers: {
      'X-Config-Version': String(configVersion)
    }
  })
}

/** 请求搜索证券，服务端会根据 Provider 策略返回统一证券结构。 */
export async function searchSecuritiesRequest(keyword: string) {
  return requestApi<SecuritySearchResult>(`/api/securities/search?q=${encodeURIComponent(keyword)}`)
}

/** 保存具体分组内的证券显示顺序。 */
export async function reorderStockGroupMembersRequest(groupId: string, securityIds: string[], configVersion: number) {
  return requestApi<ReorderStockGroupMembersResult>(`/api/stock-groups/${encodeURIComponent(groupId)}/members/reorder`, {
    method: 'PUT',
    headers: { 'X-Config-Version': String(configVersion) },
    body: { securityIds }
  })
}
/** 请求将证券添加到指定分组。 */
export async function addStockMemberRequest(groupId: string, security: SecurityItem, configVersion: number) {
  return requestApi<AddStockMemberResult>(`/api/stock-groups/${encodeURIComponent(groupId)}/members`, {
    method: 'POST',
    headers: { 'X-Config-Version': String(configVersion) },
    body: security
  })
}

/** 请求从指定分组移除证券。 */
export async function deleteStockMemberRequest(groupId: string, securityId: string, configVersion: number) {
  return requestApi<AddStockMemberResult>(`/api/stock-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(securityId)}`, {
    method: 'DELETE',
    headers: { 'X-Config-Version': String(configVersion) }
  })
}

/** 请求移动或复制分组内证券。 */
export async function transferStockMemberRequest(groupId: string, securityId: string, targetGroupId: string, mode: 'MOVE' | 'COPY', configVersion: number) {
  return requestApi<AddStockMemberResult>(`/api/stock-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(securityId)}`, {
    method: 'POST',
    headers: { 'X-Config-Version': String(configVersion) },
    body: { targetGroupId, mode }
  })
}

/**
 * 保存提醒与成本价，读取成功确认及新版本，不要求响应包含 data/config。
 * @param securityId 待保存证券 ID。
 * @param rules 完整提醒规则。
 * @param costPrice 省略保留、null 清空、数字更新。
 * @param configVersion 当前配置版本。
 * @returns 保存后用于后续写入的新配置版本；失败抛出 ClientApiError。
 */
export async function updateStockAlertsRequest(securityId: string, rules: AlertRule[], costPrice: number | null | undefined, configVersion: number): Promise<UpdateStockAlertsResult> {
  const response = await requestApiResponse<never>(`/api/stock-alerts/${encodeURIComponent(securityId)}`, {
    method: 'PUT',
    headers: { 'X-Config-Version': String(configVersion) },
    body: { rules, costPrice }
  })
  if (!Number.isInteger(response.configVersion) || response.configVersion! <= 0) {
    throw new ClientApiError({ code: 'STORAGE_WRITE_FAILED', message: '保存响应缺少有效配置版本，请刷新后确认配置' })
  }
  return { configVersion: response.configVersion! }
}

/**
 * 请求统一响应信封，支持成功时没有 data 的确认型接口。
 * @param url 项目 API 路径。
 * @param options 请求参数。
 * @returns 成功信封；网络及业务失败统一抛出 ClientApiError。
 */
async function requestApiResponse<T>(url: string, options?: Parameters<typeof $fetch<ApiResponse<T>>>[1]) {
  let response: ApiResponse<T>

  try {
    response = await $fetch<ApiResponse<T>>(url, {
      ...options,
      ignoreResponseError: true
    })
  } catch (error) {
    const maybeResponse = error as { data?: ApiResponse<T>, response?: { _data?: ApiResponse<T> } }
    response = maybeResponse.data ?? maybeResponse.response?._data ?? {
      success: false,
      error: {
        code: 'STORAGE_WRITE_FAILED',
        message: error instanceof Error ? error.message : '请求失败'
      }
    }
  }

  if (!response.success) {
    throw new ClientApiError(response.error ?? {
      code: 'STORAGE_WRITE_FAILED',
      message: '请求失败'
    })
  }

  return response
}

/**
 * 保持其他接口的完整数据契约，不放宽其 data 校验。
 * @param url 项目 API 路径。
 * @param options 请求参数。
 * @returns 成功信封中的业务数据；缺失 data 时抛出错误。
 */
async function requestApi<T>(url: string, options?: Parameters<typeof $fetch<ApiResponse<T>>>[1]) {
  const response = await requestApiResponse<T>(url, options)
  if (!response.data) throw new ClientApiError({ code: 'STORAGE_WRITE_FAILED', message: '请求失败' })
  return response.data
}
