import type { LocalDate } from '../lib/local-date'
import type { Habit } from '../models/habit'
import { isObservationalHabit } from '../models/habit-policy'
import { HABIT_WEIGHTS, type HabitScoringRule, type ScoringConfiguration } from '../models/scoring'

/** Ascending by effective date, then actual save instant (including timezone offsets). */
export function compareScoringConfigurations(a: ScoringConfiguration, b: ScoringConfiguration): number {
  return a.effectiveFrom.localeCompare(b.effectiveFrom)
    || Date.parse(a.createdAt) - Date.parse(b.createdAt)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/** Versions are immutable; the latest effective snapshot replaces the whole rule set. */
export function getScoringConfigurationForDate(configurations: readonly ScoringConfiguration[], date: LocalDate): ScoringConfiguration | undefined {
  let latest: ScoringConfiguration | undefined
  for (const candidate of configurations) {
    if (candidate.effectiveFrom <= date && (!latest || compareScoringConfigurations(candidate, latest) > 0)) latest = candidate
  }
  return latest
}

export function getHabitScoringRule(habit: Habit, configuration?: ScoringConfiguration): HabitScoringRule {
  // Observations and the unconfigured rating type can never affect performance scores.
  if (isObservationalHabit(habit) || habit.type === 'rating') return { habitId: habit.id, weight: 0 }
  return configuration?.rules.find((rule) => rule.habitId === habit.id) ?? { habitId: habit.id, weight: 1 }
}

/** Settings validation also returns detached values, never references to a live form. */
export function validateScoringRules(rules: readonly HabitScoringRule[], habits: readonly Habit[]): HabitScoringRule[] {
  if (!Array.isArray(rules)) throw new Error('Укажите правила оценки привычек.')
  const known = new Map(habits.map((habit) => [habit.id, habit]))
  const seen = new Set<string>()
  return rules.map((rule) => {
    if (!rule || typeof rule !== 'object' || typeof rule.habitId !== 'string' || seen.has(rule.habitId)) {
      throw new Error('Привычки в правилах оценки не должны повторяться.')
    }
    const habit = known.get(rule.habitId)
    if (!habit) throw new Error('Привычка из правил оценки не найдена.')
    seen.add(rule.habitId)
    if (!HABIT_WEIGHTS.includes(rule.weight)) throw new Error('Выберите допустимый приоритет привычки.')
    if ((isObservationalHabit(habit) || habit.type === 'rating') && (rule.weight !== 0 || rule.cap !== undefined)) {
      throw new Error('Наблюдаемые показатели и привычки без шкалы не участвуют в оценке.')
    }
    if (rule.cap !== undefined) {
      if (habit.schedule?.type === 'weekly' && habit.schedule.weekday === undefined) {
        throw new Error('Для дневного ограничения недельной цели нужен назначенный день.')
      }
      if (!rule.cap || typeof rule.cap !== 'object' || !Number.isFinite(rule.cap.maximum)
        || rule.cap.maximum < 0 || rule.cap.maximum > 100) throw new Error('Ограничение оценки должно быть от 0 до 100%.')
      if (rule.weight === 0) throw new Error('Исключённая из оценки привычка не может ограничивать её.')
      const expectedTrigger = habit.type === 'duration' ? 'worst-rating' : 'failure'
      if (rule.cap.trigger !== expectedTrigger) throw new Error('Выберите подходящее условие ограничения оценки.')
      return { habitId: rule.habitId, weight: rule.weight, cap: { maximum: rule.cap.maximum, trigger: rule.cap.trigger } }
    }
    return { habitId: rule.habitId, weight: rule.weight }
  })
}
