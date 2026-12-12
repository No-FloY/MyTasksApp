import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import { getLocalDate, isLocalDate, type LocalDate } from '../lib/local-date'
import {
  CANCELLATION_REASONS, COOLING_DAYS, DESIRE_CATEGORIES, DESIRE_PRIORITIES,
  type AppPreference, type CoolingDays, type Desire, type DesireCategory, type DesireEvent, type DesireStatus,
} from '../models/desire'

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('Ожидается объект желания или его настроек.')
  return value as Record<string, unknown>
}

function checkKeys(row: Record<string, unknown>, keys: readonly string[]) {
  for (const key of Object.keys(row)) {
    if (!keys.includes(key)) throw new Error(`Неизвестное поле желания: ${key}.`)
  }
}

function text(value: unknown, label: string, required = false): string {
  if (typeof value !== 'string' || (required && !value.trim())) throw new Error(`Проверьте поле «${label}».`)
  return value
}

function oneOf<T extends string | number>(value: unknown, options: readonly T[], label: string): T {
  const found = options.find((item) => item === value)
  if (found === undefined) throw new Error(`Проверьте поле «${label}».`)
  return found
}

function date(value: unknown): LocalDate {
  if (typeof value !== 'string' || !isLocalDate(value)) throw new Error('Укажите корректную календарную дату желания.')
  return value
}

function instant(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
    || !isLocalDate(value.slice(0, 10)) || !Number.isFinite(Date.parse(value))) throw new Error('Некорректное время записи желания.')
  return value
}

export function validatePrice(value: unknown): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new Error('Цена должна быть неотрицательным числом.')
  }
  return value
}

function link(value: unknown): string {
  if (value === '') return ''
  try {
    if (typeof value === 'string' && ['https:', 'http:'].includes(new URL(value).protocol)) return value
  } catch { /* Report a localized validation error below. */ }
  throw new Error('Введите полную ссылку, начинающуюся с https:// или http://.')
}

export function validatePreference(value: unknown): AppPreference {
  const row = object(value)
  checkKeys(row, ['id', 'coolingDays'])
  if (row.id !== 'wishlist') throw new Error('Неизвестные настройки желаний.')
  return { id: 'wishlist', coolingDays: oneOf(row.coolingDays, COOLING_DAYS, 'Период обдумывания') }
}

export function validateDesireEvent(value: unknown): DesireEvent {
  const row = object(value)
  const base = { date: date(row.date), at: instant(row.at) }
  // The originating device might have been in any zone between UTC−12 and UTC+14.
  // Validate that the instant could fall on its stored calendar date in such a zone.
  const time = Date.parse(base.at)
  const midnight = Date.parse(base.date + 'T00:00:00Z')
  const hour = 3_600_000
  if (time + 14 * hour < midnight || time - 12 * hour >= midnight + 24 * hour) {
    throw new Error('Локальная дата решения не соответствует времени события.')
  }
  const keys = ['type', 'date', 'at']
  switch (row.type) {
    case 'created':
    case 'restored': {
      checkKeys(row, [...keys, 'coolingDays'])
      return Object.hasOwn(row, 'coolingDays')
        ? { ...base, type: row.type, coolingDays: oneOf(row.coolingDays, COOLING_DAYS, 'Период обдумывания') }
        : { ...base, type: row.type }
    }
    case 'promoted':
      checkKeys(row, keys)
      return { ...base, type: row.type }
    case 'cancelled':
      checkKeys(row, [...keys, 'reason'])
      return Object.hasOwn(row, 'reason')
        ? { ...base, type: row.type, reason: oneOf(row.reason, CANCELLATION_REASONS, 'Причина отмены') }
        : { ...base, type: row.type }
    case 'purchased':
      checkKeys(row, [...keys, 'actualPrice'])
      return Object.hasOwn(row, 'actualPrice')
        ? { ...base, type: row.type, actualPrice: validatePrice(row.actualPrice) }
        : { ...base, type: row.type }
    default: throw new Error('Неизвестное событие в истории желания.')
  }
}

export function desireAgeDays(startDate: LocalDate, endDate: LocalDate) {
  // A later decision can carry an earlier local date after travel across time zones.
  return Math.max(0, differenceInCalendarDays(parseISO(endDate), parseISO(startDate)))
}

