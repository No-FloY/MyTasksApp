import { addDays, differenceInCalendarDays, endOfMonth, parseISO } from 'date-fns'
import { getLocalDate, type LocalDate } from '../../lib/local-date'
import type { AchievementProgress } from '../../models/achievement'
import type { BackupData } from '../../models/backup'
import type { HabitEntry } from '../../models/habit-entry'
import { getBooleanHabitMode, getMissingDataPolicy, isObservationalHabit } from '../../models/habit-policy'
import { isHabitExpectedOnDate, isWeeklyHabit, getWeekStart, getWeekEnd } from '../habit-schedule'
import { getTaskOutcome } from '../task-service'
import { getHabitScoringRule, getScoringConfigurationForDate } from '../scoring-configuration'
import { resolveHabitOutcome } from '../statistics/advanced-streaks'
import { calculateDayScores, calculateWeeklyScore, type DayScoreData } from '../statistics/day-score'
import { getStatisticsPeriod, getTimestampLocalDate } from '../statistics/period-utils'
import { achievementGroups, achievements, type AchievementMetric } from './catalog'

type Facts = Pick<BackupData, 'habits' | 'habitEntries' | 'tasks' | 'goals' | 'desires' | 'scoringConfigurations'>
type RecordBest = (metric: AchievementMetric, value: number, date: LocalDate | null) => void
const shift = (date: LocalDate, days: number) => getLocalDate(addDays(parseISO(date), days))
const consecutive = (a: LocalDate | undefined, b: LocalDate) => a && differenceInCalendarDays(parseISO(b), parseISO(a)) === 1

function decisions(data: Facts, today: LocalDate, record: RecordBest) {
  const completed = data.tasks.flatMap(task => task.completedAt && getTaskOutcome(task, parseISO(today)) === 'completed_on_time'
    ? [getTimestampLocalDate(task.completedAt)] : [])
  completed.filter(date => date <= today).sort().forEach((date, index) => record('tasks', index + 1, date))
  // Goals do not yet have a completion timestamp. updatedAt can reflect a later edit.
  record('goals', data.goals.filter(goal => goal.status === 'completed' && getTimestampLocalDate(goal.createdAt) <= today
    && getTimestampLocalDate(goal.updatedAt) <= today).length, null)
  const cancelled: LocalDate[] = []
  for (const desire of data.desires) {
    if (desire.originalCategory !== 'want' || desire.createdDate > today) continue
    let end: LocalDate | undefined
    let firstCancellation: LocalDate | undefined
    for (const event of desire.history) {
      if (event.date > today) continue
      if (end && end <= event.date) record('cooling', 1, end)
      end = undefined
      if ((event.type === 'created' || event.type === 'restored') && event.coolingDays) end = shift(event.date, event.coolingDays)
      if (event.type === 'cancelled') firstCancellation ??= event.date
    }
    if (end && end <= today) record('cooling', 1, end)
    if (firstCancellation) cancelled.push(firstCancellation)
  }
  cancelled.sort().forEach((date, index) => record('cancelled', index + 1, date))
}

function stability(data: Facts, today: LocalDate, dates: LocalDate[], first: Map<string, LocalDate>, record: RecordBest) {
  if (!dates.length) return
  const { habits, scoringConfigurations } = data
  // Weekly facts are keyed by Monday, even when the mark is made later.
  const weekly = new Set(habits.filter(isWeeklyHabit).map(habit => habit.id))
  const habitEntries = data.habitEntries.filter(entry => entry.date <= today
    && (!weekly.has(entry.habitId) || getTimestampLocalDate(entry.createdAt) <= today))
  // Evaluate only weeks with real entries, including the rest of each ISO week.
  // Sparse histories do not require allocating a multi-year range of empty days.
  const weeks = new Set(dates.map(getWeekStart))
  const selected = [...weeks].flatMap(monday => getStatisticsPeriod('week', today, undefined, monday).dates)
  const period = { ...getStatisticsPeriod('day', today), startDate: selected[0]!, endDate: selected.at(-1)!, dates: selected }
  const days = calculateDayScores(habits, habitEntries, period, first, scoringConfigurations)
  const months = new Map<string, DayScoreData[]>()
  let high = 0
  for (const day of days) {
    if (day.eligible && day.explicitCount === day.eligible) record('full', 1, day.date)
    if (day.date >= today || !day.sufficient || !day.explicitCount) continue
    if (day.score! >= 90) record('high', ++high, day.date)
    const month = day.date.slice(0, 7)
    const group = months.get(month) ?? []
    group.push(day)
    months.set(month, group)
  }
  for (const group of months.values()) {
    const end = getLocalDate(endOfMonth(parseISO(group[0]!.date)))
    if (end < today && group.length * 2 >= Number(end.slice(-2))) {
      record('month', group.reduce((sum, day) => sum + day.score!, 0) / group.length, end)
    }
  }
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7)
    const end = week.at(-1)!.date
    if (end >= today || week.filter(day => day.sufficient && day.explicitCount).length < 4) continue
    const rows = habitEntries.filter(entry => entry.date >= week[0]!.date && entry.date <= end)
    const result = calculateWeeklyScore(habits, rows, end, first, today, week, scoringConfigurations)
    if (result.score !== null) record('week', result.score, end)
  }
}

