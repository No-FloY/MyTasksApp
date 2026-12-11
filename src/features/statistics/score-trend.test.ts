import { describe, expect, it } from 'vitest'
import { addDays } from 'date-fns'
import { getLocalDate } from '@/lib/local-date'
import { getScoreTrend } from './score-trend'

function timeline(count: number, start = new Date(2026, 11, 25)) {
  return Array.from({ length: count }, (_, index) => ({ date: getLocalDate(addDays(start, index)), score: null as number | null, sufficient: false }))
}

describe('score trend presentation', () => {
  it('keeps individual days, real zero and missing values for short periods', () => {
    const days = timeline(7)
    days[0]!.score = 0
    days[1]!.score = 100
    const trend = getScoreTrend(days)
    expect(trend.unit).toBe('days')
    expect(trend.points.map((point) => point.value)).toEqual([0, 100, null, null, null, null, null])
  })

  it('uses calendar weeks and clips boundary buckets to the selected dates across a year', () => {
    const days = timeline(42)
    days[0]!.score = 0
    days[0]!.sufficient = true
    days[1]!.score = 100
    days[1]!.sufficient = true
    days[2]!.score = 100 // Low coverage is visible in the daily table, not a long-period mean.
    const trend = getScoreTrend(days)
    expect(trend.unit).toBe('weeks')
    expect(trend.points[0]).toEqual({ date: '2026-12-25', endDate: '2026-12-27', value: 50, scoredDays: 2, totalDays: 3 })
    expect(trend.points[1]).toEqual({ date: '2026-12-28', endDate: '2027-01-03', value: null, scoredDays: 0, totalDays: 7 })
    expect(trend.points.at(-1)?.endDate).toBe(days.at(-1)?.date)
    expect(trend.points.reduce((sum, point) => sum + point.totalDays, 0)).toBe(42)
    expect(days[2]!.score).toBe(100)
  })

  it('aggregates long periods by calendar months and preserves empty months', () => {
    const days = timeline(190, new Date(2026, 0, 20))
    days[0]!.score = 20
    days[0]!.sufficient = true
    days[1]!.score = 80
    days[1]!.sufficient = true
    const trend = getScoreTrend(days)
    expect(trend.unit).toBe('months')
    expect(trend.points[0]).toEqual({ date: '2026-01-20', endDate: '2026-01-31', value: 50, scoredDays: 2, totalDays: 12 })
    expect(trend.points[1]).toEqual({ date: '2026-02-01', endDate: '2026-02-28', value: null, scoredDays: 0, totalDays: 28 })
    expect(trend.points.reduce((sum, point) => sum + point.totalDays, 0)).toBe(190)
  })
})
