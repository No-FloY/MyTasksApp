import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TaskTrackerDatabase } from '../../db/database'
import { createInitialHabits } from '../../db/seed'
import { getLocalDate } from '../../lib/local-date'
import { readAchievements, saveNewAchievements } from './unlocks'

describe('persisted achievement history', () => {
  const at = '2026-10-12T10:00:00.000Z'
  const date = getLocalDate(new Date(at))
  const today = getLocalDate(new Date('2026-10-13T10:00:00Z'))
  const entry = { habitId: 'gaming', type: 'duration' as const, minutes: 0, date, createdAt: at, updatedAt: at }
  let database: TaskTrackerDatabase

  beforeEach(async () => {
    database = new TaskTrackerDatabase('unlock-test-' + crypto.randomUUID())
    await database.open()
    await database.habits.bulkPut(createInitialHabits(at))
    await database.habitEntries.put(entry)
  })
  afterEach(async () => { await database.delete() })

  it('distinguishes the day of a past result from discovery and keeps it through a correction', async () => {
    const saved = await saveNewAchievements(database, today)
    const unlock = { id: 'no-gaming', earnedOn: date, detectedOn: today }
    expect(saved).toContainEqual(unlock)
    await database.habitEntries.put({ ...entry, minutes: 32 })
    database.close()
    await database.open()
    const corrected = await readAchievements(database, today)
    expect(corrected.progress.find(({ id }) => id === unlock.id)?.current).toBe(0)
    expect(corrected.unlocks).toContainEqual(unlock)
    await database.habitEntries.put(entry)
    expect(await saveNewAchievements(database, today)).toEqual([])
    expect(await database.achievementUnlocks.get(unlock.id)).toEqual(unlock)
  })

  it('only one concurrent window can announce the unlock', async () => {
    const other = new TaskTrackerDatabase(database.name)
    try {
      await other.open()
      const results = await Promise.all([saveNewAchievements(database, today), saveNewAchievements(other, today)])
      expect(results.flat().filter(({ id }) => id === 'no-gaming')).toHaveLength(1)
      expect(await database.achievementUnlocks.count()).toBe(results.flat().length)
      expect(await database.habitEntries.toArray()).toEqual([entry])
    } finally { other.close() }
  })

  it('re-reads changes between a live query and the transaction that grants an achievement', async () => {
    const candidate = await readAchievements(database, today)
    expect(candidate.progress.find(({ id }) => id === 'no-gaming')?.current).toBeGreaterThan(0)
    await database.habitEntries.delete([entry.habitId, entry.date])
    expect(await saveNewAchievements(database, today)).toEqual([])
    expect(await database.achievementUnlocks.count()).toBe(0)
  })
})
