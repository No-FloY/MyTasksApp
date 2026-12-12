import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskTrackerDatabase } from '../db/database'
import { createInitialHabits } from '../db/seed'
import { getLocalDate } from '../lib/local-date'
import type { BooleanHabit, Habit } from '../models/habit'
import type { HabitEntry } from '../models/habit-entry'
import type { ScoringConfiguration } from '../models/scoring'
import { BackupService } from './backup-service'
import { validateBackupSnapshot } from './backup-validation'
import { ScoringConfigurationService } from './scoring-configuration-service'
import { validateScoringRules } from './scoring-configuration'
import { calculateDayScore, calculateDayScores, calculateWeeklyScore } from './statistics/day-score'
import { getStatisticsPeriod } from './statistics/period-utils'

const date = (value: string) => getLocalDate(new Date(`${value}T12:00:00`))
const today = date('2026-12-10')
const stamp = '2026-12-01T10:00:00.000Z'
const base: BooleanHabit = { id: 'a', name: 'A', type: 'boolean', category: 'routine', description: '', order: 0,
  createdAt: stamp, updatedAt: stamp, archivedAt: null, missingDataPolicy: 'manual' }
const habits: Habit[] = [base, { ...base, id: 'b', name: 'B', category: 'self_development' }, { ...base, id: 'c', name: 'C', category: 'self_development' }]
function entry(habitId: string, status: 'success' | 'failure' | 'no-data', day = today): HabitEntry {
  return { habitId, type: 'boolean', status, date: day, createdAt: stamp, updatedAt: stamp }
}
const entries = [entry('a', 'success'), entry('b', 'failure'), entry('c', 'success')]
const config = (rules: ScoringConfiguration['rules'], effectiveFrom = today): ScoringConfiguration => ({ id: 'rules', effectiveFrom, createdAt: stamp, rules })

