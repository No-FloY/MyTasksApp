import { isLocalDate, type LocalDate } from '../lib/local-date'
import { enrichLegacyHabit } from '../db/habit-backfill'
import { BACKUP_FORMAT_VERSION, type BackupSnapshot } from '../models/backup'
import type { AchievementProgress, AchievementUnlock } from '../models/achievement'
import { achievements } from './achievements/catalog'
import type { DurationRatingRange } from '../models/duration-rating'
import type { Goal, GoalMilestone } from '../models/goal'
import type { Habit } from '../models/habit'
import { BOOLEAN_HABIT_MODES, MISSING_DATA_POLICIES } from '../models/habit-policy'
import { validateScoringRules } from './scoring-configuration'
import { validateDesire, validatePreference } from './desire-validation'
import type { HabitSchedule } from '../models/habit-schedule'
import { getHabitCategory, HABIT_CATEGORIES } from '../models/habit-category'
import type { HabitEntry } from '../models/habit-entry'
import type { Task } from '../models/task'
import { HABIT_WEIGHTS, type HabitScoringRule, type ScoringConfiguration } from '../models/scoring'
import { validateRatingRanges } from './duration-service'
import { MAX_GOAL_DESCRIPTION_LENGTH, MAX_GOAL_TITLE_LENGTH, MAX_MILESTONE_TITLE_LENGTH } from './goal-service'
import { MAX_HABIT_NOTE_LENGTH } from './habit-note-service'
import { MAX_TASK_DESCRIPTION_LENGTH, MAX_TASK_TITLE_LENGTH } from './task-service'
import { getHabitEntryDate } from './habit-schedule'

function invalid(path: string, reason: string): never {
  throw new Error(`Некорректная резервная копия: ${path} — ${reason}.`)
}

function object(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    return invalid(path, 'ожидается объект')
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) invalid(`${path}.${key}`, 'неподдерживаемое поле')
  }
  return value as Record<string, unknown>
}

function text(value: unknown, path: string, required = false, maxLength = Infinity): string {
  if (typeof value !== 'string') return invalid(path, 'ожидается текст')
  if (required && !value.trim()) return invalid(path, 'значение не должно быть пустым')
  if (value.trim().length > maxLength) return invalid(path, `не более ${maxLength} символов`)
  return value
}

function numeric(value: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return invalid(path, 'число вне допустимого диапазона')
  }
  return value
}

function unsignedInteger(value: unknown, path: string, max = Number.MAX_SAFE_INTEGER): number {
  const result = numeric(value, path, 0, max)
  if (!Number.isSafeInteger(result)) return invalid(path, 'ожидается безопасное целое число')
  return result
}

function positiveAmount(value: unknown, path: string): number {
  const result = numeric(value, path, 0, Number.MAX_SAFE_INTEGER)
  if (result === 0) return invalid(path, 'значение должно быть больше нуля')
  return result
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') return invalid(path, 'ожидается логическое значение')
  return value
}

function oneOf<T extends string>(value: unknown, path: string, values: readonly T[]): T {
  const result = values.find((candidate) => candidate === value)
  if (result === undefined) return invalid(path, 'неподдерживаемое значение')
  return result
}

function calendarDate(value: unknown, path: string): LocalDate {
  if (typeof value !== 'string' || !isLocalDate(value)) return invalid(path, 'некорректная календарная дата')
  return value
}

function timestamp(value: unknown, path: string): string {
  // Requiring a timezone avoids interpreting timestamps differently across devices.
  // Validate the calendar component separately: Date.parse accepts February 30.
  if (typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
    || !isLocalDate(value.slice(0, 10)) || !Number.isFinite(Date.parse(value))) {
    return invalid(path, 'ожидается корректная дата ISO с часовым поясом')
  }
  return value
}

function times(row: Record<string, unknown>, path: string) {
  return {
    createdAt: timestamp(row.createdAt, `${path}.createdAt`),
    updatedAt: timestamp(row.updatedAt, `${path}.updatedAt`),
  }
}

function rows<T>(value: unknown, path: string, parse: (item: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) return invalid(path, 'ожидается массив')
  return Array.from(value, (item, index) => parse(item, `${path}[${index}]`))
}

