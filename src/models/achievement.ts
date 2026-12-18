import type { LocalDate } from '../lib/local-date'

/** Each level has its own persistent ID. Group labels are presentation only. */
export interface AchievementDefinition {
  id: string
  group: string
  title: string
  category: string
  description: string
  target: number
  icon: string
  rarity?: string
}

/** Recomputed from the surviving facts, independently of previous unlocks. */
export interface AchievementProgress {
  id: string
  current: number
  earnedOn: LocalDate | null
}

/** A goal's completion date, for instance, cannot be recovered from updatedAt. */
export interface AchievementUnlock {
  id: string
  earnedOn: LocalDate | null
  detectedOn: LocalDate
}
