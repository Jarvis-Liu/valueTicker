/**
 * @file 协调排行榜自选标识和二次入组弹框状态；具体证券查询与写入由公共入组组件负责。
 */
import type { LeaderboardEntry } from '~~/shared/types/fund-flow-leaderboard'
import type { AddSecurityToGroupResult } from '../types/security-group'

/**
 * 管理榜单的跨组自选标识和添加入口状态；查询、选择分组及保存由公共组件负责。
 * @returns 自选标识、待添加证券、忙碌状态、成功反馈及入口协调方法。
 */
export function useLeaderboardWatchlist() {
  /** 当前用户配置，作为全部分组的自选判定来源。 */
  const store = useUserConfigStore()
  /** 跨全部真实分组去重后的证券 ID，用于排行序号上的自选对勾。 */
  const watchlistIds = computed(() => new Set(store.stockGroups.flatMap(group => group.members.map(member => member.securityId))))
  /** 正在二次弹框中处理的榜单记录；null 表示弹框关闭。 */
  const pendingEntry = ref<LeaderboardEntry | null>(null)
  /** 当前正在提交的证券 ID，用于行内加载状态和禁用其他入口。 */
  const addingSecurityId = ref<string | null>(null)
  /** 添加成功或证券已在自选中的可见反馈。 */
  const feedback = ref('')
  /** 没有分组、配置保存中或入组任务执行中时禁用添加入口。 */
  const addDisabled = computed(() => Boolean(addingSecurityId.value) || store.saving || !store.stockGroups.length)

  /**
   * 打开通用入组弹框，不触发任何查询或写入请求。
   * @param entry 用户准备添加的榜单证券。
   * @returns 无返回值；忙碌或证券已在自选时不打开新任务。
   */
  function requestAdd(entry: LeaderboardEntry) {
    if (addingSecurityId.value) return
    feedback.value = ''
    if (watchlistIds.value.has(entry.securityId)) {
      feedback.value = `${entry.name} 已加入自选`
      return
    }
    pendingEntry.value = entry
  }

  /**
   * 关闭尚未提交的添加弹框并清空反馈。
   * @returns 无返回值；正在提交时不取消，避免提交结果丢失。
   */
  function cancelAdd() {
    if (addingSecurityId.value) return
    pendingEntry.value = null
    feedback.value = ''
  }

  /**
   * 接收公共组件的提交状态并关联当前榜单证券。
   * @param busy 是否正在查询或保存。
   * @returns 无返回值；同步禁用其他行的添加入口。
   */
  function setBusy(busy: boolean) {
    addingSecurityId.value = busy ? pendingEntry.value?.securityId ?? null : null
  }

  /**
   * 显示公共组件返回的成功结果并收起添加区域。
   * @param result 已添加或已存在的证券及目标分组。
   * @returns 无返回值；不执行额外配置或行情请求。
   */
  function handleAdded(result: AddSecurityToGroupResult) {
    feedback.value = `${result.security.name} ${result.alreadyExists ? '已在' : '已加入'}「${result.groupName}」`
    pendingEntry.value = null
    addingSecurityId.value = null
  }

  return { watchlistIds, pendingEntry, addingSecurityId, feedback, addDisabled, requestAdd, cancelAdd, setBusy, handleAdded }
}
