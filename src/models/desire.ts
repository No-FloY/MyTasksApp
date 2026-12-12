import type { LocalDate } from '../lib/local-date'

export const DESIRE_CATEGORIES = ['dream', 'want', 'necessary'] as const
export type DesireCategory = typeof DESIRE_CATEGORIES[number]
export type DesireStatus = 'active' | 'cancelled' | 'purchased'
export const DESIRE_PRIORITIES = ['low', 'medium', 'high'] as const
export type DesirePriority = typeof DESIRE_PRIORITIES[number]

export const COOLING_DAYS = [3, 7, 14, 30] as const
export type CoolingDays = typeof COOLING_DAYS[number]
export interface AppPreference { id: 'wishlist'; coolingDays: CoolingDays }

export const CANCELLATION_REASONS = ['changed_mind', 'too_expensive', 'not_needed', 'alternative', 'impulsive', 'already_have', 'other'] as const
export type CancellationReason = typeof CANCELLATION_REASONS[number]
export const CANCELLATION_LABELS: Record<CancellationReason, string> = {
  changed_mind: 'Перехотел',
  too_expensive: 'Слишком дорого',
  not_needed: 'Не нужна',
  alternative: 'Нашёл альтернативу',
  impulsive: 'Импульсивное желание',
  already_have: 'Уже есть похожая вещь',
  other: 'Другое',
}

/** Keep the local date of the decision even when a backup moves to another time zone. */
export type DesireEvent = { date: LocalDate; at: string } & (
  | { type: 'created' | 'restored'; coolingDays?: CoolingDays }
  | { type: 'promoted' }
  | { type: 'cancelled'; reason?: CancellationReason }
  | { type: 'purchased'; actualPrice?: number | null }
)

export interface Desire {
  id: string
  title: string
  description: string
  reason: string
  url: string
  notes: string
  category: DesireCategory
  originalCategory: DesireCategory
  status: DesireStatus
  estimatedPrice: number | null
  actualPrice: number | null
  currency: string
  priority: DesirePriority
  group: string
  deadline: LocalDate | null
  createdAt: string
  createdDate: LocalDate
  updatedAt: string
  history: DesireEvent[]
}

export interface DesireDraft {
  title: string
  category: DesireCategory
  description?: string
  reason?: string
  url?: string
  notes?: string
  estimatedPrice?: number | null
  currency?: string
  priority?: DesirePriority
  group?: string
  deadline?: string | null
}
