import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { getLocalDate } from '../lib/local-date'
import type { BackupData } from '../models/backup'
import { saveNewAchievements } from '../services/achievements/unlocks'
import { initializeDatabase, TaskTrackerDatabase } from './database'
import { createInitialHabits } from './seed'

it('preserves all eight v11 stores and grants historical achievements only once after upgrading to v12', async () => {
  const name = `achievement-upgrade-${crypto.randomUUID()}`
  const legacy = new Dexie(name)
  const current = new TaskTrackerDatabase(name)
  legacy.version(11).stores({
    habits: 'id,type,order', habitEntries: '[habitId+date],habitId,date,type', tasks: 'id,date,status,goalId',
    goals: 'id,status,deadline', goalMilestones: 'id,goalId,[goalId+order]', scoringConfigurations: 'id,effectiveFrom,createdAt',
    desires: 'id,category,status,createdDate', preferences: 'id',
  })
  const at = new Date(2026, 9, 10, 12).toISOString()
  const stamps = { createdAt: at, updatedAt: at }
  const date = getLocalDate(new Date(at))
  const earnedOn = getLocalDate(new Date(2026, 9, 11))
  const detectedOn = getLocalDate(new Date(2026, 9, 15))
  const records: Omit<BackupData, 'achievementUnlocks'> = {
    habits: createInitialHabits(at).map(habit => habit.id === 'push-ups' ? { ...habit, name: 'Моя тренировка' } : habit),
    habitEntries: [
      { habitId: 'push-ups', date, type: 'amount', value: 70, note: 'Сохранить', ...stamps },
      { habitId: 'push-ups', date: earnedOn, type: 'amount', value: 30, ...stamps },
      { habitId: 'english', date, type: 'boolean', status: 'success', ...stamps },
    ],
    goals: [{ id: 'g', title: 'Цель', description: '', deadline: null, status: 'active', progressMode: 'auto', manualProgress: 0, archived: false, ...stamps }],
    tasks: [{ id: 't', title: 'Практика', description: '', date, time: null, priority: 'medium', status: 'active', completedAt: null, goalId: 'g', ...stamps }],
    goalMilestones: [{ id: 'm', goalId: 'g', title: 'Начать', order: 0, type: 'boolean', completed: true, ...stamps }],
    scoringConfigurations: [{ id: 'cfg', effectiveFrom: date, createdAt: at, rules: [{ habitId: 'english', weight: 2 }] }],
    desires: [{ id: 'item', title: 'Путешествие', category: 'dream', originalCategory: 'dream', status: 'active',
      description: '', reason: '', url: '', notes: '', group: '', estimatedPrice: 8900, actualPrice: null,
      currency: 'RUB', priority: 'medium', deadline: null, createdDate: date, ...stamps, history: [{ type: 'created', date, at }] }],
    preferences: [{ id: 'wishlist', coolingDays: 14 }],
  }
  const snapshot = (db: Dexie) => Promise.all(Object.keys(records).map(table => db.table(table).toArray()))
  try {
    await legacy.open()
    expect(legacy.backendDB().version).toBe(110)
    for (const [table, rows] of Object.entries(records)) await legacy.table(table).bulkAdd(rows)
    const before = await snapshot(legacy)
    legacy.close()

    await initializeDatabase(current)
    expect(current.backendDB().version).toBe(120)
    expect(current.achievementUnlocks.schema.primKey.keyPath).toBe('id')
    expect(await current.achievementUnlocks.toArray()).toEqual([])
    expect(await snapshot(current)).toEqual(before)
    const award = { id: 'push-ups-100', earnedOn, detectedOn }
    expect(await saveNewAchievements(current, detectedOn)).toEqual([award])

    current.close()
    await initializeDatabase(current)
    expect(await saveNewAchievements(current, getLocalDate(new Date(2026, 9, 16)))).toEqual([])
    expect(await current.achievementUnlocks.toArray()).toEqual([award])
    expect(await snapshot(current)).toEqual(before)
  } finally {
    legacy.close()
    await current.delete()
  }
})
