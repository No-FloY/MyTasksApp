import { describe, expect, it } from 'vitest'
import type { Desire, DesireEvent } from '../models/desire'
import { isLocalDate } from '../lib/local-date'
import { getStatisticsPeriod } from './statistics/period-utils'
import { calculateDesireAnalytics } from './desire-analytics'
import { displayPrice, optionalPrice } from '../features/desires/desire-presentation'

function day(value: string) {
  if (!isLocalDate(value)) throw new Error(value)
  return value
}
const jan = (n: number) => day('2026-01-' + String(n).padStart(2, '0'))
const at = (n: number) => ({ date: jan(n), at: jan(n) + 'T09:00:00Z' })
function item(n: number, events: DesireEvent[], options: Partial<Desire> = {}): Desire {
  return {
    id: 'item-' + n, title: 'Покупка', description: '', reason: '', url: '', notes: '', category: 'want', originalCategory: 'want',
    status: 'active', estimatedPrice: 200, actualPrice: null, currency: 'RUB', priority: 'medium', group: '', deadline: null,
    createdDate: jan(n), createdAt: at(n).at, updatedAt: events.at(-1)?.at ?? at(n).at,
    history: [{ ...at(n), type: 'created', coolingDays: 7 }, ...events], ...options,
  }
}
const period = (from: number, to: number) => getStatisticsPeriod('custom', jan(31), { startDate: jan(from), endDate: jan(to) })

describe('wishlist cohort and decision history', () => {
  it('counts later decisions with an earlier local date after travel and never shows a negative wait', () => {
    const travelled = item(2, [{ ...at(1), at: '2026-01-02T03:30:00Z', type: 'purchased' }], {
      createdAt: '2026-01-01T22:30:00Z', history: [
        { type: 'created', date: jan(2), at: '2026-01-01T22:30:00Z', coolingDays: 7 },
        { type: 'purchased', date: jan(1), at: '2026-01-02T03:30:00Z' },
      ], status: 'purchased',
    })
    expect(calculateDesireAnalytics([travelled], period(1, 1))).toMatchObject({ purchased: 1, purchaseWait: 0, created: 0 })
    expect(calculateDesireAnalytics([travelled], period(1, 2))).toMatchObject({ purchased: 1, purchaseWait: 0, cohort: { purchased: 1 } })
  })
  it('preserves fractional prices for currencies such as KWD and sums decimal estimates without binary tails', () => {
    const price = optionalPrice('12,345')
    expect(price).toBe(12.345)
    expect(displayPrice(price!, 'KWD')).toContain('12,345')
    expect(displayPrice(0.1234, 'USD')).toContain('0,1234')
    const wants = [item(1, [{ ...at(3), type: 'cancelled' }], { estimatedPrice: 0.1 }),
      item(2, [{ ...at(3), type: 'cancelled' }], { estimatedPrice: 0.2 })]
    expect(calculateDesireAnalytics(wants, period(1, 7)).costs).toEqual([['RUB', 0.3]])
  })
  it('separates creation cohorts from activity, counts promoted active wants as undecided and excludes later purchases', () => {
    const wants = [
      item(1, [{ ...at(12), type: 'purchased' }]),
      item(4, [{ ...at(7), type: 'cancelled', reason: 'too_expensive' }]),
      item(5, [{ ...at(12), type: 'promoted' }, { ...at(25), type: 'purchased' }], { category: 'necessary', status: 'purchased' }),
      item(6, [{ ...at(8), type: 'purchased' }]), item(15, []),
      item(10, [{ ...at(11), type: 'purchased' }], { originalCategory: 'necessary', category: 'necessary' }),
    ]
    const result = calculateDesireAnalytics(wants, period(3, 15))
    expect(result.cohort).toEqual({ active: 2, cancelled: 1, purchased: 1 })
    expect(result).toMatchObject({ rejectionRate: 50, created: 4, promoted: 1, purchased: 3, cancelled: 1, cooling: 1,
      cancellationWait: 3, earlyRate: 100 })
    expect(result.purchaseWait).toBeCloseTo((11 + 2 + 1) / 3)
  })
  it('uses the restored cooling deadline, retains each cancellation, and counts outstanding estimated prices once', () => {
    const wants = [
      item(1, [{ ...at(4), type: 'cancelled', reason: 'impulsive' }, { ...at(7), type: 'restored', coolingDays: 3 },
        { ...at(10), type: 'cancelled', reason: 'not_needed' }], { estimatedPrice: 35, currency: 'EUR' }),
      item(2, [{ ...at(6), type: 'cancelled' }], { estimatedPrice: 1250 }),
      item(3, [{ ...at(4), type: 'cancelled' }, { ...at(8), type: 'restored', coolingDays: 14 }]),
      item(4, [{ ...at(6), type: 'cancelled' }], { estimatedPrice: null }),
    ]
    const result = calculateDesireAnalytics(wants, period(1, 12))
    expect(result.costs).toEqual([['EUR', 35], ['RUB', 1250]])
    expect(result).toMatchObject({ cancelled: 5, earlyCancellations: 4, earlyRate: 80, cooling: 1,
      cohort: { cancelled: 3, active: 1, purchased: 0 }, months: [{ month: '2026-01', created: 4, cancelled: 5 }] })
    expect(result.reasons[0]).toEqual(['unspecified', 3])
  })
  it('keeps missing price distinct from zero and leaves rates without a denominator empty', () => {
    expect(calculateDesireAnalytics([item(1, [])], period(1, 3))).toMatchObject({ rejectionRate: null, earlyRate: null, costs: [], purchaseWait: null })
    expect(calculateDesireAnalytics([item(1, [{ ...at(2), type: 'cancelled' }], { estimatedPrice: 0 })], period(1, 3)).costs).toEqual([['RUB', 0]])
  })
})
