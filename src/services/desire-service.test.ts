import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskTrackerDatabase } from '../db/database'
import { getLocalDate } from '../lib/local-date'
import { DesireService, getCoolingProgress } from './desire-service'
import { validateDesire, validateDesireEvent, validatePreference } from './desire-validation'

let database: TaskTrackerDatabase
let service: DesireService
const start = '2026-03-29T23:55:00'
function now(value: string) { vi.setSystemTime(new Date(value)) }

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  now(start)
  database = new TaskTrackerDatabase('desires-' + crypto.randomUUID())
  await database.open()
  service = new DesireService(database)
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  await database.delete()
})

describe('desire lifecycle in IndexedDB', () => {
  it('creates a dream with optional cost and deadline, and a necessary purchase directly', async () => {
    expect(await service.getDesires()).toEqual([])
    expect(await service.getCoolingDays()).toBe(7)
    expect(await database.preferences.count()).toBe(0)
    const dream = await service.createDesire({ title: '  Студия  ', category: 'dream', notes: 'Окно во двор' })
    expect(dream).toMatchObject({ title: 'Студия', estimatedPrice: null, deadline: null, originalCategory: 'dream' })
    expect(dream.history[0]).not.toHaveProperty('coolingDays')
    const necessary = await service.createDesire({ title: 'Щётка', category: 'necessary', priority: 'high', group: 'Дом',
      estimatedPrice: 124.55, currency: 'eur', deadline: '2026-04-04' })
    expect(getCoolingProgress(necessary)).toBeNull()
    const bought = await service.purchaseDesire(necessary.id)
    expect(bought).toMatchObject({ originalCategory: 'necessary', priority: 'high', group: 'Дом', currency: 'EUR',
      estimatedPrice: 124.55, actualPrice: null, status: 'purchased', deadline: '2026-04-04' })
    await expect(service.restoreDesire(necessary.id)).rejects.toThrow('отменённое')
    database.close()
    await database.open()
    expect(await service.getDesires()).toEqual(expect.arrayContaining([dream, bought]))
    expect(await database.habitEntries.count()).toBe(0)
  })

  it('snapshots preferences and unlocks manual promotion at local midnight on the boundary', async () => {
    await service.setCoolingDays(3)
    const want = await service.createDesire({ title: 'Наушники', category: 'want', reason: 'Послушать музыку',
      url: 'https://example.org/product', estimatedPrice: 4500 })
    await service.setCoolingDays(30)
    now('2026-03-31T23:59:59')
    expect(getCoolingProgress(want)).toEqual({ startDate: '2026-03-29', endDate: '2026-04-01', days: 3, elapsed: 2, remaining: 1, percent: 2 / 3 * 100 })
    await expect(service.promoteDesire(want.id)).rejects.toThrow('2026-04-01')
    expect(await database.desires.get(want.id)).toEqual(want)
    now('2026-04-01T00:00:00')
    expect(getCoolingProgress(want)).toMatchObject({ remaining: 0, percent: 100 })
    expect((await service.getDesires())[0]?.category).toBe('want')
    const promoted = await service.promoteDesire(want.id)
    expect(promoted).toMatchObject({ originalCategory: 'want', category: 'necessary', createdAt: want.createdAt, status: 'active' })
    await service.cancelDesire(want.id)
    const restored = await service.restoreDesire(want.id)
    expect(restored.category).toBe('necessary')
    expect(restored.history.at(-1)).not.toHaveProperty('coolingDays')
    const bought = await service.purchaseDesire(want.id, 3999)
    expect(bought).toMatchObject({ estimatedPrice: 4500, actualPrice: 3999, createdDate: want.createdDate,
      currency: 'RUB', originalCategory: 'want', category: 'necessary', status: 'purchased' })
    expect(bought.history.map((event) => event.type)).toEqual(['created', 'promoted', 'cancelled', 'restored', 'purchased'])
  })

  it('retains the original estimate, cancellation reason and date while starting a new cooling period on restoration', async () => {
    const original = await service.createDesire({ title: 'Шарф', category: 'want', currency: 'USD', estimatedPrice: 12.99 })
    now('2026-03-30T06:00:00')
    const cancelled = await service.cancelDesire(original.id, 'already_have')
    expect(cancelled.history.at(-1)).toMatchObject({ date: '2026-03-30', reason: 'already_have' })
    await service.setCoolingDays(14)
    now('2026-04-08T19:00:00')
    const restored = await service.restoreDesire(original.id)
    expect(restored).toMatchObject({ originalCategory: 'want', createdDate: original.createdDate, estimatedPrice: 12.99, currency: 'USD' })
    expect(restored.history.slice(0, 2)).toEqual(cancelled.history)
    expect(getCoolingProgress(restored)).toMatchObject({ days: 14, endDate: '2026-04-22', remaining: 14, elapsed: 0 })
    await expect(service.promoteDesire(restored.id)).rejects.toThrow('2026-04-22')
    await service.setCoolingDays(3)
    database.close()
    await database.open()
    expect(await database.desires.get(original.id)).toEqual(restored)
    expect(await service.getCoolingDays()).toBe(3)
  })

  it('serializes competing decisions in separate connections and leaves one matching event', async () => {
    const other = new TaskTrackerDatabase(database.name)
    await other.open()
    try {
      const want = await service.createDesire({ category: 'want', title: 'Книга', estimatedPrice: 0 })
      const outcomes = await Promise.allSettled([service.cancelDesire(want.id), new DesireService(other).purchaseDesire(want.id, 0)])
      expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      const stored = await other.desires.get(want.id)
      expect(stored?.history).toHaveLength(2)
      expect(validateDesire(stored)).toEqual(stored)
    } finally { other.close() }
  })

  it('rolls back a failed write and allows retry without duplicated history', async () => {
    const item = await service.createDesire({ title: 'Поездка', category: 'dream' })
    vi.spyOn(database.desires, 'put').mockRejectedValueOnce(new Error('disk full'))
    await expect(service.cancelDesire(item.id, 'too_expensive')).rejects.toThrow('disk full')
    expect(await database.desires.get(item.id)).toEqual(item)
    expect((await service.cancelDesire(item.id)).history.map((event) => event.type)).toEqual(['created', 'cancelled'])
  })
})