function ratingRange(value: unknown, path: string): DurationRatingRange {
  const row = object(value, path, ['id', 'label', 'emoji', 'minMinutes', 'maxMinutes'])
  return {
    id: text(row.id, `${path}.id`, true),
    label: text(row.label, `${path}.label`, true),
    emoji: text(row.emoji, `${path}.emoji`, true),
    minMinutes: unsignedInteger(row.minMinutes, `${path}.minMinutes`),
    maxMinutes: row.maxMinutes === null ? null : unsignedInteger(row.maxMinutes, `${path}.maxMinutes`),
  }
}

function schedule(value: unknown, path: string): HabitSchedule {
  const row = object(value, path, ['type', 'days', 'weekday'])
  const type = oneOf(row.type, `${path}.type`, ['daily', 'weekdays', 'weekly'])
  object(value, path, ['type', ...(type === 'weekdays' ? ['days'] : type === 'weekly' ? ['weekday'] : [])])
  const weekday = (value: unknown, valuePath: string) => {
    const day = unsignedInteger(value, valuePath, 7)
    if (day === 0) invalid(valuePath, 'день недели должен быть от 1 до 7')
    return day
  }
  if (type === 'daily') return { type }
  if (type === 'weekly') {
    return { type, ...(Object.hasOwn(row, 'weekday') ? { weekday: weekday(row.weekday, `${path}.weekday`) } : {}) }
  }
  const days = rows(row.days, `${path}.days`, weekday)
  if (days.length === 0 || new Set(days).size !== days.length) invalid(`${path}.days`, 'нужен непустой список неповторяющихся дней недели')
  return { type, days }
}

function habit(value: unknown, path: string, formatVersion: number): Habit {
  const baseKeys = ['id', 'name', 'description', 'order', 'createdAt', 'updatedAt', 'archivedAt', 'type', ...(formatVersion >= 2 ? ['category'] : []), ...(formatVersion >= 3 ? ['schedule'] : []), ...(formatVersion >= 4 ? ['missingDataPolicy'] : [])]
  const booleanKeys = formatVersion >= 4 ? ['booleanMode'] : []
  const amountKeys = ['unit', 'target', ...(formatVersion >= 2 ? ['quickActions', 'manualMode'] : [])]
  const row = object(value, path, [...baseKeys, ...amountKeys, ...booleanKeys, 'ratingRanges'])
  const type = oneOf(row.type, `${path}.type`, ['boolean', 'amount', 'duration', 'rating'])
  object(value, path, [...baseKeys, ...(type === 'amount' ? amountKeys : type === 'duration' ? ['unit', 'ratingRanges'] : type === 'boolean' ? booleanKeys : [])])
  const id = text(row.id, `${path}.id`, true)
  const base = {
    id,
    category: formatVersion === 1 ? getHabitCategory(id) : oneOf(row.category, `${path}.category`, HABIT_CATEGORIES.map((category) => category.id)),
    name: text(row.name, `${path}.name`, true),
    description: text(row.description, `${path}.description`),
    order: unsignedInteger(row.order, `${path}.order`),
    ...times(row, path),
    archivedAt: row.archivedAt === null ? null : timestamp(row.archivedAt, `${path}.archivedAt`),
    ...(Object.hasOwn(row, 'schedule') ? { schedule: schedule(row.schedule, `${path}.schedule`) } : {}),
    ...(Object.hasOwn(row, 'missingDataPolicy') ? { missingDataPolicy: oneOf(row.missingDataPolicy, `${path}.missingDataPolicy`, MISSING_DATA_POLICIES) } : {}),
  }
  if (type === 'amount') {
    const target = unsignedInteger(row.target, `${path}.target`)
    if (target === 0) invalid(`${path}.target`, 'значение должно быть больше нуля')
    const fields = { ...base, type, unit: text(row.unit, `${path}.unit`, true), target }
    // Preview converts imported definitions only. System backfill runs atomically
    // after confirmed replacement, never while parsing the selected file.
    if (formatVersion === 1) return enrichLegacyHabit(fields)
    const quickActions = rows(row.quickActions, `${path}.quickActions`, (item, itemPath) => {
      const delta = unsignedInteger(item, itemPath)
      if (delta === 0) invalid(itemPath, 'быстрое добавление должно быть больше нуля')
      return delta
    })
    if (new Set(quickActions).size !== quickActions.length) invalid(`${path}.quickActions`, 'быстрые действия не должны повторяться')
    return { ...fields, quickActions, manualMode: oneOf(row.manualMode, `${path}.manualMode`, ['add', 'total']) }
  }
  if (type === 'duration') {
    const ratingRanges = rows(row.ratingRanges, `${path}.ratingRanges`, ratingRange)
    try {
      validateRatingRanges(ratingRanges)
    } catch {
      invalid(`${path}.ratingRanges`, 'диапазоны должны покрывать время с нуля без пропусков и пересечений, с открытым последним диапазоном')
    }
    return { ...base, type, unit: oneOf(row.unit, `${path}.unit`, ['minutes']), ratingRanges }
  }
  return type === 'boolean' ? { ...base, type,
    ...(Object.hasOwn(row, 'booleanMode') ? { booleanMode: oneOf(row.booleanMode, `${path}.booleanMode`, BOOLEAN_HABIT_MODES) } : {}),
  } : { ...base, type }
}

