import { format, parseISO } from 'date-fns'
import { ru } from 'date-fns/locale'
import type { DesireCategory } from '@/models/desire'
export { displayPrice } from '@/lib/price'

export const categoryLabels = { dream: 'Мечта', want: 'Хотелка', necessary: 'Необходимая вещь' } satisfies Record<DesireCategory, string>
export const priorityLabels = { low: 'Низкий', medium: 'Обычный', high: 'Высокий' }
export const newItemTitles = { dream: 'Новая мечта', want: 'Новая хотелка', necessary: 'Новая необходимая вещь' }
export const addItemLabels = { dream: 'Добавить мечту', want: 'Добавить хотелку', necessary: 'Добавить необходимую вещь' }

export function displayDate(date: string) {
  return format(parseISO(date), 'd MMM yyyy', { locale: ru })
}

export function optionalPrice(text: string): number | null {
  const value = text.trim().replace(',', '.')
  if (!value) return null
  if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
    throw new Error('Введите неотрицательную цену. Копейки и другие дробные единицы можно указать через запятую.')
  }
  return Number(value)
}