export function coolingProgress(startDate: LocalDate, days: CoolingDays, today: LocalDate) {
  const start = parseISO(startDate)
  const elapsed = desireAgeDays(startDate, today)
  const endDate = getLocalDate(addDays(start, days))
  return { startDate, endDate, days, elapsed, remaining: Math.max(0, days - elapsed), percent: Math.min(100, elapsed / days * 100) }
}

/** Rebuild the summary from the same history for live decisions and imported backups. */
export function projectDesireHistory(originalCategory: DesireCategory, events: readonly DesireEvent[]) {
  if (events[0]?.type !== 'created') throw new Error('История должна начинаться с создания желания.')
  let category = originalCategory
  let status: DesireStatus = 'active'
  let actualPrice: number | null = null
  let coolingEnd: LocalDate | null = null
  let previousTime = -Infinity
  for (const [index, event] of events.entries()) {
    const time = Date.parse(event.at)
    if (time < previousTime) throw new Error('Нарушена последовательность событий желания.')
    previousTime = time
    switch (event.type) {
      case 'created':
      case 'restored':
        if (event.type === 'created' && index !== 0) throw new Error('Желание уже создано.')
        if (event.type === 'restored' && status !== 'cancelled') throw new Error('Восстановить можно только отменённое желание.')
        if ((category === 'want') !== (event.coolingDays !== undefined)) throw new Error('Проверьте период обдумывания хотелки.')
        if (event.coolingDays !== undefined) coolingEnd = coolingProgress(event.date, event.coolingDays, event.date).endDate
        status = 'active'
        break
      case 'promoted':
        if (status !== 'active' || category !== 'want' || coolingEnd === null) throw new Error('Перевести в необходимое можно только активную хотелку.')
        if (event.date < coolingEnd) throw new Error(`Период обдумывания заканчивается ${coolingEnd}.`)
        category = 'necessary'
        coolingEnd = null
        break
      case 'cancelled':
        if (status !== 'active') throw new Error('Отменить можно только активную запись.')
        status = 'cancelled'
        break
      case 'purchased':
        if (status !== 'active') throw new Error('Отметить покупку можно только у активной записи.')
        status = 'purchased'
        actualPrice = event.actualPrice ?? null
        break
    }
  }
  return { category, status, actualPrice }
}

/** Parse and detach every imported field before opening the replacement transaction. */
export function validateDesire(value: unknown): Desire {
  const row = object(value)
  checkKeys(row, ['id', 'title', 'description', 'reason', 'url', 'notes', 'category', 'originalCategory', 'status',
    'estimatedPrice', 'actualPrice', 'currency', 'priority', 'group', 'deadline', 'createdAt', 'createdDate', 'updatedAt', 'history'])
  const originalCategory = oneOf(row.originalCategory, DESIRE_CATEGORIES, 'Исходная категория')
  if (!Array.isArray(row.history)) throw new Error('Не найдена история желания.')
  const history = Array.from(row.history, validateDesireEvent)
  const { category, status, actualPrice } = projectDesireHistory(originalCategory, history)
  const createdAt = instant(row.createdAt)
  const updatedAt = instant(row.updatedAt)
  const createdDate = date(row.createdDate)
  if (row.category !== category || row.status !== status || validatePrice(row.actualPrice) !== actualPrice
    || createdDate !== history[0]!.date || Date.parse(createdAt) !== Date.parse(history[0]!.at)
    || Date.parse(updatedAt) !== Date.parse(history.at(-1)!.at)) throw new Error('Данные желания не совпадают с историей решений.')
  if (typeof row.currency !== 'string' || !/^[A-Z]{3}$/.test(row.currency)) throw new Error('Укажите трёхбуквенный код валюты.')
  return {
    id: text(row.id, 'Идентификатор', true), title: text(row.title, 'Название', true), description: text(row.description, 'Описание'),
    reason: text(row.reason, 'Причина желания'), url: link(row.url), notes: text(row.notes, 'Заметки'),
    originalCategory, category, status, estimatedPrice: validatePrice(row.estimatedPrice), actualPrice,
    currency: row.currency, priority: oneOf(row.priority, DESIRE_PRIORITIES, 'Приоритет'), group: text(row.group, 'Категория покупки'),
    deadline: row.deadline === null ? null : date(row.deadline), createdDate, createdAt, updatedAt, history,
  }
}
