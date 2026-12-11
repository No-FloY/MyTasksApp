import { db, type TaskTrackerDatabase } from '../../db/database'
import type { LocalDate } from '../../lib/local-date'
import type { Habit } from '../../models/habit'
import type { HabitEntry } from '../../models/habit-entry'
import type { Task } from '../../models/task'
import type { Goal, GoalMilestone } from '../../models/goal'
import { calculateBooleanStatistics } from './habit-statistics'
import { calculateAmountStatistics } from './amount-statistics'
import { calculateDurationStatistics } from './duration-statistics'
import { calculateTaskStatistics } from './task-statistics'
import { calculateGoalStatistics } from './goal-statistics'
import { getStatisticsPeriod, getWeekPeriods, type StatisticsPeriod } from './period-utils'
import { calculateDayScores, calculateWeeklyScore } from './day-score'
import { getWeekStart, isWeeklyHabit } from '../habit-schedule'
import { calculateWeeklyHabitStatistics } from './weekly-habit-statistics'
import { calculateFoodStatistics } from './food-statistics'
import { calculateDashboardSummary } from './dashboard-summary'
import { calculateCoffeeStatistics } from './coffee-statistics'
import { isObservationalHabit } from '../../models/habit-policy'
import type { ScoringConfiguration } from '../../models/scoring'
import { calculateAdvancedAnalytics } from './advanced-analytics'

export interface StatisticsSource {
  habits: Habit[]
  entries: HabitEntry[]
  tasks: Task[]
  goals: Goal[]
  milestones: GoalMilestone[]
  configurations?: ScoringConfiguration[]
  /** Earlier keys supply lifecycle context without loading out-of-period values. */
  firstRecordedDates?: ReadonlyMap<string, LocalDate>
}

function calculateHabits(
  habits: Habit[], entriesByHabit: ReadonlyMap<string, HabitEntry[]>, period: StatisticsPeriod,
  firstRecordedDates?: ReadonlyMap<string, LocalDate>,
) {
  const booleans = habits.flatMap((habit) => habit.type === 'boolean' && !isWeeklyHabit(habit)
    ? [calculateBooleanStatistics(habit, entriesByHabit.get(habit.id) ?? [], period, firstRecordedDates?.get(habit.id))]
    : []).filter((item) => item.eligibleDays > 0)
  const amounts = habits.flatMap((habit) => habit.type === 'amount' && !isWeeklyHabit(habit)
    ? [calculateAmountStatistics(habit, entriesByHabit.get(habit.id) ?? [], period, firstRecordedDates?.get(habit.id))]
    : []).filter((item) => item.eligibleDays > 0)
  const durations = habits.flatMap((habit) => habit.type === 'duration' && !isWeeklyHabit(habit)
    ? [calculateDurationStatistics(habit, entriesByHabit.get(habit.id) ?? [], period, firstRecordedDates?.get(habit.id))]
    : []).filter((item) => item.eligibleDays > 0)
  const scoredBooleans = booleans.filter((item) => !isObservationalHabit(item.habit))
  const successCount = scoredBooleans.reduce((sum, item) => sum + item.successCount, 0)
  const markedCount = scoredBooleans.reduce((sum, item) => sum + item.markedCount, 0)
  return { booleans, amounts, durations, successCount, markedCount,
    habitSuccessRate: markedCount === 0 ? null : successCount / markedCount * 100 }
}

