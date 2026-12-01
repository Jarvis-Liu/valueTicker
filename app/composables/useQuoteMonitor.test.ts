import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Ref } from 'vue'
import { useQuoteMonitor } from './useQuoteMonitor'
import type { QuoteAlertEvent, QuoteWorkerResponse } from '../services/quotes/types'

afterEach(() => vi.unstubAllGlobals())

/**
 * 构建独立 Worker 与 Store 替身，验证加载消息及生命周期清理，不访问网络。
 * @returns 监测控制器、可触发消息/异常的 Worker 替身及状态方法。
 */
function setupTrendMonitor() {
  const store = { setTrendLoading: vi.fn(), clearTrendLoading: vi.fn(), setStatus: vi.fn() }
  const worker = {
    postMessage: vi.fn(), terminate: vi.fn(),
    onmessage: null as ((event: { data: QuoteWorkerResponse }) => void) | null,
    onerror: null as ((event: { message: string }) => void) | null,
    onmessageerror: null as (() => void) | null
  }
  vi.stubGlobal('shallowRef', <T>(value: T) => ({ value }))
  vi.stubGlobal('useMarketStore', () => store)
  vi.stubGlobal('useBrowserNotifications', () => ({}))
  /**
   * 替代 Worker 构造器，返回可手动触发消息及异常的对象。
   * @returns 当前用例独立的 Worker 替身，不启动真实线程。
   */
  function createWorkerMock() {
    return worker
  }
  vi.stubGlobal('Worker', createWorkerMock)
  const monitor = useQuoteMonitor()
  monitor.start([], 'MIXED')
  return { store, worker, monitor }
}

describe('intraday loading lifecycle', () => {
  it('forwards the actual batch loading state and clears it when stopped', () => {
    const { store, worker, monitor } = setupTrendMonitor()
    worker.onmessage!({ data: { type: 'TREND_LOADING', securityIds: ['SSE:600000'], loading: true } })
    worker.onmessage!({ data: { type: 'TREND_LOADING', securityIds: ['SSE:600000'], loading: false } })
    expect(store.setTrendLoading.mock.calls).toEqual([
      [['SSE:600000'], true], [['SSE:600000'], false]
    ])
    monitor.stop()
    expect(store.clearTrendLoading).toHaveBeenCalledTimes(1)
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('clears loading after a worker error or message decoding error', () => {
    const { store, worker } = setupTrendMonitor()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      worker.onerror!({ message: 'worker failed' })
      worker.onmessageerror!()
      expect(store.clearTrendLoading).toHaveBeenCalledTimes(2)
    } finally {
      log.mockRestore()
    }
  })
})

describe('system notifications while editing alert rules', () => {
  it('keeps recording alerts while blocked and resumes only new notifications after closing', () => {
    const addAlertEvent = vi.fn()
    const notifyAlert = vi.fn()
    let receive: ((event: { data: QuoteWorkerResponse }) => void) | undefined
    const makeRef = <T>(value: T) => ({ value })
    vi.stubGlobal('ref', makeRef)
    vi.stubGlobal('shallowRef', makeRef)
    vi.stubGlobal('useMarketStore', () => ({ addAlertEvent }))
    vi.stubGlobal('useBrowserNotifications', () => ({ notifyAlert }))
    vi.stubGlobal('Worker', class {
      set onmessage(handler: typeof receive) { receive = handler }
      postMessage() {}
    })

    const blocked = makeRef(false) as Ref<boolean>
    const monitor = useQuoteMonitor(blocked)
    monitor.start([], 'MIXED')
    const alert: QuoteAlertEvent = {
      id: 'alert-1', securityId: 'SSE:600865', securityName: '百大集团', code: '600865',
      pricePrecision: 2, rule: { type: 'CHANGE_LOWER', enabled: true, value: 1, note: '' },
      price: 9.8, changePercent: -2, triggeredAt: '2026-11-06T02:00:00.000Z', provider: 'TENCENT'
    }
    const emitAlert = () => receive!({ data: { type: 'ALERT_TRIGGERED', event: alert } })

    emitAlert()
    expect(notifyAlert).toHaveBeenCalledTimes(1)

    blocked.value = true
    emitAlert()
    emitAlert()
    expect(addAlertEvent).toHaveBeenCalledTimes(3)
    expect(notifyAlert).toHaveBeenCalledTimes(1)

    blocked.value = false
    expect(notifyAlert).toHaveBeenCalledTimes(1)
    emitAlert()
    expect(addAlertEvent).toHaveBeenCalledTimes(4)
    expect(notifyAlert).toHaveBeenCalledTimes(2)
  })
})
