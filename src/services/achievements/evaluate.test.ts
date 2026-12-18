import { describe, expect, it } from 'vitest'
import { createInitialHabits } from '../../db/seed'
import { getLocalDate } from '../../lib/local-date'
import type { Desire, DesireEvent } from '../../models/desire'
import type { BooleanHabitStatus, HabitEntry } from '../../models/habit-entry'
import type { Task } from '../../models/task'
import { projectDesireHistory } from '../desire-validation'
import { achievements } from './catalog'
import { evaluateAchievements } from './evaluate'

type Facts = Parameters<typeof evaluateAchievements>[0]

// 1 = January 1st, 5 = Monday, 32 = February 1st. Use local calendar arithmetic.
const day = (n: number) => getLocalDate(new Date(2026, 0, n, 12))
const at = (n: number) => new Date(2026, 0, n, 12).toISOString()
const range = (start: number, count: number) => Array.from({ length: count }, (_, i) => start + i)
const entry = (habitId: string, n: number) => ({ habitId, date: day(n), createdAt: at(n), updatedAt: at(n) })
const mark = (id: string, n: number, status: BooleanHabitStatus = 'success'): HabitEntry =>
  ({ ...entry(id, n), type: 'boolean', status })
const amount = (id: string, n: number, value: number): HabitEntry => ({ ...entry(id, n), type: 'amount', value })
const duration = (id: string, n: number, minutes: number): HabitEntry => ({ ...entry(id, n), type: 'duration', minutes })

function facts(ids: string[] = [], habitEntries: HabitEntry[] = []): Facts {
  const habits = createInitialHabits(at(1)).filter(habit => ids.includes(habit.id))
  return { habits, habitEntries, tasks: [], goals: [], desires: [], scoringConfigurations: [] }
}

function results(data: Facts, today: number) {
  const rows = new Map(evaluateAchievements(data, day(today)).map(row => [row.id, row]))
  return (id: string) => {
    const row = rows.get(id)
    if (!row) throw new Error('Missing achievement ' + id)
    return row
  }
}