function habitsAndSeries(data: Facts, today: LocalDate, record: RecordBest) {
  const rows = new Map<string, Map<LocalDate, HabitEntry>>()
  const first = new Map<string, LocalDate>()
  const tracked = new Set<LocalDate>()
  const positives = new Map<string, Set<LocalDate>>()
  const exercises = new Set(['push-ups', 'pull-ups', 'abs', 'squats'])
  const followingDays = new Map<LocalDate, LocalDate>()
  function nextDay(date: LocalDate) {
    const next = followingDays.get(date) ?? shift(date, 1)
    followingDays.set(date, next)
    return next
  }
  for (const entry of data.habitEntries) {
    if (entry.date > today) continue
    const byDate = rows.get(entry.habitId) ?? new Map<LocalDate, HabitEntry>()
    byDate.set(entry.date, entry)
    rows.set(entry.habitId, byDate)
    if (entry.date < (first.get(entry.habitId) ?? today) || !first.has(entry.habitId)) first.set(entry.habitId, entry.date)
  }
  for (const habit of data.habits) {
    const entries = rows.get(habit.id)
    if (!entries) continue
    const dates = [...entries.keys()].sort()
    const positive = new Set<LocalDate>()
    positives.set(habit.id, positive)
    let total = 0
    for (const date of dates) {
      const entry = entries.get(date)!
      if (entry.type === 'boolean' && entry.status === 'no-data') continue
      if (isWeeklyHabit(habit)) {
        const marked = getTimestampLocalDate(entry.createdAt)
        if (marked >= date && marked <= getWeekEnd(date) && marked <= today) tracked.add(marked)
        continue
      }
      if (!isHabitExpectedOnDate(habit, date)) continue
      tracked.add(date)
      if (entry.type === 'duration' && habit.id === 'gaming' && entry.minutes === 0) record('noGaming', 1, date)
      if (entry.type === 'amount' && habit.type === 'amount') {
        if (habit.id === 'push-ups') {
          record('push', total += entry.value, date)
          record('pushDay', entry.value, date)
        }
        if (entry.value >= habit.target && exercises.has(habit.id)) {
          record('exercise', 1, date)
          if (habit.id === 'pull-ups') record('pull', 1, date)
        }
      }
      if (resolveHabitOutcome(habit, entry, date, today).outcome === 'positive') positive.add(date)
    }
    if (!positive.size || isWeeklyHabit(habit) || isObservationalHabit(habit)) continue
    const inferred = getBooleanHabitMode(habit) === 'avoidance' && getMissingDataPolicy(habit) === 'assume_not_occurred'
    const created = getTimestampLocalDate(habit.createdAt)
    const start = inferred && created < dates[0]! ? created : dates[0]!
    const archived = habit.archivedAt ? getTimestampLocalDate(habit.archivedAt) : today
    const end = inferred && archived > dates.at(-1)! ? (archived > today ? today : archived) : dates.at(-1)!
    let run = 0, scored = 0, explicit = false, explicitScored = false
    for (let date = start; date <= end; date = nextDay(date)) {
      if (!isHabitExpectedOnDate(habit, date)) continue
      const real = positive.has(date)
      const success = real || (inferred && !entries.has(date) && resolveHabitOutcome(habit, undefined, date, today).outcome === 'positive')
      run = success ? run + 1 : 0
      explicit = success && (explicit || real)
      const eligible = success && getHabitScoringRule(habit, getScoringConfigurationForDate(data.scoringConfigurations, date)).weight > 0
      scored = eligible ? scored + 1 : 0
      explicitScored = eligible && (explicitScored || real)
      if (explicitScored) record('streak', scored, date)
      if (explicit && habit.id === 'no-alcohol') record('alcohol', run, date)
      if (explicit && habit.id === 'no-sweets') record('sweets', run, date)
    }
  }
  const dates = [...tracked].sort()
  const counts = { reading: 0, english: 0, walk: 0, meals: 0, digital: 0, workout: 0 }
  const runs = { tracking: 0, mealRun: 0, englishRun: 0, water: 0, gaming: 0 }
  let previous: LocalDate | undefined
  for (const [index, date] of dates.entries()) {
    const has = (id: string) => positives.get(id)?.has(date) ?? false
    const meals = has('breakfast') && has('lunch') && has('dinner')
    if (previous?.slice(0, 7) !== date.slice(0, 7)) counts.workout = 0
    if (has('workout')) record('workout', ++counts.workout, date)
    if (has('reading')) record('reading', ++counts.reading, date)
    if (has('english')) record('english', ++counts.english, date)
    if (has('walk-10km')) record('walk', ++counts.walk, date)
    if (meals) record('meals', ++counts.meals, date)
    if (has('gaming') && has('social-media')) record('digital', ++counts.digital, date)
    record('marathon', index + 1, date)
    const adjacent = consecutive(previous, date)
    const conditions = { tracking: true, mealRun: meals, englishRun: has('english'), water: has('water'), gaming: has('gaming') }
    for (const key of Object.keys(runs) as (keyof typeof runs)[]) {
      runs[key] = conditions[key] ? (adjacent ? runs[key] + 1 : 1) : 0
      record(key, runs[key], date)
    }
    previous = date
  }
  stability(data, today, dates, first, record)
}

/** Rebuild current evidence independently of the immutable unlock ledger. */
export function evaluateAchievements(data: Facts, today: LocalDate): AchievementProgress[] {
  const progress = new Map<string, AchievementProgress>(achievements.map(({ id }) => [id, { id, current: 0, earnedOn: null }]))
  const record: RecordBest = (metric, value, date) => {
    for (const { id, target } of achievementGroups[metric]) {
      const row = progress.get(id)!
      row.current = Math.max(row.current, value)
      if (date && value >= target && (!row.earnedOn || date < row.earnedOn)) row.earnedOn = date
    }
  }
  decisions(data, today, record)
  habitsAndSeries(data, today, record)
  return [...progress.values()]
}
