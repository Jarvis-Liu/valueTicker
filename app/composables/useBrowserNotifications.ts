import type { MonitorAlertEvent, QuoteAlertEvent } from '~/services/quotes/types'

/** 管理浏览器通知权限。@returns 授权状态及两类提醒共用的发送方法。 */
export function useBrowserNotifications() {
  const supported = import.meta.client && 'Notification' in window
  const permission = ref<NotificationPermission>(supported ? Notification.permission : 'denied')

  async function requestPermission() {
    if (!supported) return permission.value
    if (Notification.permission === 'default') {
      permission.value = await Notification.requestPermission()
      return permission.value
    }

    permission.value = Notification.permission
    return permission.value
  }

  /**
   * 仅在已有权限时发送通知。
   * @param event 自定义提醒或智能异动。
   * @returns 是否已调用系统通知。
   */
  function notifyAlert(event: MonitorAlertEvent) {
    if (!supported) return false
    permission.value = Notification.permission
    if (permission.value !== 'granted') return false

    const notification = new Notification('title' in event ? event.title : buildTitle(event), {
      body: 'detail' in event ? event.detail : buildBody(event),
      tag: event.id,
      silent: false
    })

    notification.onclick = () => {
      window.focus()
      notification.close()
    }

    return true
  }

  return {
    permission,
    supported,
    requestPermission,
    notifyAlert
  }
}

function buildTitle(event: QuoteAlertEvent) {
  return `${event.securityName}（${event.code}）${getRuleName(event.rule.type)} ${formatRuleValue(event)}${getRuleUnit(event.rule.type)}`
}

function buildBody(event: QuoteAlertEvent) {
  const note = event.rule.note ? `｜${event.rule.note}` : ''
  return `当前价格 ${formatPrice(event.price, event.pricePrecision)}，涨跌幅 ${formatSigned(event.changePercent)}%${note}`
}

function getRuleName(type: QuoteAlertEvent['rule']['type']) {
  if (type === 'PRICE_UPPER') return '价格涨至'
  if (type === 'PRICE_LOWER') return '价格跌至'
  if (type === 'CHANGE_UPPER') return '涨幅超过'
  return '跌幅超过'
}

function getRuleUnit(type: QuoteAlertEvent['rule']['type']) {
  return type.startsWith('PRICE') ? '元' : '%'
}

/** 价格类提醒按证券配置精度展示；ETF 的三位小数不会被截断。 */
function formatPrice(value: number, precision: QuoteAlertEvent['pricePrecision']) {
  return Number.isFinite(value) ? value.toFixed(precision) : '--'
}

function formatRuleValue(event: QuoteAlertEvent) {
  return event.rule.type.startsWith('PRICE') ? formatPrice(event.rule.value, event.pricePrecision) : event.rule.value
}
function formatSigned(value: number) {
  if (!Number.isFinite(value)) return '--'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`
}
