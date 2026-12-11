import type { LocalDate } from '../../lib/local-date'
import type { Habit } from '../../models/habit'
import { HABIT_CATEGORIES, getHabitCategory, type HabitCategory } from '../../models/habit-category'
import type { HabitEntry } from '../../models/habit-entry'
import { isObservationalHabit } from '../../models/habit-policy'
import type { HabitScoringRule, ScoringConfiguration } from '../../models/scoring'
import { resolveHabitResult } from '../habit-result'
import { getDurationRating } from '../duration-service'
import { getAmountHabitProgress } from '../habit-service'
import { getHabitEntryDate, getWeekEnd, getWeekStart, isHabitExpectedOnDate, isWeeklyHabit } from '../habit-schedule'
import { getHabitScoringRule, getScoringConfigurationForDate } from '../scoring-configuration'
import { getHabitPeriodDates, getStatisticsPeriod, getTimestampLocalDate, type StatisticsPeriod } from './period-utils'
import { getWeeklyHabitOccurrences } from './weekly-habit-statistics'

export const SUFFICIENT_DAY_COVERAGE = 50

export interface CategoryScore {
  category: HabitCategory
  score: number | null
  filled: number
  eligible: number
}

export interface DayScoreData {
  date: LocalDate
  score: number | null
  baseScore: number | null
  activeCaps: ActiveScoreCap[]
  explicitCount: number
  inferredCount: number
  coverage: number | null
  filled: number
  eligible: number
  sufficient: boolean
  categories: CategoryScore[]
  unsupportedRatingCount: number
}

export interface ActiveScoreCap {
  habitId: string
  name: string
  maximum: number
  weight: number
  trigger: 'failure' | 'worst-rating'
}

export interface WeeklyScoreData {
  startDate: LocalDate
  endDate: LocalDate
  days: DayScoreData[]
  score: number | null
  averageCoverage: number | null
  sufficientDays: number
  fullDays: number
  partialDays: number
  missingDays: number
  unavailableDays: number
  bestDay: DayScoreData | null
  worstDay: DayScoreData | null
  categories: { category: HabitCategory; score: number | null; days: number }[]
  weeklyGoals: { id: string; name: string; category: HabitCategory; score: number | null }[]
}

function average(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length
}

function weightedAverage(values: { score: number; weight: number }[]): number | null {
  const totalWeight = values.reduce((sum, item) => sum + item.weight, 0)
  return totalWeight === 0 ? null : values.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight
}

/** Ordered levels run from best to worst. A sole configured level scores 100. */
export function getRatingLevelScore(index: number, count: number): number {
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(index) || index < 0 || index >= count) {
    throw new Error('Некорректный уровень оценки.')
  }
  return count === 1 ? 100 : (1 - index / (count - 1)) * 100
}

/** Missing marks stay missing; this function never changes a stored result. */
export function getHabitScore(habit: Habit, entry: HabitEntry | undefined): number | null {
  // RatingHabit has no defined scale. Do not invent one from its stored values.
  if (habit.type === 'rating' || isObservationalHabit(habit) || !entry) return null
  if (entry.habitId !== habit.id || entry.type !== habit.type) throw new Error('Тип записи не соответствует привычке.')
  if (habit.type === 'boolean' && entry.type === 'boolean') {
    if (entry.status === 'no-data') return null
    if (entry.status === 'success') return 100
    if (entry.status === 'failure') return 0
    throw new Error('Некорректная отметка привычки.')
  }
  if (habit.type === 'amount') return getAmountHabitProgress(habit, entry).progress
  if (habit.type === 'duration' && entry.type === 'duration') {
    const rating = getDurationRating(entry.minutes, habit.ratingRanges)
    return getRatingLevelScore(habit.ratingRanges.indexOf(rating), habit.ratingRanges.length)
  }
  throw new Error('Тип записи не соответствует привычке.')
}

function calculateHabitScore(habit: Habit, entry: HabitEntry | undefined, date: LocalDate, today: LocalDate): number | null {
  if (isObservationalHabit(habit) || habit.type === 'rating') return null
  const result = resolveHabitResult(habit, entry, date, today)
  if (result.source === 'inferred') return result.type === 'boolean' && result.status === 'success' ? 100 : 0
  return getHabitScore(habit, entry)
}