function habitEntry(value: unknown, path: string): HabitEntry {
  const baseKeys = ['habitId', 'date', 'createdAt', 'updatedAt', 'note', 'type']
  const row = object(value, path, [...baseKeys, 'status', 'value', 'minutes'])
  const type = oneOf(row.type, `${path}.type`, ['boolean', 'amount', 'duration', 'rating'])
  object(value, path, [...baseKeys, type === 'boolean' ? 'status' : type === 'duration' ? 'minutes' : 'value'])
  const base = {
    habitId: text(row.habitId, `${path}.habitId`, true),
    date: calendarDate(row.date, `${path}.date`),
    ...times(row, path),
    ...(Object.hasOwn(row, 'note') ? { note: text(row.note, `${path}.note`, false, MAX_HABIT_NOTE_LENGTH) } : {}),
  }
  if (type === 'boolean') {
    return { ...base, type, status: oneOf(row.status, `${path}.status`, ['success', 'failure', 'no-data']) }
  }
  if (type === 'duration') return { ...base, type, minutes: unsignedInteger(row.minutes, `${path}.minutes`, 1440) }
  return { ...base, type, value: type === 'amount' ? unsignedInteger(row.value, `${path}.value`) : numeric(row.value, `${path}.value`) }
}

function task(value: unknown, path: string): Task {
  const row = object(value, path, ['id', 'title', 'description', 'date', 'time', 'priority', 'status', 'createdAt', 'updatedAt', 'completedAt', 'goalId'])
  const time = row.time === null ? null : text(row.time, `${path}.time`)
  if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) invalid(`${path}.time`, 'некорректное время')
  const status = oneOf(row.status, `${path}.status`, ['active', 'completed', 'failed', 'cancelled'])
  const completedAt = row.completedAt === null ? null : timestamp(row.completedAt, `${path}.completedAt`)
  if (status !== 'completed' && completedAt !== null) invalid(`${path}.completedAt`, 'дата завершения допустима только у выполненной задачи')
  return {
    id: text(row.id, `${path}.id`, true),
    title: text(row.title, `${path}.title`, true, MAX_TASK_TITLE_LENGTH),
    description: text(row.description, `${path}.description`, false, MAX_TASK_DESCRIPTION_LENGTH),
    date: calendarDate(row.date, `${path}.date`),
    time,
    priority: oneOf(row.priority, `${path}.priority`, ['low', 'medium', 'high']),
    status, completedAt, ...times(row, path),
    ...(Object.hasOwn(row, 'goalId') ? { goalId: row.goalId === null ? null : text(row.goalId, `${path}.goalId`, true) } : {}),
  }
}

function goal(value: unknown, path: string): Goal {
  const row = object(value, path, ['id', 'title', 'description', 'deadline', 'status', 'progressMode', 'manualProgress', 'archived', 'createdAt', 'updatedAt'])
  return {
    id: text(row.id, `${path}.id`, true),
    title: text(row.title, `${path}.title`, true, MAX_GOAL_TITLE_LENGTH),
    description: text(row.description, `${path}.description`, false, MAX_GOAL_DESCRIPTION_LENGTH),
    deadline: row.deadline === null ? null : calendarDate(row.deadline, `${path}.deadline`),
    status: oneOf(row.status, `${path}.status`, ['active', 'completed', 'failed', 'cancelled']),
    progressMode: oneOf(row.progressMode, `${path}.progressMode`, ['auto', 'manual']),
    manualProgress: numeric(row.manualProgress, `${path}.manualProgress`, 0, 100),
    archived: boolean(row.archived, `${path}.archived`),
    ...times(row, path),
  }
}

