import { addDays, parseISO } from 'date-fns'
import { getLocalDate, type LocalDate } from '../../lib/local-date'
import type { Habit } from '../../models/habit'
import type { HabitEntry } from '../../models/habit-entry'
import { isObservationalHabit } from '../../models/habit-policy'
import { getDurationRating } from '../duration-service'
import { resolveHabitResult } from '../habit-result'
import { getWeekEnd, getWeekStart, isHabitExpectedOnDate, isWeeklyHabit } from '../habit-schedule'
import { getRatingLevelScore } from './day-score'
import { getTimestampLocalDate, type StatisticsPeriod } from './period-utils'

export type HabitOutcome = 'positive' | 'negative' | 'neutral' | 'unknown' | 'pending'
export interface Streak { length: number; startDate: LocalDate; endDate: LocalDate; ongoing: boolean; unit: 'days' | 'weeks' }
export interface HabitStreakAnalysis {
  habit: Habit
  unit: Streak['unit']
  currentPositive: Streak | null
  currentNegative: Streak | null
  recordPositive: Streak | null
  recordNegative: Streak | null
  positive: number
  negative: number
  neutral: number
  unknown: number
}
export interface RankedStreak { habit: Habit; streak: Streak }

function extendRun(run: Streak | null, same: boolean, start: LocalDate, end: LocalDate, unit: Streak['unit'], ongoing: boolean): Streak {
  return run && same ? { ...run, length: run.length + 1, endDate: end }
    : { length: 1, startDate: start, endDate: end, ongoing, unit }
}

export function resolveHabitOutcome(habit: Habit, entry: HabitEntry | undefined, date: LocalDate, today: LocalDate) {
  const result = resolveHabitResult(habit, entry, date, today)
  let outcome: HabitOutcome = 'unknown'
  if (isObservationalHabit(habit) || habit.type === 'rating') return { outcome, source: result.source }
  const finished = (isWeeklyHabit(habit) ? getWeekEnd(date) : date) < today
  if (result.type === 'boolean' && result.status !== 'no-data') outcome = result.status === 'success' ? 'positive' : 'negative'
  else if (habit.type === 'amount' && result.type === 'amount' && result.value !== null) {
    outcome = result.value >= habit.target ? 'positive' : finished ? 'negative' : 'pending'
  } else if (habit.type === 'duration' && result.type === 'duration' && result.minutes !== null) {
    const range = getDurationRating(result.minutes, habit.ratingRanges)
    const score = getRatingLevelScore(habit.ratingRanges.indexOf(range), habit.ratingRanges.length)
    outcome = ['excellent', 'good'].includes(range.id) ? 'positive'
      : ['poor', 'very-poor'].includes(range.id) ? 'negative' : range.id === 'neutral' ? 'neutral'
        : score > 50 ? 'positive' : score < 50 ? 'negative' : 'neutral'
  } else if (!entry && !finished) outcome = 'pending'
  return { outcome, source: result.source }
}

export function classifyHabitOutcome(habit: Habit, entry: HabitEntry | undefined, date: LocalDate, today: LocalDate): HabitOutcome {
  return resolveHabitOutcome(habit, entry, date, today).outcome
}