describe('achievement history and evidence', () => {
  it('returns one progress record per unique level, including when the database is empty', () => {
    const rows = evaluateAchievements(facts(), day(1))
    expect(new Set(achievements.map(item => item.category)).size).toBe(8)
    expect(new Set(achievements.map(item => item.id)).size).toBe(achievements.length)
    expect(rows.map(item => item.id).sort()).toEqual(achievements.map(item => item.id).sort())
    expect(rows.every(row => row.current === 0 && row.earnedOn === null)).toBe(true)
  })

  it('does not reward an untouched database, even after a month of automatic results', () => {
    const rows = evaluateAchievements({ ...facts(), habits: createInitialHabits(at(1)) }, day(33))
    for (const { id, target } of achievements) {
      const progress = rows.find(row => row.id === id)!
      expect(progress.current, id).toBeLessThan(target)
      expect(progress.earnedOn, id).toBeNull()
    }
  })

  it('requires explicit results for a full day, counts distinct recorded days and skips future entries', () => {
    const data = facts(['english', 'reading', 'coffee'], [
      mark('english', 1), mark('english', 2, 'no-data'), mark('reading', 3), mark('english', 3),
      mark('english', 4, 'failure'), mark('reading', 5), mark('english', 6), mark('reading', 6),
    ])
    const get = results(data, 5)
    expect(get('full-day').earnedOn).toBe(day(3))
    expect(get('tracking-3')).toMatchObject({ current: 3, earnedOn: day(5) })
    expect(get('marathon').current).toBe(4)
    expect(get('english-30').current).toBe(2)
    expect(get('reading-30').current).toBe(2)
  })

  it('ignores future weekly marks stored under a Monday key', () => {
    const data = facts(['english', 'reading'], [mark('english', 5), { ...mark('reading', 5), createdAt: at(7), updatedAt: at(7) }])
    data.habits.find(habit => habit.id === 'reading')!.schedule = { type: 'weekly', weekday: 1 }
    expect(results(data, 6)('full-day').earnedOn).toBeNull()
    expect(results(data, 7)('full-day').earnedOn).toBe(day(5))
  })

  it('does not count tomorrow in the current week, or award a full day with an inferred result', () => {
    const data = facts(['english', 'reading'], [mark('english', 5), mark('english', 8), mark('reading', 8)])
    const before = results(data, 7)
    expect(before('full-day')).toMatchObject({ current: 0, earnedOn: null })
    expect(before('marathon').current).toBe(1)
    expect(results(data, 8)('full-day').earnedOn).toBe(day(8))
  })

  it('uses stable IDs, ignores input order, retains the first dates and leaves the source untouched', () => {
    const data = facts(['reading'], range(1, 366).map(n => mark('reading', n)).reverse())
    data.habits[0]!.name = 'Моя книга'
    const original = structuredClone(data)
    const get = results(data, 365)
    for (const level of [7, 30, 100, 365]) {
      expect(get('streak-' + level).earnedOn).toBe(day(level))
    }
    expect(get('reading-30').earnedOn).toBe(day(30))
    expect(get('reading-100').earnedOn).toBe(day(100))
    expect(get('marathon').earnedOn).toBe(day(100))
    expect(get('reading-100').current).toBe(365)
    expect(data).toEqual(original)
  })

  it('distinguishes total English days from the longest consecutive run, including old completed runs', () => {
    const data = facts(['english'], [...range(1, 14), ...range(16, 30)].map(n => mark('english', n)))
    expect(results(data, 31)('english-30').earnedOn).toBe(day(31))
    expect(results(data, 31)('english-streak')).toMatchObject({ current: 16, earnedOn: null })
    data.habits[0]!.archivedAt = at(46)
    expect(results(data, 50)('english-streak').earnedOn).toBe(day(45))
  })

  it('does not promote a neutral observation, an unscored habit or combined successes to a single streak', () => {
    const data = facts(['coffee', 'reading', 'english'], range(1, 7).flatMap(n => [
      mark('coffee', n), mark('reading', n), mark('english', n, n === 4 ? 'failure' : 'success'),
    ]))
    data.scoringConfigurations = [{ id: 'zero', effectiveFrom: day(1), createdAt: at(1), rules: [{ habitId: 'reading', weight: 0 }] }]
    expect(results(data, 8)('streak-7')).toMatchObject({ current: 3, earnedOn: null })
    data.scoringConfigurations[0]!.effectiveFrom = day(8)
    expect(results(data, 8)('streak-7').earnedOn).toBe(day(7))
  })

  it('counts planned occurrences across weekends and stops at a missing scheduled result', () => {
    const data = facts(['reading'], [5, 6, 7, 8, 9, 12, 13].map(n => mark('reading', n)))
    data.habits[0]!.schedule = { type: 'weekdays', days: [1, 2, 3, 4, 5] }
    expect(results(data, 14)('streak-7').earnedOn).toBe(day(13))
    data.habitEntries.splice(3, 1)
    expect(results(data, 14)('streak-7').earnedOn).toBeNull()
  })
})