describe('dated weighted category scoring and caps', () => {
  it('preserves legacy equal categories and weights before the effective date', () => {
    expect(calculateDayScore(habits, entries, today).score).toBe(75)
    expect(calculateDayScore(habits, entries, today, undefined, today, [config([{ habitId: 'b', weight: 3 }], date('2026-12-11'))]).score).toBe(75)
  })
  it('weights habits within a category while keeping categories equal', () => {
    const result = calculateDayScore(habits, entries, today, undefined, today, [config([{ habitId: 'b', weight: 3 }])])
    expect(result.baseScore).toBe(62.5)
    expect(result.categories.find((item) => item.category === 'self_development')?.score).toBe(25)
    expect(result.coverage).toBe(100)
  })
  it('uses the latest save instant and a stable ID tie-breaker for same-date imported versions', () => {
    const older = { ...config([{ habitId: 'b', weight: 3 }]), id: 'z', createdAt: '2026-12-10T12:00:00+03:00' }
    const latest = { ...config([{ habitId: 'b', weight: 0 }]), id: 'b', createdAt: '2026-12-10T10:00:00Z' }
    const tie = { ...config([]), id: 'a', createdAt: '2026-12-10T05:00:00-05:00' }
    for (const versions of [[older, latest, tie], [latest, tie, older]]) {
      expect(calculateDayScore(habits, entries, today, undefined, today, versions).score).toBe(100)
    }
  })
  it('excludes weight zero from both the score and the coverage denominator', () => {
    const result = calculateDayScore(habits, entries, today, undefined, today, [config([{ habitId: 'b', weight: 0 }])])
    expect(result.score).toBe(100)
    expect(result.eligible).toBe(2)
    expect(result.filled).toBe(2)
  })
  it('uses the strictest active cap and explains its causes without stacking penalties', () => {
    const more = [...habits, { ...base, id: 'd', category: 'self_development' as const }, { ...base, id: 'e', category: 'self_development' as const }]
    const result = calculateDayScore(more, [...entries, entry('d', 'failure'), entry('e', 'success')], today, undefined, today,
      [config([{ habitId: 'b', weight: 1, cap: { maximum: 60, trigger: 'failure' } }, { habitId: 'd', weight: 1, cap: { maximum: 70, trigger: 'failure' } }])])
    expect(result.baseScore).toBe(75)
    expect(result.score).toBe(60)
    expect(result.activeCaps.map((item) => item.maximum)).toEqual([60, 70])
  })
  it('does not cap an unknown result or increase an already lower score', () => {
    const rules = [config([{ habitId: 'b', weight: 1, cap: { maximum: 90, trigger: 'failure' } }])]
    expect(calculateDayScore(habits, entries, today, undefined, today, rules).score).toBe(75)
    const unknown = calculateDayScore(habits, [entries[0]!, entry('b', 'no-data'), entries[2]!], today, undefined, today, rules)
    expect(unknown.score).toBe(100)
    expect(unknown.activeCaps).toEqual([])
  })
  it('uses measured worst duration and waits for an amount day to finish', () => {
    const defaults = createInitialHabits(stamp)
    const water = defaults.find((habit) => habit.id === 'water')!
    const gaming = defaults.find((habit) => habit.id === 'gaming')!
    const amount: HabitEntry = { habitId: 'water', date: today, type: 'amount', value: 500, createdAt: stamp, updatedAt: stamp }
    const rules = [config([{ habitId: 'water', weight: 1, cap: { maximum: 10, trigger: 'failure' } }])]
    expect(calculateDayScore([water], [amount], today, undefined, today, rules).activeCaps).toEqual([])
    expect(calculateDayScore([water], [amount], today, undefined, date('2026-12-11'), rules).score).toBe(10)
    const duration: HabitEntry = { habitId: 'gaming', date: today, type: 'duration', minutes: 400, createdAt: stamp, updatedAt: stamp }
    expect(calculateDayScore([gaming], [duration], today, undefined, today, [config([{ habitId: 'gaming', weight: 1, cap: { maximum: 65, trigger: 'worst-rating' } }])]).activeCaps).toHaveLength(1)
  })
  it('applies a day cap once within the week instead of capping all days', () => {
    const monday = date('2026-12-07'), tuesday = date('2026-12-08')
    const weekEntries = [...entries.map((item) => ({ ...item, date: monday })), ...habits.map((habit) => entry(habit.id, 'success', tuesday))]
    const rules = [config([{ habitId: 'b', weight: 1, cap: { maximum: 60, trigger: 'failure' } }], monday)]
    const result = calculateWeeklyScore(habits, weekEntries, tuesday, undefined, today, undefined, rules)
    expect(result.days.map((day) => day.score)).toEqual([60, 100])
    expect(result.score).toBe(80)
  })
  it('selects each day’s version across a boundary and preserves earlier scores after a reset', () => {
    const dates = ['2026-12-07', '2026-12-08', '2026-12-09'].map(date)
    const history = dates.flatMap((day) => entries.map((item) => ({ ...item, date: day })))
    const rules = [config([{ habitId: 'b', weight: 3 }], dates[1]!), { ...config([], dates[2]!), id: 'reset' }]
    const period = getStatisticsPeriod('custom', today, { startDate: dates[0]!, endDate: dates[2]! })
    expect(calculateDayScores(habits, history, period, undefined, rules).map((day) => day.score)).toEqual([75, 62.5, 75])
  })
  it('uses the Monday version for a weekly goal even when the rules change midweek', () => {
    const weekly: Habit = { ...base, id: 'weekly', schedule: { type: 'weekly' } }
    const wednesday = date('2026-12-09')
    const rules = [config([{ habitId: 'weekly', weight: 0 }], wednesday)]
    const facts = [entry('weekly', 'success', date('2026-12-07')), entry('weekly', 'success', date('2026-12-14'))]
    expect(calculateWeeklyScore([weekly], facts, today, undefined, today, undefined, rules).weeklyGoals).toHaveLength(1)
    expect(calculateWeeklyScore([weekly], facts, date('2026-12-15'), undefined, date('2026-12-15'), undefined, rules).weeklyGoals).toHaveLength(0)
  })
  it('carries a cap into the weekly score when all goals for a day have weekly schedules', () => {
    const monday = date('2026-12-07')
    const schedule = { type: 'weekly', weekday: 1 } as const
    const paired = [{ ...base, schedule }, { ...base, id: 'b', schedule }]
    const facts = [entry('a', 'success', monday), entry('b', 'failure', monday)]
    const rules = [config([{ habitId: 'b', weight: 1, cap: { maximum: 20, trigger: 'failure' } }], monday)]
    const week = calculateWeeklyScore(paired, facts, monday, undefined, today, undefined, rules)
    expect(week.days[0]).toMatchObject({ baseScore: 50, score: 20 })
    expect(week.score).toBe(20)
    expect(week.weeklyGoals.map((goal) => goal.score)).toEqual([100, 0])
  })
  it.each([-1, 0.1, 4, Infinity, NaN])('rejects invalid weight %s', (weight) => {
    expect(() => validateScoringRules([{ habitId: 'a', weight: weight as 1 }], habits)).toThrow('приоритет')
  })
  it('rejects caps for observations, unknown IDs, excluded habits and unassigned weekly goals', () => {
    const defaults = createInitialHabits(stamp)
    for (const id of ['coffee', 'missing', 'cleaning']) expect(() => validateScoringRules([{ habitId: id, weight: 1, cap: { maximum: 50, trigger: 'failure' } }], defaults)).toThrow()
    expect(() => validateScoringRules([{ habitId: 'a', weight: 0, cap: { maximum: 50, trigger: 'failure' } }], habits)).toThrow()
  })
})

