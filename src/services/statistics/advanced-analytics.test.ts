import { describe, expect, it } from 'vitest'
import { getLocalDate } from '../../lib/local-date'
import { createInitialHabits } from '../../db/seed'
import type { BooleanHabit, Habit } from '../../models/habit'
import type { HabitEntry } from '../../models/habit-entry'
import { calculateAdvancedStreaks, classifyHabitOutcome } from './advanced-streaks'
import { calculateAdvancedAnalytics, getComparisonPeriods } from './advanced-analytics'
import { getStatisticsPeriod } from './period-utils'

const date = (value: string) => getLocalDate(new Date(`${value}T12:00:00`))
const today = date('2026-12-10')
const stamp = '2026-12-01T10:00:00.000Z'
const english: BooleanHabit = { id: 'english', name: 'Английский', description: '', category: 'self_development', type: 'boolean',
  order: 0, createdAt: stamp, updatedAt: stamp, archivedAt: null, missingDataPolicy: 'manual' }
function entry(day: string, status: 'success' | 'failure' | 'no-data' = 'success', habitId = 'english'): HabitEntry {
  return { habitId, date: date(day), type: 'boolean', status, createdAt: stamp, updatedAt: stamp }
}
const period = (start = '2026-12-05', end = '2026-12-10') => getStatisticsPeriod('custom', today, { startDate: start, endDate: end })

describe('advanced current and record streaks', () => {
  it('uses predecessor history for current runs and clips records to the period', () => {
    const entries = Array.from({ length: 9 }, (_, i) => entry(`2026-12-${String(i + 1).padStart(2, '0')}`))
    const result = calculateAdvancedStreaks([english], entries, period()).habits[0]!
    expect(result.currentPositive).toMatchObject({ length: 9, startDate: '2026-12-01', endDate: '2026-12-09', ongoing: true })
    expect(result.recordPositive).toMatchObject({ length: 5, startDate: '2026-12-05', endDate: '2026-12-09' })
  })
  it('keeps negative runs separately and breaks on explicit unknown data', () => {
    const entries = [entry('2026-12-07', 'failure'), entry('2026-12-08', 'failure'), entry('2026-12-09', 'no-data')]
    const result = calculateAdvancedStreaks([english], entries, period()).habits[0]!
    expect(result.currentNegative).toBeNull()
    expect(result.recordNegative?.length).toBe(2)
    expect(result.recordPositive).toBeNull()
  })
  it('does not bridge a missing completed manual day', () => {
    const result = calculateAdvancedStreaks([english], [entry('2026-12-07'), entry('2026-12-09')], period()).habits[0]!
    expect(result.currentPositive?.length).toBe(1)
    expect(result.recordPositive?.length).toBe(1)
  })
  it('uses inferred failures only from creation and never fills today', () => {
    const habit = { ...english, createdAt: '2026-12-08T10:00:00.000Z', missingDataPolicy: 'assume_not_done' as const }
    const result = calculateAdvancedStreaks([habit], [], period()).habits[0]!
    expect(result.currentNegative).toMatchObject({ length: 2, startDate: '2026-12-08', endDate: '2026-12-09' })
  })
  it('stops active runs after archiving but retains records', () => {
    const habit = { ...english, archivedAt: '2026-12-09T12:00:00.000Z' }
    const result = calculateAdvancedStreaks([habit], [entry('2026-12-07'), entry('2026-12-08')], period()).habits[0]!
    expect(result.currentPositive).toBeNull()
    expect(result.recordPositive?.length).toBe(2)
  })
  it('does not join records across an archived gap when later facts exist', () => {
    const habit = { ...english, archivedAt: '2026-12-08T12:00:00.000Z' }
    const result = calculateAdvancedStreaks([habit], [entry('2026-12-06'), entry('2026-12-07'), entry('2026-12-09')], period()).habits[0]!
    expect(result.recordPositive?.length).toBe(2)
    expect(result.currentPositive).toBeNull()
  })
  it('skips days outside a weekday schedule', () => {
    const habit = { ...english, schedule: { type: 'weekdays' as const, days: [1, 3] as (1 | 3)[] } }
    const result = calculateAdvancedStreaks([habit], [entry('2026-12-07'), entry('2026-12-09')], period()).habits[0]!
    expect(result.currentPositive?.length).toBe(2)
  })
  it('counts completed weekly occurrences separately and leaves the current week pending', () => {
    const habit = { ...english, createdAt: '2026-11-23T00:00:00.000Z', schedule: { type: 'weekly' as const }, missingDataPolicy: 'assume_not_done' as const }
    const result = calculateAdvancedStreaks([habit], [], period('2026-11-23')).habits[0]!
    expect(result.currentNegative).toMatchObject({ length: 2, unit: 'weeks', endDate: '2026-12-06' })
    expect(result.recordNegative?.length).toBe(2)
  })
  it('does not infer an unfinished historical week using later knowledge', () => {
    const habit = { ...english, createdAt: '2026-11-23T00:00:00.000Z', schedule: { type: 'weekly' as const }, missingDataPolicy: 'assume_not_done' as const }
    const result = calculateAdvancedStreaks([habit], [], period('2026-11-23', '2026-12-02')).habits[0]!
    expect(result.currentNegative?.length).toBe(1)
  })
  it('dates a marked partial week through the selected day and keeps its ongoing record', () => {
    const habit = { ...english, schedule: { type: 'weekly' as const } }
    const rows = [entry('2026-11-30'), entry('2026-12-07')]
    const result = calculateAdvancedStreaks([habit], rows, period('2026-11-30', '2026-12-08')).habits[0]!
    expect(result.currentPositive).toMatchObject({ length: 2, endDate: '2026-12-08' })
    expect(result.recordPositive).toMatchObject({ length: 1, endDate: '2026-12-06', ongoing: true })
  })
  it('treats a current amount below its target as pending, then negative after midnight', () => {
    const habit = createInitialHabits(stamp).find((item) => item.id === 'water')!
    const value: HabitEntry = { habitId: habit.id, type: 'amount', value: 1000, date: today, createdAt: stamp, updatedAt: stamp }
    expect(classifyHabitOutcome(habit, value, today, today)).toBe('pending')
    expect(classifyHabitOutcome(habit, value, today, date('2026-12-11'))).toBe('negative')
  })
  it('uses stable duration category meaning, including social good and gaming neutral', () => {
    const habits = createInitialHabits(stamp)
    const duration = (id: string, minutes: number) => classifyHabitOutcome(habits.find((item) => item.id === id)!,
      { habitId: id, date: today, type: 'duration', minutes, createdAt: stamp, updatedAt: stamp }, today, today)
    expect(duration('social-media', 75)).toBe('positive')
    expect(duration('gaming', 300)).toBe('neutral')
    expect(duration('gaming', 400)).toBe('negative')
  })
  it('excludes coffee and uses order then ID for ties', () => {
    const coffee = createInitialHabits(stamp).find((item) => item.id === 'coffee')!
    const other: Habit = { ...english, id: 'a', order: 0 }
    const result = calculateAdvancedStreaks([english, coffee, other], [entry('2026-12-09'), entry('2026-12-09', 'success', 'a')], period())
    expect(result.habits).toHaveLength(2)
    expect(result.current.days.positive.map((item) => item.habit.id)).toEqual(['a', 'english'])
  })
})

