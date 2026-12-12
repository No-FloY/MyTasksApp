import { db, type TaskTrackerDatabase } from '../db/database'
import { getLocalDate, type LocalDate } from '../lib/local-date'
import type { CancellationReason, CoolingDays, Desire, DesireDraft, DesireEvent } from '../models/desire'
import { coolingProgress, projectDesireHistory, validateDesire, validateDesireEvent, validatePreference } from './desire-validation'

export function getCoolingProgress(desire: Desire, today: LocalDate = getLocalDate()) {
  if (desire.category !== 'want' || desire.status !== 'active') return null
  for (let index = desire.history.length - 1; index >= 0; index--) {
    const event = desire.history[index]!
    if ((event.type === 'created' || event.type === 'restored') && event.coolingDays !== undefined) {
      return coolingProgress(event.date, event.coolingDays, today)
    }
  }
  throw new Error('В истории хотелки отсутствует период обдумывания.')
}

function eventTime() {
  const now = new Date()
  return { date: getLocalDate(now), at: now.toISOString() }
}

export class DesireService {
  constructor(private readonly database: TaskTrackerDatabase) {}

  async getDesires(): Promise<Desire[]> {
    return this.database.desires.orderBy('createdDate').reverse().sortBy('createdAt')
  }

  async getCoolingDays(): Promise<CoolingDays> {
    const preference = await this.database.preferences.get('wishlist')
    return preference === undefined ? 7 : validatePreference(preference).coolingDays
  }

  async setCoolingDays(value: CoolingDays): Promise<void> {
    await this.database.preferences.put(validatePreference({ id: 'wishlist', coolingDays: value }))
  }

  async createDesire(draft: DesireDraft): Promise<Desire> {
    const { desires, preferences } = this.database
    return this.database.transaction('rw', [desires, preferences], async () => {
      const { at, date } = eventTime()
      const cooling = draft.category === 'want' ? { coolingDays: await this.getCoolingDays() } : {}
      const desire = validateDesire({
        id: crypto.randomUUID(), title: draft.title.trim(), description: draft.description?.trim() ?? '',
        reason: draft.reason?.trim() ?? '', notes: draft.notes?.trim() ?? '', url: draft.url?.trim() ?? '',
        originalCategory: draft.category, category: draft.category, status: 'active', estimatedPrice: draft.estimatedPrice ?? null,
        actualPrice: null, currency: (draft.currency ?? 'RUB').trim().toUpperCase(), priority: draft.priority ?? 'medium',
        group: draft.group?.trim() ?? '', deadline: draft.deadline || null, createdAt: at, updatedAt: at, createdDate: date,
        history: [{ type: 'created', at, date, ...cooling }],
      })
      await desires.add(desire)
      return desire
    })
  }

  /** Read the latest history and write its successor under the same cross-tab write lock. */
  private transition(id: string, makeEvent: (desire: Desire) => DesireEvent | Promise<DesireEvent>): Promise<Desire> {
    const { desires, preferences } = this.database
    return this.database.transaction('rw', [desires, preferences], async () => {
      const desire = await desires.get(id)
      if (!desire) throw new Error('Желание не найдено.')
      const event = validateDesireEvent(await makeEvent(desire))
      const history = [...desire.history, event]
      const next = { ...desire, ...projectDesireHistory(desire.originalCategory, history), updatedAt: event.at, history }
      await desires.put(next)
      return next
    })
  }

  promoteDesire(id: string) {
    return this.transition(id, () => ({ type: 'promoted', ...eventTime() }))
  }

  cancelDesire(id: string, reason?: CancellationReason) {
    return this.transition(id, () => ({ type: 'cancelled', ...eventTime(), ...(reason === undefined ? {} : { reason }) }))
  }

  restoreDesire(id: string) {
    return this.transition(id, async (desire) => ({
      type: 'restored', ...eventTime(), ...(desire.category === 'want' ? { coolingDays: await this.getCoolingDays() } : {}),
    }))
  }

  purchaseDesire(id: string, actualPrice: number | null = null) {
    return this.transition(id, () => ({ type: 'purchased', ...eventTime(), actualPrice }))
  }
}

const service = new DesireService(db)
export const getDesires = () => service.getDesires()
export const getCoolingDays = () => service.getCoolingDays()
export const setCoolingDays = (days: CoolingDays) => service.setCoolingDays(days)
export const createDesire = (draft: DesireDraft) => service.createDesire(draft)
export const promoteDesire = (id: string) => service.promoteDesire(id)
export const cancelDesire = (id: string, reason?: CancellationReason) => service.cancelDesire(id, reason)
export const restoreDesire = (id: string) => service.restoreDesire(id)
export const purchaseDesire = (id: string, actualPrice?: number | null) => service.purchaseDesire(id, actualPrice)