/** All aggregates derive from the same read snapshot. No saved counters or per-day queries. */
export function calculateStatistics(source: StatisticsSource, period: StatisticsPeriod, now: Date) {
  const habits = [...source.habits].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  const entriesByHabit = new Map<string, HabitEntry[]>()
  for (const entry of source.entries) {
    const entries = entriesByHabit.get(entry.habitId) ?? []
    entries.push(entry)
    entriesByHabit.set(entry.habitId, entries)
  }
  const habitStatistics = calculateHabits(habits, entriesByHabit, period, source.firstRecordedDates)
  const coffeeHabit = habits.find((habit) => habit.type === 'boolean' && habit.id === 'coffee')
  const coffee = coffeeHabit?.type === 'boolean' ? calculateCoffeeStatistics(coffeeHabit,
    entriesByHabit.get(coffeeHabit.id) ?? [], period, source.firstRecordedDates?.get(coffeeHabit.id),
    habitStatistics.booleans.find((item) => item.habit.id === coffeeHabit.id)) : null
  const weeklyHabits = habits.filter((habit) => habit.type === 'boolean' && isWeeklyHabit(habit))
    .map((habit) => calculateWeeklyHabitStatistics(habit, entriesByHabit.get(habit.id) ?? [], period, source.firstRecordedDates?.get(habit.id)))
    .filter((item) => item.eligibleWeeks > 0)
  const food = calculateFoodStatistics(habits, source.entries, period, source.firstRecordedDates)
  const tasks = calculateTaskStatistics(source.tasks, period.startDate, period.endDate, now)
  const goals = calculateGoalStatistics(source.goals, source.milestones, period.today)
  const weekly = period.dates.length < 15 ? [] : getWeekPeriods(period).map((week) => {
    const results = calculateHabits(habits, entriesByHabit, week, source.firstRecordedDates)
    const taskResults = calculateTaskStatistics(source.tasks, week.startDate, week.endDate, now)
    return {
      startDate: week.startDate, endDate: week.endDate,
      habitSuccessRate: results.habitSuccessRate,
      taskOnTimeRate: taskResults.onTimeRate,
      waterSuccessRate: results.amounts.find((item) => item.habit.id === 'water')?.successRate ?? null,
      gamingAverage: results.durations.find((item) => item.habit.id === 'gaming')?.averageMinutes ?? null,
      socialAverage: results.durations.find((item) => item.habit.id === 'social-media')?.averageMinutes ?? null,
    }
  })
  const weekStart = getWeekStart(period.endDate)
  const scorePeriod = weekStart < period.startDate
    ? getStatisticsPeriod('custom', period.today, { startDate: weekStart, endDate: period.endDate }) : period
  const scoreDays = calculateDayScores(habits, source.entries, scorePeriod, source.firstRecordedDates, source.configurations)
  const dayScore = scoreDays.at(-1)!
  const weeklyScore = calculateWeeklyScore(habits, source.entries, period.endDate, source.firstRecordedDates, period.today,
    scoreDays.filter((day) => day.date >= weekStart), source.configurations)
  const dashboard = calculateDashboardSummary({ period, days: scoreDays.filter((day) => day.date >= period.startDate),
    weeklyScore, ...habitStatistics, food })
  const advanced = calculateAdvancedAnalytics(habits, source.entries, period, source.configurations, { days: dashboard.days, weeklyScore })
  return { period, ...habitStatistics, tasks, goals, weekly, dayScore, weeklyScore, weeklyHabits, food, dashboard, coffee, advanced,
    hasPeriodData: habitStatistics.markedCount > 0
      || (coffee?.filledDays ?? 0) > 0
      || weeklyHabits.some((item) => item.weeks.some((week) => week.status !== 'no-data'))
      || habitStatistics.amounts.some((item) => item.daysWithData > 0)
      || habitStatistics.durations.some((item) => item.recordedDays > 0) || tasks.tasksDue > 0 }
}

export type StatisticsDashboard = ReturnType<typeof calculateStatistics>

export class StatisticsService {
  constructor(private readonly database: TaskTrackerDatabase) {}

  async getStatistics(period: StatisticsPeriod, now: Date): Promise<StatisticsDashboard> {
    const database = this.database
    return database.transaction('r', [database.habits, database.habitEntries, database.tasks, database.goals, database.goalMilestones, database.scoringConfigurations], async () => {
      const [habits, entries, tasks, goals, milestones, configurations] = await Promise.all([
        database.habits.toArray(),
        // Current streaks need predecessor history; a single indexed read also supplies comparison periods.
        database.habitEntries.where('date').belowOrEqual(period.today).toArray(),
        database.tasks.where('date').between(period.startDate, period.endDate, true, true).toArray(),
        database.goals.toArray(), database.goalMilestones.toArray(), database.scoringConfigurations.toArray(),
      ])
      return calculateStatistics({ habits, entries, tasks, goals, milestones, configurations }, period, now)
    })
  }
}

const statisticsService = new StatisticsService(db)
export const getStatistics = (period: StatisticsPeriod, now: Date) => statisticsService.getStatistics(period, now)
