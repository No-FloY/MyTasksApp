import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { TaskTrackerDatabase } from './database'
import { createInitialHabits } from './seed'

it('upgrades a populated native v100 database, preserving all six original stores and adding three empty ones', async () => {
  const name = `wishlist-upgrade-${crypto.randomUUID()}`
  const legacy = new Dexie(name)
  const current = new TaskTrackerDatabase(name)
  legacy.version(10).stores({
    habits: 'id,type,order', habitEntries: '[habitId+date],habitId,date,type', tasks: 'id,date,status,goalId',
    goals: 'id,status,deadline', goalMilestones: 'id,goalId,[goalId+order]', scoringConfigurations: 'id,effectiveFrom,createdAt',
  })
  const at = '2026-10-10T09:30:00.000Z'
  const stamps = { createdAt: at, updatedAt: at }
  const records = {
    habits: createInitialHabits(at).map((habit) => habit.id === 'english' ? { ...habit, name: 'Моя практика' } : habit),
    habitEntries: [{ habitId: 'english', date: '2026-10-10', type: 'boolean', status: 'success', note: 'Сохранить', ...stamps }],
    goals: [{ id: 'g', title: 'Цель', description: '', deadline: null, status: 'active', progressMode: 'auto', manualProgress: 0, archived: false, ...stamps }],
    tasks: [{ id: 't', title: 'Практика', description: '', date: '2026-10-10', time: null, priority: 'medium', status: 'active', completedAt: null, goalId: 'g', ...stamps }],
    goalMilestones: [{ id: 'm', goalId: 'g', title: 'Начать', order: 0, type: 'boolean', completed: true, ...stamps }],
    scoringConfigurations: [{ id: 'cfg', effectiveFrom: '2026-10-10', createdAt: at, rules: [{ habitId: 'english', weight: 2 }] }],
  }
  try {
    await legacy.open()
    expect(legacy.backendDB().version).toBe(100)
    for (const [table, rows] of Object.entries(records)) await legacy.table(table).bulkAdd(rows)
    const snapshot = await Promise.all(Object.keys(records).map((table) => legacy.table(table).toArray()))
    legacy.close()
    await current.open()
    expect(current.backendDB().version).toBe(120)
    current.close()
    await current.open()
    expect(await Promise.all(Object.keys(records).map((table) => current.table(table).toArray()))).toEqual(snapshot)
    expect(await current.desires.toArray()).toEqual([])
    expect(await current.preferences.toArray()).toEqual([])
    expect(await current.achievementUnlocks.toArray()).toEqual([])
  } finally {
    legacy.close()
    await current.delete()
  }
})
