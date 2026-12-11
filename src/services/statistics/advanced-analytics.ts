import { addDays, parseISO, startOfMonth, subMonths, differenceInCalendarDays } from 'date-fns'
import { getLocalDate } from '../../lib/local-date'
import type { Habit } from '../../models/habit'
import type { HabitEntry } from '../../models/habit-entry'
import type { ScoringConfiguration } from '../../models/scoring'
import { calculateAdvancedStreaks } from './advanced-streaks'
import { calculateDayScores, calculateWeeklyScore, type DayScoreData, type WeeklyScoreData } from './day-score'
import { getStatisticsPeriod, type StatisticsPeriod } from './period-utils'

/** Compare equal calendar-day counts; a partial month uses the same prefix of the previous month. */
export function getComparisonPeriods(period: StatisticsPeriod) {
  let count = period.dates.length
  let previousStart = getLocalDate(addDays(parseISO(period.startDate), -count))
  if (period.preset === 'week') previousStart = getLocalDate(addDays(parseISO(period.startDate), -7))
  if (period.preset === 'month' || period.preset === 'previous-month') {
    previousStart = getLocalDate(startOfMonth(subMonths(parseISO(period.startDate), 1)))
    count = Math.min(count, differenceInCalendarDays(parseISO(period.startDate), parseISO(previousStart)))
  }
  const currentEnd = getLocalDate(addDays(parseISO(period.startDate), count - 1))
  const previousEnd = getLocalDate(addDays(parseISO(previousStart), count - 1))
  return {
    current: getStatisticsPeriod('custom', period.today, { startDate: period.startDate, endDate: currentEnd }),
    previous: getStatisticsPeriod('custom', period.today, { startDate: previousStart, endDate: previousEnd }),
    count,
  }
}

export function calculateAdvancedAnalytics(habits: Habit[], entries: HabitEntry[], period: StatisticsPeriod,
  configurations: ScoringConfiguration[] = [], prepared?: { days: DayScoreData[]; weeklyScore: WeeklyScoreData }) {
  const streaks = calculateAdvancedStreaks(habits, entries, period)
  const comparisonPeriods = getComparisonPeriods(period)
  const days = prepared?.days ?? calculateDayScores(habits, entries, period, undefined, configurations)
  const comparisonScore = (selected: StatisticsPeriod, selectedDays: DayScoreData[], week?: WeeklyScoreData) => {
    const values = selectedDays.filter((day) => day.sufficient)
    if (values.length < Math.ceil(selected.dates.length / 2)) return null
    if (period.preset === 'week') {
      return (week ?? calculateWeeklyScore(habits, entries, selected.endDate, undefined, period.today, selectedDays, configurations)).score
    }
    return values.reduce((sum, day) => sum + day.score!, 0) / values.length
  }
  const previousDays = calculateDayScores(habits, entries, comparisonPeriods.previous, undefined, configurations)
  // The comparable month can end earlier than the month visible in the dashboard.
  const currentDays = days.filter((day) => day.date <= comparisonPeriods.current.endDate)
  const currentScore = comparisonScore(comparisonPeriods.current, currentDays, prepared?.weeklyScore)
  const previousScore = comparisonScore(comparisonPeriods.previous, previousDays)
  const stable = streaks.habits.filter((item) => item.positive + item.negative >= Math.min(item.unit === 'weeks' ? 2 : 3, period.dates.length))
    .map((item) => ({ habit: item.habit, positive: item.positive, negative: item.negative, unit: item.unit,
      rate: item.positive / (item.positive + item.negative) * 100 }))
    .sort((a, b) => b.rate - a.rate || a.habit.order - b.habit.order || a.habit.id.localeCompare(b.habit.id))
  const knownDays = days.filter((day) => day.sufficient)
  const explicitCount = days.reduce((sum, day) => sum + day.explicitCount, 0)
  const inferredCount = days.reduce((sum, day) => sum + day.inferredCount, 0)
  const count = explicitCount + inferredCount
  return { streaks, comparison: { ...comparisonPeriods, currentScore, previousScore,
    difference: currentScore === null || previousScore === null ? null : currentScore - previousScore },
    highDays: knownDays.filter((day) => day.score! >= 75).length,
    lowDays: knownDays.filter((day) => day.score! < 40).length,
    stableHabit: stable[0] ?? null,
    problematicHabit: [...stable].sort((a, b) => a.rate - b.rate || a.habit.order - b.habit.order || a.habit.id.localeCompare(b.habit.id))[0] ?? null,
    explicitCount, inferredCount, explicitShare: count === 0 ? null : explicitCount / count * 100,
    inferredShare: count === 0 ? null : inferredCount / count * 100,
  }
}