describe('exercise and food milestones', () => {
  it('replays 1,600 repetitions and dates every cumulative level at the first crossing of its threshold', () => {
    const data = facts(['push-ups'], range(1, 100).map(n => amount('push-ups', n, 100)).reverse())
    const first = results(data, 16)
    expect(first('exercise').earnedOn).toBe(day(1))
    expect(first('push-ups-day').earnedOn).toBe(day(1))
    expect(first('push-ups-1000').earnedOn).toBe(day(10))
    expect(first('push-ups-5000')).toMatchObject({ current: 1600, earnedOn: null })
    const all = results(data, 101)
    for (const count of [100, 1000, 5000, 10000]) {
      expect(all('push-ups-' + count).earnedOn).toBe(day(count / 100))
    }
  })

  it('does not turn cumulative repetitions or a missed day into a daily target', () => {
    const data = facts(['push-ups', 'pull-ups', 'abs'], [
      amount('push-ups', 1, 60), amount('push-ups', 3, 40), amount('pull-ups', 3, 14),
      amount('abs', 4, 100), amount('pull-ups', 5, 15),
    ])
    const get = results(data, 6)
    expect(get('push-ups-100').earnedOn).toBe(day(3))
    expect(get('push-ups-day')).toMatchObject({ current: 60, earnedOn: null })
    expect(get('exercise').earnedOn).toBe(day(4))
    expect(get('pull-ups').earnedOn).toBe(day(5))
  })

  it('recomputes the actual current total after a correction, including a real zero', () => {
    const data = facts(['push-ups'], [amount('push-ups', 1, 60), amount('push-ups', 2, 40)])
    expect(results(data, 3)('push-ups-100').earnedOn).toBe(day(2))
    data.habitEntries[0] = amount('push-ups', 1, 0)
    const get = results(data, 3)
    expect(get('push-ups-100')).toMatchObject({ current: 40, earnedOn: null })
    expect(get('marathon').current).toBe(2)
  })

  it('separates calendar months for workouts and keeps lifetime walks across the same boundary', () => {
    const data = facts(['workout', 'walk-10km'], range(22, 30).flatMap(n => [mark('workout', n), mark('walk-10km', n)]))
    expect(results(data, 41)('workout-20')).toMatchObject({ current: 10, earnedOn: null })
    const get = results(data, 52)
    expect(get('workout-20').earnedOn).toBe(day(51))
    expect(get('walk-30').earnedOn).toBe(day(51))
  })

  it('counts complete meal days, interrupts runs at an incomplete day and checks the configured water target', () => {
    const data = facts(['breakfast', 'lunch', 'dinner', 'water'], range(1, 32).flatMap(n => [
      mark('breakfast', n), mark('lunch', n), mark('dinner', n, n === 1 ? 'no-data' : n === 4 ? 'failure' : 'success'),
      amount('water', n, n === 5 ? 2399 : 2400),
    ]))
    const water = data.habits.find(habit => habit.id === 'water')
    if (water?.type !== 'amount') throw new Error('Expected water')
    water.target = 2400
    const get = results(data, 32)
    expect(get('meals-1').earnedOn).toBe(day(2))
    expect(get('meals-streak').earnedOn).toBe(day(11))
    expect(get('meals-30').earnedOn).toBe(day(32))
    expect(get('water-7').earnedOn).toBe(day(12))
  })

  it.each(['no-sweets', 'no-alcohol'])('requires evidence, honours policy, archive and explicit no-data for %s', id => {
    const data = facts([id], [mark(id, 1)])
    const key = id + '-30'
    expect(results(data, 30)(key).earnedOn).toBeNull()
    expect(results(data, 31)(key).earnedOn).toBe(day(30))
    data.habits[0]!.archivedAt = at(30)
    expect(results(data, 35)(key).earnedOn).toBeNull()
    data.habits[0]!.archivedAt = null
    data.habitEntries.push(mark(id, 10, 'no-data'))
    expect(results(data, 31)(key).earnedOn).toBeNull()
    data.habits[0]!.missingDataPolicy = 'manual'
    expect(results(data, 31)(key).current).toBe(1)
  })
})

describe('screen time', () => {
  it('requires a recorded zero for a day without games, not a missing value or a future entry', () => {
    const data = facts(['gaming'], [duration('gaming', 1, 1), duration('gaming', 3, 0)])
    expect(results(data, 2)('no-gaming')).toMatchObject({ current: 0, earnedOn: null })
    expect(results(data, 3)('no-gaming').earnedOn).toBe(day(3))
  })

  it('stops at a neutral gaming rating and counts only paired positive days for digital balance', () => {
    const data = facts(['gaming', 'social-media'], range(1, 32).flatMap(n => [
      duration('gaming', n, n === 4 ? 241 : 240), duration('social-media', n, n === 7 ? 91 : 90),
    ]))
    const get = results(data, 32)
    expect(get('gaming-7').earnedOn).toBe(day(11))
    expect(get('digital-30').earnedOn).toBe(day(32))
  })
})

