/**
 * @file 证券入组流程共享类型：描述待查询证券及保存结果，不依赖榜单数据结构。
 */
import type { SecurityItem } from '~~/shared/types/stock'

/** 添加入口提供的证券信息；推荐传入完整 securityId，以区分交易所。 */
export interface SecurityGroupTarget {
  /** 原始证券代码，查询前去除首尾空白。 */
  code: string
  /** 可选展示名称；不作为保存时的可信证券元数据。 */
  name?: string
  /** 可选完整证券标识（如 SSE:603986），用于区分同代码的不同市场。 */
  securityId?: string
}

/** 公共添加组件成功返回的结果，包含目标分组及是否已存在。 */
export interface AddSecurityToGroupResult {
  /** 查询获得的完整证券信息，包含交易所、板块、精度及 Provider 标识。 */
  security: SecurityItem
  /** 用户最终选择并已校验存在的目标分组 ID。 */
  groupId: string
  /** 保存时目标分组的名称，用于调用方展示反馈。 */
  groupName: string
  /** 是否在目标分组中已经存在；为 true 时未重复写入。 */
  alreadyExists: boolean
}