describe('comparable periods and evidence', () => {
  it('compares the same weekdays for an unfinished week', () => {
    const comparison = getComparisonPeriods(getStatisticsPeriod('week', today))
    expect(comparison.count).toBe(4)
    expect(comparison.previous.startDate).toBe('2026-11-30')
    expect(comparison.previous.endDate).toBe('2026-12-03')
  })
  it('clips both month prefixes to the shorter month', () => {
    const comparison = getComparisonPeriods(getStatisticsPeriod('month', date('2026-04-02'), undefined, date('2026-03-15')))
    expect(comparison.count).toBe(28)
    expect(comparison.current.endDate).toBe('2026-03-28')
    expect(comparison.previous.endDate).toBe('2026-02-28')
  })
  it('calculates the month comparison from just its comparable prefix', () => {
    const selected = getStatisticsPeriod('month', date('2026-04-02'), undefined, date('2026-03-15'))
    const habit = { ...english, createdAt: '2026-02-01T10:00:00Z' }
    const rows = selected.dates.map((day) => entry(day, day > '2026-03-28' ? 'failure' : 'success'))
    rows.push(...getComparisonPeriods(selected).previous.dates.map((day) => entry(day, 'failure')))
    expect(calculateAdvancedAnalytics([habit], rows, selected).comparison)
      .toMatchObject({ currentScore: 100, previousScore: 0, difference: 100 })
  })
  it('does not invent a trend from insufficient evidence and distinguishes sources', () => {
    const habit = { ...english, missingDataPolicy: 'assume_not_done' as const }
    const result = calculateAdvancedAnalytics([habit], [entry('2026-12-09')], period('2026-12-08'))
    expect(result.explicitCount).toBe(1)
    expect(result.inferredCount).toBe(1)
    expect(result.explicitShare).toBe(50)
    expect(calculateAdvancedAnalytics([english], [], period()).comparison.difference).toBeNull()
  })
})
