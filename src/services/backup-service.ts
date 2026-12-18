import { db, type TaskTrackerDatabase } from '../db/database'
import { ensureCurrentSystemData } from '../db/system-data'
import { getLocalDate } from '../lib/local-date'
import { BACKUP_FORMAT_VERSION, type BackupSnapshot } from '../models/backup'
import { validateBackupSnapshot } from './backup-validation'
import { evaluateAchievements } from './achievements/evaluate'

export function parseBackupJson(text: string): BackupSnapshot {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('Файл не содержит корректный JSON. Выберите резервную копию приложения.')
  }
  return validateBackupSnapshot(value)
}

export function getBackupFilename(date: Date = new Date()): string {
  return `zadachnik-backup-${getLocalDate(date)}.json`
}

export class BackupService {
  private readonly database: TaskTrackerDatabase

  constructor(database: TaskTrackerDatabase) {
    this.database = database
  }

  async exportBackup(): Promise<BackupSnapshot> {
    const { habits, habitEntries, tasks, goals, goalMilestones, scoringConfigurations, desires, preferences, achievementUnlocks } = this.database
    const snapshot = await this.database.transaction('r', this.database.tables, async () => {
      const [habitRows, entryRows, taskRows, goalRows, milestoneRows, scoringRows, desireRows, preferenceRows, unlockRows] = await Promise.all([
        habits.toArray(), habitEntries.toArray(), tasks.toArray(), goals.toArray(), goalMilestones.toArray(), scoringConfigurations.toArray(),
        desires.toArray(), preferences.toArray(), achievementUnlocks.toArray(),
      ])
      return validateBackupSnapshot({
        app: 'zadachnik',
        formatVersion: BACKUP_FORMAT_VERSION,
        exportedAt: new Date().toISOString(),
        achievementProgress: [],
        data: { habits: habitRows, habitEntries: entryRows, tasks: taskRows, goals: goalRows, goalMilestones: milestoneRows,
          scoringConfigurations: scoringRows, desires: desireRows, preferences: preferenceRows, achievementUnlocks: unlockRows },
      })
    })
    // Derive progress only from the same validated snapshot, without extending
    // the IndexedDB transaction or creating any new historical unlocks.
    snapshot.achievementProgress = evaluateAchievements(snapshot.data, getLocalDate(new Date(snapshot.exportedAt)))
    return snapshot
  }

  async importBackup(value: unknown): Promise<void> {
    // Preview validation is not permission to write: revalidate at the service
    // boundary and detach the snapshot so callers cannot mutate pending writes.
    const { data } = validateBackupSnapshot(value)
    const { habits, habitEntries, tasks, goals, goalMilestones, scoringConfigurations, desires, preferences, achievementUnlocks } = this.database
    const stores = [habits, habitEntries, tasks, goals, goalMilestones, scoringConfigurations, desires, preferences, achievementUnlocks]
    await this.database.transaction('rw', stores, async () => {
      await Promise.all(stores.map((store) => store.clear()))
      await habits.bulkAdd(data.habits)
      await habitEntries.bulkAdd(data.habitEntries)
      await tasks.bulkAdd(data.tasks)
      await goals.bulkAdd(data.goals)
      await goalMilestones.bulkAdd(data.goalMilestones)
      await scoringConfigurations.bulkAdd(data.scoringConfigurations)
      await desires.bulkAdd(data.desires)
      await preferences.bulkAdd(data.preferences)
      await achievementUnlocks.bulkAdd(data.achievementUnlocks)
      // Import restores user facts, then brings system configuration up to date.
      // Sharing this transaction also rolls back replacement if backfill fails.
      await ensureCurrentSystemData(habits)
    })
  }
}

const service = new BackupService(db)
export const exportBackup = () => service.exportBackup()
export const importBackup = (snapshot: unknown) => service.importBackup(snapshot)