function milestone(value: unknown, path: string): GoalMilestone {
  const baseKeys = ['id', 'goalId', 'title', 'order', 'createdAt', 'updatedAt', 'type']
  const row = object(value, path, [...baseKeys, 'completed', 'current', 'target'])
  const type = oneOf(row.type, `${path}.type`, ['boolean', 'amount'])
  object(value, path, [...baseKeys, ...(type === 'boolean' ? ['completed'] : ['current', 'target'])])
  const base = {
    id: text(row.id, `${path}.id`, true),
    goalId: text(row.goalId, `${path}.goalId`, true),
    title: text(row.title, `${path}.title`, true, MAX_MILESTONE_TITLE_LENGTH),
    order: unsignedInteger(row.order, `${path}.order`),
    ...times(row, path),
  }
  return type === 'boolean'
    ? { ...base, type, completed: boolean(row.completed, `${path}.completed`) }
    : { ...base, type, current: numeric(row.current, `${path}.current`, 0, Number.MAX_SAFE_INTEGER), target: positiveAmount(row.target, `${path}.target`) }
}

function unique<T>(items: T[], key: (item: T) => string, path: string): void {
  const seen = new Set<string>()
  for (const item of items) {
    const id = key(item)
    if (seen.has(id)) invalid(path, 'повторяющийся идентификатор записи')
    seen.add(id)
  }
}

function scoringConfiguration(value: unknown, path: string): ScoringConfiguration {
  const row = object(value, path, ['id', 'effectiveFrom', 'createdAt', 'rules'])
  const rules = rows(row.rules, `${path}.rules`, (value, rulePath): HabitScoringRule => {
    const rule = object(value, rulePath, ['habitId', 'weight', 'cap'])
    const weight = HABIT_WEIGHTS.find((candidate) => candidate === rule.weight)
    if (weight === undefined) invalid(`${rulePath}.weight`, 'неподдерживаемый приоритет')
    const base = { habitId: text(rule.habitId, `${rulePath}.habitId`, true), weight }
    if (!Object.hasOwn(rule, 'cap')) return base
    const cap = object(rule.cap, `${rulePath}.cap`, ['maximum', 'trigger'])
    return { ...base, cap: {
      maximum: numeric(cap.maximum, `${rulePath}.cap.maximum`, 0, 100),
      trigger: oneOf(cap.trigger, `${rulePath}.cap.trigger`, ['failure', 'worst-rating']),
    } }
  })
  unique(rules, (rule) => rule.habitId, `${path}.rules`)
  return {
    id: text(row.id, `${path}.id`, true),
    effectiveFrom: calendarDate(row.effectiveFrom, `${path}.effectiveFrom`),
    createdAt: timestamp(row.createdAt, `${path}.createdAt`), rules,
  }
}

const achievementIds = achievements.map((item) => item.id)

function achievementUnlock(value: unknown, path: string): AchievementUnlock {
  const row = object(value, path, ['id', 'earnedOn', 'detectedOn'])
  const id = oneOf(row.id, `${path}.id`, achievementIds)
  const earnedOn = row.earnedOn === null ? null : calendarDate(row.earnedOn, `${path}.earnedOn`)
  const detectedOn = calendarDate(row.detectedOn, `${path}.detectedOn`)
  if (earnedOn && earnedOn > detectedOn) invalid(`${path}.earnedOn`, 'получение позже даты обнаружения')
  return { id, earnedOn, detectedOn }
}

function achievementProgress(value: unknown, path: string): AchievementProgress {
  const row = object(value, path, ['id', 'current', 'earnedOn'])
  return {
    id: oneOf(row.id, `${path}.id`, achievementIds),
    current: numeric(row.current, `${path}.current`, 0),
    earnedOn: row.earnedOn === null ? null : calendarDate(row.earnedOn, `${path}.earnedOn`),
  }
}

