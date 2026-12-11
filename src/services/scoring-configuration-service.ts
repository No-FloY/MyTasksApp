import { db, type TaskTrackerDatabase } from '../db/database'
import { getLocalDate, isLocalDate, type LocalDate } from '../lib/local-date'
import type { HabitScoringRule, ScoringConfiguration } from '../models/scoring'
import { compareScoringConfigurations, validateScoringRules } from './scoring-configuration'

/** New rules start today or later; previous snapshots and all factual history stay intact. */
export class ScoringConfigurationService {
  constructor(private readonly database: TaskTrackerDatabase) {}

  async getConfigurations(): Promise<ScoringConfiguration[]> {
    return (await this.database.scoringConfigurations.toArray()).sort(compareScoringConfigurations)
  }

  async saveConfiguration(rules: readonly HabitScoringRule[], effectiveFrom: LocalDate): Promise<ScoringConfiguration> {
    if (!isLocalDate(effectiveFrom) || effectiveFrom < getLocalDate()) {
      throw new Error('Новые правила могут действовать только с сегодняшней или будущей даты.')
    }
    const database = this.database
    return database.transaction('rw', [database.habits, database.scoringConfigurations], async () => {
      const [habits, previous] = await Promise.all([database.habits.toArray(), database.scoringConfigurations.toArray()])
      const normalized = validateScoringRules(rules, habits)
      // An ordered timestamp disambiguates quick saves, including tabs sharing one clock tick.
      const latestTimestamp = previous.reduce((latest, item) => Math.max(latest, Date.parse(item.createdAt)), 0)
      const configuration: ScoringConfiguration = {
        id: crypto.randomUUID(), effectiveFrom,
        createdAt: new Date(Math.max(Date.now(), latestTimestamp + 1)).toISOString(), rules: normalized,
      }
      await database.scoringConfigurations.add(configuration)
      return configuration
    })
  }

  async restoreDefaults(effectiveFrom: LocalDate): Promise<ScoringConfiguration> {
    return this.saveConfiguration([], effectiveFrom)
  }
}

const scoringConfigurationService = new ScoringConfigurationService(db)
export const getScoringConfigurations = () => scoringConfigurationService.getConfigurations()
export const saveScoringConfiguration = (rules: readonly HabitScoringRule[], effectiveFrom: LocalDate) =>
  scoringConfigurationService.saveConfiguration(rules, effectiveFrom)
export const restoreDefaultScoringConfiguration = (effectiveFrom: LocalDate) => scoringConfigurationService.restoreDefaults(effectiveFrom)