function getActiveCap(habit: Habit, entry: HabitEntry | undefined, rule: HabitScoringRule, date: LocalDate, today: LocalDate): ActiveScoreCap | null {
  if (!rule.cap || rule.weight <= 0 || isObservationalHabit(habit) || habit.type === 'rating') return null
  const result = resolveHabitResult(habit, entry, date, today)
  let active = false
  if (rule.cap.trigger === 'failure') {
    if (result.type === 'boolean') active = result.status === 'failure'
    if (habit.type === 'amount' && result.type === 'amount') {
      const endDate = isWeeklyHabit(habit) ? getWeekEnd(date) : date
      active = endDate < today && result.value !== null && result.value < habit.target
    }
  } else if (habit.type === 'duration' && result.type === 'duration' && result.minutes !== null && habit.ratingRanges.length > 1) {
    active = getDurationRating(result.minutes, habit.ratingRanges) === habit.ratingRanges.at(-1)
  }
  return active ? { habitId: habit.id, name: habit.name, maximum: rule.cap.maximum, weight: rule.weight, trigger: rule.cap.trigger } : null
}

/** Precompute a timeline once for the overview, chart and selected day. */
export function calculateDayScores(
  habits: Habit[], entries: HabitEntry[], period: StatisticsPeriod, firstRecordedDates?: ReadonlyMap<string, LocalDate>,
  configurations: readonly ScoringConfiguration[] = [],
): DayScoreData[] {
  const entriesByHabit = new Map<string, HabitEntry[]>()
  for (const entry of entries) {
    const rows = entriesByHabit.get(entry.habitId) ?? []
    rows.push(entry)
    entriesByHabit.set(entry.habitId, rows)
  }
  const prepared = habits.filter((habit) => !isObservationalHabit(habit)).map((habit) => {
    const rows = entriesByHabit.get(habit.id) ?? []
    return { habit, category: getHabitCategory(habit), byDate: new Map(rows.map((entry) => [entry.date, entry])),
      dates: new Set(getHabitPeriodDates(habit, rows, period, firstRecordedDates?.get(habit.id))) }
  })
  const versionsByDate = new Map<LocalDate, ScoringConfiguration | undefined>()
  function versionOn(date: LocalDate) {
    if (!versionsByDate.has(date)) versionsByDate.set(date, getScoringConfigurationForDate(configurations, date))
    return versionsByDate.get(date)
  }
  return period.dates.map((date) => {
    let unsupportedRatingCount = 0
    let explicitCount = 0
    let inferredCount = 0
    const activeCaps: ActiveScoreCap[] = []
    const groups = new Map<HabitCategory, { values: { score: number; weight: number }[]; eligible: number }>()
    for (const item of prepared) {
      if (!item.dates.has(date) || !isHabitExpectedOnDate(item.habit, date)) continue
      const entryDate = getHabitEntryDate(item.habit, date)
      // Archiving ends availability on its local day, but existing facts remain scoreable.
      if (item.habit.archivedAt !== null && getTimestampLocalDate(item.habit.archivedAt) <= date && !item.byDate.has(entryDate)) continue
      if (item.habit.type === 'rating') { unsupportedRatingCount += 1; continue }
      // Weekly results belong to the Monday occurrence, including assigned due days.
      const configuration = versionOn(isWeeklyHabit(item.habit) ? entryDate : date)
      const rule = getHabitScoringRule(item.habit, configuration)
      if (rule.weight <= 0) continue
      const group = groups.get(item.category) ?? { values: [], eligible: 0 }
      group.eligible += 1
      const entry = item.byDate.get(entryDate)
      const score = calculateHabitScore(item.habit, entry, date, period.today)
      if (score !== null) {
        group.values.push({ score, weight: rule.weight })
        const source = resolveHabitResult(item.habit, entry, date, period.today).source
        if (source === 'explicit') explicitCount += 1
        if (source === 'inferred') inferredCount += 1
        const cap = getActiveCap(item.habit, entry, rule, date, period.today)
        if (cap) activeCaps.push(cap)
      }
      groups.set(item.category, group)
    }
    const categories = HABIT_CATEGORIES.flatMap(({ id }) => {
      const group = groups.get(id)
      return group ? [{ category: id, score: weightedAverage(group.values), filled: group.values.length, eligible: group.eligible }] : []
    })
    const eligible = categories.reduce((sum, category) => sum + category.eligible, 0)
    const filled = categories.reduce((sum, category) => sum + category.filled, 0)
    const coverage = eligible === 0 ? null : filled / eligible * 100
    const baseScore = average(categories.flatMap((category) => category.score === null ? [] : [category.score]))
    const score = baseScore === null ? null : Math.max(0, Math.min(100, baseScore, ...activeCaps.map((cap) => cap.maximum)))
    return { date, score, baseScore, activeCaps, explicitCount, inferredCount, coverage, filled, eligible, categories, unsupportedRatingCount,
      sufficient: score !== null && coverage !== null && coverage >= SUFFICIENT_DAY_COVERAGE }
  })
}

export function calculateDayScore(
  habits: Habit[], entries: HabitEntry[], date: LocalDate, firstRecordedDates?: ReadonlyMap<string, LocalDate>,
  today: LocalDate = date,
  configurations: readonly ScoringConfiguration[] = [],
): DayScoreData {
  const period = getStatisticsPeriod('custom', today, { startDate: date, endDate: date })
  return calculateDayScores(habits, entries, period, firstRecordedDates, configurations)[0]!
}