describe('tasks and goals', () => {
  const task = (n: number): Task => ({
    id: 'task-' + n, title: 'Задача', description: '', date: day(n), time: '12:00', priority: 'medium',
    status: 'completed', createdAt: at(1), updatedAt: at(n), completedAt: at(n),
  })

  it('dates each task level by on-time completion, including the exact deadline', () => {
    const data = facts()
    data.tasks = range(1, 100).map(task).reverse()
    expect(results(data, 99)('tasks-100')).toMatchObject({ current: 99, earnedOn: null })
    const get = results(data, 100)
    for (const n of [1, 10, 100]) expect(get('tasks-' + n).earnedOn).toBe(day(n))
  })

  it('excludes late, legacy, cancelled and future completions, and uses the local end of an untimed day', () => {
    const data = facts()
    const late = new Date(Date.parse(at(1)) + 1).toISOString()
    const end = new Date(2026, 0, 5, 23, 59, 59, 999).toISOString()
    data.tasks = [
      { ...task(1), completedAt: late, updatedAt: late },
      { ...task(2), completedAt: null },
      { ...task(3), status: 'cancelled', completedAt: null },
      { ...task(4), date: day(7) },
      { ...task(5), time: null, completedAt: end, updatedAt: end },
      task(6),
    ]
    expect(results(data, 5)('tasks-1')).toMatchObject({ current: 2, earnedOn: day(4) })
  })

  it('counts completed goals including archived ones without inventing a completion date from an edit', () => {
    const data = facts()
    data.goals = range(1, 12).map(n => ({
      id: 'goal-' + n, title: 'Цель', description: '', deadline: null, progressMode: 'manual',
      status: n === 1 ? 'active' : n === 2 ? 'failed' : 'completed', manualProgress: 100,
      archived: n === 3, createdAt: at(1), updatedAt: at(n),
    }))
    expect(results(data, 2)('goals-1').current).toBe(0)
    expect(results(data, 3)('goals-1')).toMatchObject({ current: 1, earnedOn: null })
    expect(results(data, 12)('goals-10')).toMatchObject({ current: 10, earnedOn: null })
  })
})

describe('purchase decisions', () => {
  const event = (n: number) => ({ date: day(n), at: at(n) })
  function desire(id: string, history: DesireEvent[], originalCategory: Desire['originalCategory'] = 'want'): Desire {
    return {
      id, title: 'Вещь', description: '', reason: '', url: '', notes: '', originalCategory,
      estimatedPrice: null, currency: 'RUB', priority: 'medium', group: '', deadline: null,
      createdAt: history[0]!.at, createdDate: history[0]!.date, updatedAt: history.at(-1)!.at,
      history, ...projectDesireHistory(originalCategory, history),
    }
  }

  it('stops interrupted periods, then uses the cooling duration captured on restoration even after promotion', () => {
    const data = facts()
    data.desires = [desire('restored', [
      { ...event(1), type: 'created', coolingDays: 3 },
      { ...event(2), type: 'cancelled' },
      { ...event(4), type: 'restored', coolingDays: 7 },
      { ...event(12), type: 'promoted' },
      { ...event(13), type: 'purchased' },
    ])]
    expect(results(data, 10)('cooling')).toMatchObject({ current: 0, earnedOn: null })
    expect(results(data, 11)('cooling').earnedOn).toBe(day(11))
    expect(results(data, 14)('cooling').earnedOn).toBe(day(11))
    expect(results(data, 14)('cancelled-1').earnedOn).toBe(day(2))
  })

  it('does not reward buying early or cancelling a dream', () => {
    const data = facts()
    data.desires = [
      desire('bought', [{ ...event(1), type: 'created', coolingDays: 7 }, { ...event(2), type: 'purchased' }]),
      desire('dream', [{ ...event(1), type: 'created' }, { ...event(2), type: 'cancelled' }], 'dream'),
    ]
    const get = results(data, 30)
    expect(get('cooling').current).toBe(0)
    expect(get('cancelled-1').current).toBe(0)
  })

  it('counts distinct wants in first-cancellation order and ignores future events and repeated decisions', () => {
    const data = facts()
    data.desires = range(1, 30).map(n => desire('want-' + n, [
      { ...event(n), type: 'created', coolingDays: 3 }, { ...event(n + 1), type: 'cancelled' },
      { ...event(n + 2), type: 'restored', coolingDays: 3 }, { ...event(n + 3), type: 'cancelled' },
    ])).reverse()
    expect(results(data, 10)('cancelled-10')).toMatchObject({ current: 9, earnedOn: null })
    const get = results(data, 35)
    for (const n of [1, 10, 30]) expect(get('cancelled-' + n).earnedOn).toBe(day(n + 1))
    expect(get('cancelled-30').current).toBe(30)
    expect(get('cooling').current).toBe(0)
  })
})