describe('backup validation of desire history and settings', () => {
  it('accepts local dates from either side of the date line and rejects impossible date/instant pairs', () => {
    const east = { type: 'created', date: '2026-03-30', at: '2026-03-29T10:00:00Z' }
    const west = { type: 'purchased', date: '2026-03-29', at: '2026-03-30T11:59:59Z' }
    expect(validateDesireEvent(east)).toEqual(east)
    expect(validateDesireEvent(west)).toEqual(west)
    expect(() => validateDesireEvent({ ...east, at: '2026-03-29T09:59:59Z' })).toThrow('Локальная дата')
    expect(() => validateDesireEvent({ ...west, at: '2026-03-30T12:00:00Z' })).toThrow('Локальная дата')
  })
  it('rejects invalid prices, dates, links and enums without storing a partial row', async () => {
    for (const draft of [{ estimatedPrice: -1 }, { estimatedPrice: Infinity }, { url: 'invalid' },
      { url: 'javascript:void(0)' }, { deadline: '2026-02-31' }, { currency: '??' }]) {
      await expect(service.createDesire({ title: 'Проверка', category: 'dream', ...draft })).rejects.toThrow()
    }
    expect(await database.desires.count()).toBe(0)
    expect(() => validatePreference({ id: 'wishlist', coolingDays: 8 })).toThrow()
    expect(() => validatePreference({ id: 'wrong', coolingDays: 7 })).toThrow()
  })
  it('rejects contradictory status/history, premature promotions and repeated decisions', async () => {
    const want = await service.createDesire({ title: 'Велосипед', category: 'want' })
    const event = { at: want.createdAt, date: getLocalDate() }
    expect(() => validateDesire({ ...want, status: 'purchased' })).toThrow()
    expect(() => validateDesire({ ...want, category: 'necessary', history: [...want.history, { ...event, type: 'promoted' }] })).toThrow('обдумывания')
    expect(() => validateDesire({ ...want, history: [{ ...event, type: 'created' }] })).toThrow()
    expect(() => validateDesire({ ...want, history: [want.history[0], want.history[0]] })).toThrow()
    const bought = await service.purchaseDesire(want.id, 0)
    expect(validateDesire(bought).actualPrice).toBe(0)
    expect(() => validateDesire({ ...bought, actualPrice: null })).toThrow()
    await expect(service.cancelDesire(want.id)).rejects.toThrow()
    expect(await database.desires.get(want.id)).toEqual(bought)
  })
})