/** Calendar week to the chosen date; each weekly goal contributes once inside its category. */
export function calculateWeeklyScore(
  habits: Habit[], entries: HabitEntry[], endDate: LocalDate, firstRecordedDates?: ReadonlyMap<string, LocalDate>,
  today: LocalDate = endDate,
  preparedDays?: DayScoreData[],
  configurations: readonly ScoringConfiguration[] = [],
): WeeklyScoreData {
  const period = getStatisticsPeriod('custom', today, { startDate: getWeekStart(endDate), endDate })
  const days = preparedDays ?? calculateDayScores(habits, entries, period, firstRecordedDates, configurations)
  // Every contribution associated with a capped day carries its share once,
  // including weekday-assigned goals that are added separately to the week.
  const dayFactors = new Map(days.map((day) => [day.date,
    day.baseScore !== null && day.baseScore > 0 && day.score !== null ? day.score / day.baseScore : 1]))
  const sufficientDays = days.filter((day) => day.sufficient)
  // Assigned weekly goals can appear in a DayScore, but are never counted twice here.
  const hasAssignedWeeklyGoals = habits.some((habit) => habit.schedule?.type === 'weekly' && habit.schedule.weekday !== undefined)
  const dailyDays = hasAssignedWeeklyGoals
    ? calculateDayScores(habits.filter((habit) => !isWeeklyHabit(habit)), entries, period, firstRecordedDates, configurations)
    : days
  const sufficientDailyDays = dailyDays.filter((day) => day.sufficient)
  const weeklyRule = getScoringConfigurationForDate(configurations, period.startDate)
  const weightedWeeklyGoals = habits.filter((habit) => isWeeklyHabit(habit) && habit.type !== 'rating' && !isObservationalHabit(habit)).flatMap((habit) => {
    const rule = getHabitScoringRule(habit, weeklyRule)
    if (rule.weight <= 0) return []
    const occurrence = getWeeklyHabitOccurrences(habit, entries, period, firstRecordedDates?.get(habit.id))[0]
    if (!occurrence) return []
    const score = occurrence.source === 'inferred' ? occurrence.status === 'success' ? 100 : 0 : getHabitScore(habit, occurrence.entry)
    const weekday = habit.schedule?.type === 'weekly' ? habit.schedule.weekday : undefined
    const assignedDay = weekday === undefined ? undefined : period.dates[weekday - 1]
    const factor = assignedDay === undefined ? 1 : dayFactors.get(assignedDay) ?? 1
    return [{ id: habit.id, name: habit.name, category: getHabitCategory(habit), score, weight: rule.weight, factor }]
  })
  const weeklyGoals = weightedWeeklyGoals.map(({ id, name, category, score }) => ({ id, name, category, score }))
  const eligibleDays = days.filter((day) => day.eligible > 0)
  const ranked = [...sufficientDays].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.date.localeCompare(b.date))
  const categories = HABIT_CATEGORIES.map(({ id }) => {
    const values = sufficientDailyDays.flatMap((day) => {
      const score = day.categories.find((category) => category.category === id)?.score
      return score === null || score === undefined ? [] : [{ score: score * (dayFactors.get(day.date) ?? 1), weight: 1 }]
    })
    const goals = weightedWeeklyGoals.flatMap((goal) => goal.category === id && goal.score !== null
      ? [{ score: goal.score * goal.factor, weight: goal.weight }] : [])
    return { category: id, score: weightedAverage([...values, ...goals]), days: values.length }
  })
  return {
    startDate: period.startDate, endDate, days,
    score: average(categories.flatMap((category) => category.score === null ? [] : [category.score])),
    averageCoverage: average(eligibleDays.map((day) => day.coverage!)),
    sufficientDays: sufficientDays.length,
    fullDays: eligibleDays.filter((day) => day.filled === day.eligible).length,
    partialDays: eligibleDays.filter((day) => day.filled > 0 && day.filled < day.eligible).length,
    missingDays: eligibleDays.filter((day) => day.filled === 0).length,
    unavailableDays: days.length - eligibleDays.length,
    bestDay: ranked[0] ?? null,
    worstDay: [...sufficientDays].sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || a.date.localeCompare(b.date))[0] ?? null,
    categories, weeklyGoals,
  }
}

export function getDayScoreInterpretation(score: number | null): string {
  if (score === null) return 'Нет данных для оценки'
  if (score >= 90) return 'Отличный день'
  if (score >= 75) return 'Хороший день'
  if (score >= 60) return 'Нормальный день'
  if (score >= 40) return 'Слабый результат'
  return 'Много целей осталось невыполненными'
}