const opened: Dexie[] = []
afterEach(async () => { vi.restoreAllMocks(); vi.useRealTimers(); await Promise.all(opened.splice(0).map((database) => database.delete())) })
async function database() { const db = new TaskTrackerDatabase(`scoring-${crypto.randomUUID()}`); opened.push(db); await db.open(); return db }

describe('scoring history and backup persistence', () => {
  it.each([
    { habitId: 'english', weight: 4 },
    { habitId: 'coffee', weight: 1 },
    { habitId: 'english', weight: 1, cap: { maximum: 101, trigger: 'failure' } },
    { habitId: 'english', weight: 1, cap: { maximum: 50, trigger: 'worst-rating' } },
    { habitId: 'missing', weight: 1 },
  ])('rejects invalid imported rules before changing any table: %j', async (rule) => {
    const db = await database(), service = new BackupService(db)
    const before = await service.exportBackup()
    const incoming = { ...before, data: { ...before.data, scoringConfigurations: [{ ...config([]), rules: [rule] }] } }
    expect(() => validateBackupSnapshot(incoming)).toThrow()
    await expect(service.importBackup(incoming)).rejects.toThrow()
    expect((await service.exportBackup()).data).toEqual(before.data)
  })
  it('appends immutable versions, prevents retrospective saves, and restores defaults as a version', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T12:00:00'))
    const db = await database()
    const service = new ScoringConfigurationService(db)
    await service.saveConfiguration([{ habitId: 'english', weight: 2 }], today)
    const first = await service.getConfigurations()
    await service.saveConfiguration([{ habitId: 'english', weight: 3 }], today)
    await service.restoreDefaults(date('2026-12-11'))
    expect(await db.scoringConfigurations.get(first[0]!.id)).toEqual(first[0])
    expect(await db.scoringConfigurations.count()).toBe(3)
    expect(await db.habitEntries.count()).toBe(0)
    await expect(service.restoreDefaults(date('2026-12-09'))).rejects.toThrow('сегодняшней')
    const snapshot = await new BackupService(db).exportBackup()
    await new BackupService(db).importBackup(snapshot)
    expect(await new BackupService(db).exportBackup()).toEqual(snapshot)
  })
  it.each([1, 2, 3, 4])('imports legacy format %s with empty scoring history and current system data', async (version) => {
    const db = await database()
    const habits = createInitialHabits(stamp).filter((habit) => habit.order < 11).map((habit) => {
      const row: Record<string, unknown> = { ...habit }
      if (version < 4) { delete row.missingDataPolicy; delete row.booleanMode }
      if (version < 3) delete row.schedule
      if (version < 2) { delete row.category; delete row.quickActions; delete row.manualMode }
      return row
    })
    await new BackupService(db).importBackup({ app: 'zadachnik', formatVersion: version, exportedAt: stamp,
      data: { habits, habitEntries: [], tasks: [], goals: [], goalMilestones: [] } })
    expect(await db.habits.count()).toBe(24)
    expect(await db.scoringConfigurations.count()).toBe(0)
    expect(await db.habitEntries.count()).toBe(0)
  })
  it('rolls back all eight tables when scoring history cannot be imported', async () => {
    const db = await database(), service = new BackupService(db)
    const before = await service.exportBackup()
    const incoming = structuredClone(before)
    incoming.data.habits[0]!.name = 'Изменено'
    incoming.data.scoringConfigurations = [config([{ habitId: 'english', weight: 2 }])]
    vi.spyOn(db.scoringConfigurations, 'bulkAdd').mockRejectedValueOnce(new Error('disk failure'))
    await expect(service.importBackup(incoming)).rejects.toThrow('disk failure')
    expect((await service.exportBackup()).data).toEqual(before.data)
  })
  it('upgrades v9 without changing existing definitions or entries', async () => {
    const name = `scoring-legacy-${crypto.randomUUID()}`
    const legacy = new Dexie(name)
    legacy.version(9).stores({ habits: 'id,type,order', habitEntries: '[habitId+date],habitId,date,type', tasks: 'id,date,status,goalId', goals: 'id,status,deadline', goalMilestones: 'id,goalId,[goalId+order]' })
    await legacy.open()
    await legacy.table('habits').add(base)
    await legacy.table('habitEntries').add(entries[0]!)
    legacy.close()
    const current = new TaskTrackerDatabase(name); opened.push(current); await current.open()
    expect(current.verno).toBe(11)
    expect(await current.habits.toArray()).toEqual([base])
    expect(await current.habitEntries.toArray()).toEqual([entries[0]])
    expect(await current.scoringConfigurations.toArray()).toEqual([])
    current.close(); await current.open()
    expect(await current.habitEntries.count()).toBe(1)
  })
})
