import type { Goal, GoalMilestone } from './goal'
import type { Habit } from './habit'
import type { HabitEntry } from './habit-entry'
import type { Task } from './task'
import type { ScoringConfiguration } from './scoring'
import type { AppPreference, Desire } from './desire'
import type { AchievementProgress, AchievementUnlock } from './achievement'

/** Backup compatibility is independent of the IndexedDB schema version. */
export const BACKUP_FORMAT_VERSION = 7

export interface BackupData {
  habits: Habit[]
  habitEntries: HabitEntry[]
  tasks: Task[]
  goals: Goal[]
  goalMilestones: GoalMilestone[]
  scoringConfigurations: ScoringConfiguration[]
  desires: Desire[]
  preferences: AppPreference[]
  achievementUnlocks: AchievementUnlock[]
}

export interface BackupSnapshot {
  app: 'zadachnik'
  formatVersion: typeof BACKUP_FORMAT_VERSION
  exportedAt: string
  /** Derived at export. Only the historical unlocks in data are persisted. */
  achievementProgress: AchievementProgress[]
  data: BackupData
}