describe('stability and score coverage', () => {
  it('waits for completed days and ISO weeks and counts nonconsecutive high scores', () => {
    const data = facts(['breakfast'], [5, 6, 7, 8, 9, 10, 12].map(n => mark('breakfast', n)))
    expect(results(data, 11)('week-80').earnedOn).toBeNull()
    expect(results(data, 12)('week-80')).toMatchObject({ current: 100, earnedOn: day(11) })
    expect(results(data, 12)('high-7')).toMatchObject({ current: 6, earnedOn: null })
    expect(results(data, 13)('high-7').earnedOn).toBe(day(12))
  })

  it('requires 50% coverage and four different days of personal records in the same week', () => {
    const data = facts(['breakfast', 'lunch', 'dinner'], range(5, 7).map(n => mark('breakfast', n)))
    expect(results(data, 12)('high-7').current).toBe(0)
    data.habitEntries.push(...range(5, 3).map(n => mark('lunch', n)))
    expect(results(data, 12)('week-80').earnedOn).toBeNull()
    data.habitEntries.push(mark('lunch', 8))
    expect(results(data, 12)('week-80').earnedOn).toBe(day(11))
  })

  it('includes a weekly goal exactly once in WeeklyScore and never turns it into seven daily entries', () => {
    const data = facts(['breakfast', 'cleaning'], [...range(5, 7).map(n => mark('breakfast', n)), mark('cleaning', 5, 'failure')])
    const get = results(data, 12)
    expect(get('week-80')).toMatchObject({ current: 50, earnedOn: null })
    expect(get('high-7').earnedOn).toBe(day(11))
    expect(results(facts(['cleaning'], [mark('cleaning', 5)]), 12)('marathon').current).toBe(1)
  })

  it('uses the historical score caps on high days and weeks', () => {
    const data = facts(['breakfast', 'lunch', 'dinner'], range(5, 7).flatMap(n => [
      mark('breakfast', n, 'failure'), mark('lunch', n), mark('dinner', n),
    ]))
    data.scoringConfigurations = [
      { id: 'cap', effectiveFrom: day(5), createdAt: at(5), rules: [
        { habitId: 'breakfast', weight: 0.5, cap: { trigger: 'failure', maximum: 60 } },
        { habitId: 'lunch', weight: 3 }, { habitId: 'dinner', weight: 3 },
      ] },
      { id: 'uncapped', effectiveFrom: day(12), createdAt: at(12), rules: [] },
    ]
    const get = results(data, 13)
    expect(get('high-7').current).toBe(0)
    expect(get('week-80').current).toBeCloseTo(60)
    expect(get('week-80').earnedOn).toBeNull()
  })

  it('waits for a full calendar month with enough days and does not round up the threshold', () => {
    const data = facts(['water'], range(1, 15).map(n => amount('water', n, 1600)))
    expect(results(data, 32)('month-80').earnedOn).toBeNull()
    data.habitEntries.push(amount('water', 16, 1599))
    expect(results(data, 32)('month-80').earnedOn).toBeNull()
    data.habitEntries[15] = amount('water', 16, 1600)
    expect(results(data, 31)('month-80').earnedOn).toBeNull()
    expect(results(data, 32)('month-80')).toMatchObject({ current: 80, earnedOn: day(31) })
  })
})
