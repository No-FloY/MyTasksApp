import type { LocalDate } from '../lib/local-date'

export const HABIT_WEIGHTS = [0, 0.5, 1, 2, 3] as const
export type HabitWeight = typeof HABIT_WEIGHTS[number]
export type ScoreCapTrigger = 'failure' | 'worst-rating'

export interface HabitScoringRule {
  habitId: string
  weight: HabitWeight
  cap?: { maximum: number; trigger: ScoreCapTrigger }
}

/** Immutable dated snapshots. Before the first snapshot, legacy weights are all one. */
export interface ScoringConfiguration {
  id: string
  effectiveFrom: LocalDate
  createdAt: string
  rules: HabitScoringRule[]
}
