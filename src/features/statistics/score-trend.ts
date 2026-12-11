import { parseISO, startOfWeek } from 'date-fns'
import { getLocalDate } from '@/lib/local-date'
import type { DayScoreData } from '@/services/statistics/day-score'

export interface ScoreTrendPoint {
  date: string
  endDate: string
  value: number | null
  scoredDays: number
  totalDays: number
}

/** Aggregate only chart presentation; individual dated scores remain unchanged. */
export function getScoreTrend(days: Pick<DayScoreData, 'date' | 'score' | 'sufficient'>[]) {
  const unit = days.length > 180 ? 'months' : days.length > 35 ? 'weeks' : 'days'
  if (unit === 'days') return { unit, points: days.map((day): ScoreTrendPoint => ({
    date: day.date, endDate: day.date, value: day.score, scoredDays: day.score === null ? 0 : 1, totalDays: 1,
  })) }
  const buckets = new Map<string, { point: ScoreTrendPoint; totalScore: number }>()
  for (const day of days) {
    const key = unit === 'months' ? day.date.slice(0, 7) : getLocalDate(startOfWeek(parseISO(day.date), { weekStartsOn: 1 }))
    const bucket = buckets.get(key) ?? { point: { date: day.date, endDate: day.date, value: null, scoredDays: 0, totalDays: 0 }, totalScore: 0 }
    bucket.point.endDate = day.date
    bucket.point.totalDays += 1
    if (day.sufficient && day.score !== null) {
      bucket.totalScore += day.score
      bucket.point.scoredDays += 1
    }
    buckets.set(key, bucket)
  }
  return { unit, points: [...buckets.values()].map(({ point, totalScore }) => ({ ...point,
    value: point.scoredDays === 0 ? null : totalScore / point.scoredDays,
  })) }
}
