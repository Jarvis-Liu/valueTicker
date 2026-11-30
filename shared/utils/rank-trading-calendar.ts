/**
 * 仅用于排行榜归档和连续统计，避免改变已有行情调度策略。
 * 2026 来源：https://www.sse.com.cn/disclosure/announcement/general/c/c_20251222_10802507.shtml
 * 新年度须同步更新本文件及数据库日历；未校准年份禁止归档，不能按工作日推算。
 */
const CLOSED_RANGES: Record<number, Array<[string, string]>> = {
  2026: [['01-01', '01-03'], ['02-15', '02-23'], ['04-04', '04-06'], ['05-01', '05-05'], ['06-19', '06-21'], ['09-25', '09-27'], ['10-01', '10-07']]
}

export function isRankTradingDay(date: string): boolean | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const parsed = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null
  const ranges = CLOSED_RANGES[Number(date.slice(0, 4))]
  if (!ranges) return null
  if ([0, 6].includes(parsed.getUTCDay())) return false
  return !ranges.some(([start, end]) => date.slice(5) >= start && date.slice(5) <= end)
}

export function previousRankTradingDay(date: string): string | null {
  const cursor = new Date(`${date}T00:00:00Z`)
  for (let i = 0; i < 40; i++) {
    cursor.setUTCDate(cursor.getUTCDate() - 1)
    const candidate = cursor.toISOString().slice(0, 10)
    const open = isRankTradingDay(candidate)
    if (open === null) return null
    if (open) return candidate
  }
  return null
}