/** Validate and detach all fields before starting a transaction; never normalize history. */
export function validateBackupSnapshot(value: unknown): BackupSnapshot {
  const metadata = ['app', 'formatVersion', 'exportedAt', 'data']
  const root = object(value, 'backup', [...metadata, 'achievementProgress'])
  if (root.app !== 'zadachnik') invalid('app', 'файл принадлежит другому приложению')
  if (typeof root.formatVersion !== 'number' || !Number.isSafeInteger(root.formatVersion)) {
    invalid('formatVersion', 'не указана корректная версия формата')
  }
  if (root.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new Error('Эта резервная копия создана более новой версией приложения и пока не поддерживается.')
  }
  if (root.formatVersion < 1) invalid('formatVersion', 'эта версия формата не поддерживается')
  const formatVersion = root.formatVersion
  if (formatVersion < 7) object(value, 'backup', metadata)
  const exportedAt = timestamp(root.exportedAt, 'exportedAt')
  const progress = formatVersion >= 7 ? rows(root.achievementProgress, 'achievementProgress', achievementProgress) : []
  unique(progress, (item) => item.id, 'achievementProgress')
  const source = object(root.data, 'data', ['habits', 'habitEntries', 'tasks', 'goals', 'goalMilestones',
    ...(formatVersion >= 5 ? ['scoringConfigurations'] : []), ...(formatVersion >= 6 ? ['desires', 'preferences'] : []),
    ...(formatVersion >= 7 ? ['achievementUnlocks'] : [])])
  const data = {
    habits: rows(source.habits, 'data.habits', (value, path) => habit(value, path, formatVersion)),
    habitEntries: rows(source.habitEntries, 'data.habitEntries', habitEntry),
    tasks: rows(source.tasks, 'data.tasks', task),
    goals: rows(source.goals, 'data.goals', goal),
    goalMilestones: rows(source.goalMilestones, 'data.goalMilestones', milestone),
    scoringConfigurations: formatVersion >= 5 ? rows(source.scoringConfigurations, 'data.scoringConfigurations', scoringConfiguration) : [],
    desires: formatVersion >= 6 ? rows(source.desires, 'data.desires', validateDesire) : [],
    preferences: formatVersion >= 6 ? rows(source.preferences, 'data.preferences', validatePreference) : [],
    achievementUnlocks: formatVersion >= 7 ? rows(source.achievementUnlocks, 'data.achievementUnlocks', achievementUnlock) : [],
  }
  unique(data.habits, (item) => item.id, 'data.habits')
  unique(data.habitEntries, (item) => JSON.stringify([item.habitId, item.date]), 'data.habitEntries')
  unique(data.tasks, (item) => item.id, 'data.tasks')
  unique(data.goals, (item) => item.id, 'data.goals')
  unique(data.goalMilestones, (item) => item.id, 'data.goalMilestones')
  unique(data.scoringConfigurations, (item) => item.id, 'data.scoringConfigurations')
  unique(data.desires, (item) => item.id, 'data.desires')
  unique(data.preferences, (item) => item.id, 'data.preferences')
  unique(data.achievementUnlocks, (item) => item.id, 'data.achievementUnlocks')
  // A snapshot can be restored in a timezone behind that of its author.
  // UTC+14 gives the latest possible local calendar date at export.
  const latestDate = new Date(Date.parse(exportedAt) + 14 * 3_600_000).toISOString().slice(0, 10)
  for (const [index, item] of data.achievementUnlocks.entries()) {
    if (item.detectedOn > latestDate) invalid(`data.achievementUnlocks[${index}].detectedOn`, 'дата позже создания копии')
  }
  for (const [index, item] of progress.entries()) {
    if (item.earnedOn && item.earnedOn > latestDate) invalid(`achievementProgress[${index}].earnedOn`, 'дата позже создания копии')
  }
  const habits = new Map(data.habits.map((item) => [item.id, item]))
  const goals = new Set(data.goals.map((item) => item.id))
  for (const [index, configuration] of data.scoringConfigurations.entries()) {
    try { validateScoringRules(configuration.rules, data.habits) }
    catch (error) { invalid(`data.scoringConfigurations[${index}].rules`, error instanceof Error ? error.message : 'некорректные правила оценки') }
  }
  for (const [index, entry] of data.habitEntries.entries()) {
    const parent = habits.get(entry.habitId)
    if (!parent) invalid(`data.habitEntries[${index}].habitId`, 'привычка не найдена в копии')
    if (parent.type !== entry.type) invalid(`data.habitEntries[${index}].type`, 'тип записи не соответствует привычке')
    if (getHabitEntryDate(parent, entry.date) !== entry.date) {
      invalid(`data.habitEntries[${index}].date`, 'недельная запись должна иметь дату понедельника своей недели')
    }
  }
  for (const [index, item] of data.tasks.entries()) {
    if (item.goalId !== undefined && item.goalId !== null && !goals.has(item.goalId)) {
      invalid(`data.tasks[${index}].goalId`, 'цель не найдена в копии')
    }
  }
  for (const [index, item] of data.goalMilestones.entries()) {
    if (!goals.has(item.goalId)) invalid(`data.goalMilestones[${index}].goalId`, 'цель не найдена в копии')
  }
  return { app: 'zadachnik', formatVersion: BACKUP_FORMAT_VERSION, exportedAt, achievementProgress: progress, data }
}