/** Current runs use preceding history; records are clipped to the selected interval. No writes. */
export function calculateAdvancedStreaks(habits: Habit[], entries: HabitEntry[], period: StatisticsPeriod) {
  const grouped = new Map<string, HabitEntry[]>()
  for (const entry of entries) {
    const rows = grouped.get(entry.habitId) ?? []
    rows.push(entry)
    grouped.set(entry.habitId, rows)
  }
  const cutoff = period.endDate < period.today ? getLocalDate(addDays(parseISO(period.endDate), 1)) : period.today
  const analyses: HabitStreakAnalysis[] = habits.filter((habit) => !isObservationalHabit(habit) && habit.type !== 'rating').map((habit) => {
    const rows = (grouped.get(habit.id) ?? []).filter((entry) => entry.date <= period.endDate)
    const byDate = new Map(rows.map((entry) => [entry.date, entry]))
    const created = getTimestampLocalDate(habit.createdAt)
    const archived = habit.archivedAt === null ? null : getTimestampLocalDate(habit.archivedAt)
    const first = rows.reduce((date, entry) => entry.date < date ? entry.date : date, created)
    const weekly = isWeeklyHabit(habit)
    const unit = weekly ? 'weeks' : 'days'
    const analysis: HabitStreakAnalysis = { habit, unit, currentPositive: null, currentNegative: null,
      recordPositive: null, recordNegative: null, positive: 0, negative: 0, neutral: 0, unknown: 0 }
    let current: Streak | null = null
    let currentOutcome: HabitOutcome = 'unknown'
    let recordRun: Streak | null = null
    let recordOutcome: HabitOutcome = 'unknown'
    for (let date = weekly ? getWeekStart(first) : first; date <= period.endDate;
      date = getLocalDate(addDays(parseISO(date), weekly ? 7 : 1))) {
      if (!weekly && !isHabitExpectedOnDate(habit, date)) continue
      const end = weekly ? getWeekEnd(date) : date
      const entry = byDate.get(date)
      if (archived !== null && date >= archived && !entry) {
        current = null
        currentOutcome = 'unknown'
        recordRun = null
        recordOutcome = 'unknown'
        continue
      }
      const outcome = classifyHabitOutcome(habit, entry, date, cutoff)
      // An unfinished occurrence carries the preceding run until its result is known.
      if (outcome !== 'pending') {
        if (outcome === 'positive' || outcome === 'negative') {
          // A weekly goal can already be marked on Wednesday. Its run is known
          // through the selected date, even though its Sunday is still ahead.
          const knownThrough = end < period.endDate ? end : period.endDate
          current = extendRun(current, currentOutcome === outcome, date, knownThrough, unit, true)
        } else current = null
        currentOutcome = outcome
      }
      // Weekly records only count complete calendar weeks inside the selected period.
      if (date < period.startDate || end > period.endDate) continue
      if (outcome !== 'pending') analysis[outcome] += 1
      if (outcome === 'positive' || outcome === 'negative') {
        recordRun = extendRun(recordRun, recordOutcome === outcome, date, end, unit, false)
        const key = outcome === 'positive' ? 'recordPositive' : 'recordNegative'
        if (!analysis[key] || recordRun.length > analysis[key].length) analysis[key] = { ...recordRun }
      } else recordRun = null
      recordOutcome = outcome
    }
    if (current && (archived === null || archived > period.endDate)) {
      if (currentOutcome === 'positive') analysis.currentPositive = current
      if (currentOutcome === 'negative') analysis.currentNegative = current
    }
    for (const [record, active] of [
      [analysis.recordPositive, analysis.currentPositive],
      [analysis.recordNegative, analysis.currentNegative],
    ] as const) {
      if (record && active && record.startDate >= active.startDate && record.endDate <= active.endDate) record.ongoing = true
    }
    return analysis
  })
  const rank = (key: 'currentPositive' | 'currentNegative' | 'recordPositive' | 'recordNegative', unit: Streak['unit']) => analyses
    .flatMap((item) => item.unit === unit && item[key] ? [{ habit: item.habit, streak: item[key] }] : [])
    .sort((a, b) => b.streak.length - a.streak.length || a.habit.order - b.habit.order || a.habit.id.localeCompare(b.habit.id))
  return { habits: analyses, asOfDate: period.endDate,
    current: { days: { positive: rank('currentPositive', 'days'), negative: rank('currentNegative', 'days') },
      weeks: { positive: rank('currentPositive', 'weeks'), negative: rank('currentNegative', 'weeks') } },
    records: { days: { positive: rank('recordPositive', 'days'), negative: rank('recordNegative', 'days') },
      weeks: { positive: rank('recordPositive', 'weeks'), negative: rank('recordNegative', 'weeks') } } }
}
