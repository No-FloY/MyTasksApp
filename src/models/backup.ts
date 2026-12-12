import type { Goal, GoalMilestone } from './goal'
import type { Habit } from './habit'
import type { HabitEntry } from './habit-entry'
import type { Task } from './task'
import type { ScoringConfiguration } from './scoring'
import type { AppPreference, Desire } from './desire'

/** Backup compatibility is independent of the IndexedDB schema version. */
export const BACKUP_FORMAT_VERSION = 6

export interface BackupData {
  habits: Habit[]
  habitEntries: HabitEntry[]
  tasks: Task[]
  goals: Goal[]
  goalMilestones: GoalMilestone[]
  scoringConfigurations: ScoringConfiguration[]
  desires: Desire[]
  preferences: AppPreference[]
}

export interface BackupSnapshot {
  app: 'zadachnik'
  formatVersion: typeof BACKUP_FORMAT_VERSION
  exportedAt: string
  data: BackupData
}
