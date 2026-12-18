import { format, isValid, parseISO } from 'date-fns'
import { ru } from 'date-fns/locale'

declare const localDateBrand: unique symbol

/** A validated local calendar date, independent of an ISO timestamp's UTC day. */
export type LocalDate = string & { readonly [localDateBrand]: true }

export function isLocalDate(value: string): value is LocalDate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false

  // Compare local fields directly: repeated format/parse passes dominate long histories.
  // The numeric Date constructor maps years 0–99 to 1900–1999.
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7)) - 1
  const day = Number(value.slice(8))
  const date = year < 100 ? parseISO(value) : new Date(year, month, day)
  return year > 0 && date.getFullYear() === year && date.getMonth() === month && date.getDate() === day
}

export function getLocalDate(date: Date = new Date()): LocalDate {
  if (!isValid(date)) throw new Error('Некорректная дата.')

  const value = format(date, 'yyyy-MM-dd')
  if (!isLocalDate(value)) throw new Error('Некорректная календарная дата.')
  return value
}

export function isFutureDate(date: LocalDate, today: LocalDate = getLocalDate()): boolean {
  if (!isLocalDate(date) || !isLocalDate(today)) throw new Error('Некорректная календарная дата.')
  return date > today
}

/** Recheck at the service boundary: a calendar view is not permission to write future results. */
export function assertEditableDate(date: LocalDate): void {
  if (isFutureDate(date)) throw new Error('Будущий день ещё не наступил. Его нельзя редактировать.')
}

export function formatLocalDate(date: LocalDate): string {
  if (!isLocalDate(date)) throw new Error('Некорректная календарная дата.')
  return format(parseISO(date), 'EEEE, d MMMM', { locale: ru })
}

export function delayUntilNextLocalDay(now: Date = new Date()): number {
  if (!isValid(now)) throw new Error('Некорректная дата.')

  const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return nextDay.getTime() - now.getTime()
}
