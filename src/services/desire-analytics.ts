import { addDays, parseISO } from 'date-fns'
import { getLocalDate, type LocalDate } from '../lib/local-date'
import { addPrices } from '../lib/price'
import type { CancellationReason, Desire, DesireStatus } from '../models/desire'
import type { StatisticsPeriod } from './statistics/period-utils'
import { desireAgeDays } from './desire-validation'

const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const percentage = (part: number, total: number) => total ? 100 * part / total : null

/** Reconstruct decisions on the last selected date, even if an item was restored or bought later. */
export function calculateDesireAnalytics(desires: readonly Desire[], period: StatisticsPeriod) {
  const { startDate, endDate } = period
  const inPeriod = (date: LocalDate) => date >= startDate && date <= endDate
  const months = new Map([...new Set(period.dates.map((date) => date.slice(0, 7)))].map((month) =>
    [month, { month, created: 0, cancelled: 0 }]))
  const cohort: Record<DesireStatus, number> = { active: 0, cancelled: 0, purchased: 0 }
  const costs = new Map<string, number>()
  const reasons = new Map<CancellationReason | 'unspecified', number>()
  const cancellationWaits: number[] = []
  const purchaseWaits: number[] = []
  let promoted = 0, cooling = 0, earlyCancellations = 0
  for (const desire of desires) {
    const want = desire.originalCategory === 'want'
    const createdInPeriod = want && inPeriod(desire.createdDate)
    if (createdInPeriod) months.get(desire.createdDate.slice(0, 7))!.created += 1
    let status: DesireStatus = 'active'
    let category = desire.originalCategory
    let coolingEnd: LocalDate | undefined
    // Replay in real event order. A traveller can record a purchase dated one local
    // day before creation. Attribute it to the saved purchase date and count it once.
    let asOf: { status: DesireStatus; stillCooling: boolean; cancelledInPeriod: boolean } | undefined
    for (const event of desire.history) {
      const selected = inPeriod(event.date)
      switch (event.type) {
        case 'created':
        case 'restored':
          status = 'active'
          if (category === 'want' && event.coolingDays !== undefined) {
            coolingEnd = getLocalDate(addDays(parseISO(event.date), event.coolingDays))
          }
          break
        case 'promoted':
          category = 'necessary'
          if (selected) promoted += 1
          break
        case 'cancelled':
          status = 'cancelled'
          if (want && selected) {
            cancellationWaits.push(desireAgeDays(desire.createdDate, event.date))
            months.get(event.date.slice(0, 7))!.cancelled += 1
            const reason = event.reason ?? 'unspecified'
            reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
            if (category === 'want' && coolingEnd && event.date < coolingEnd) earlyCancellations += 1
          }
          break
        case 'purchased':
          status = 'purchased'
          if (selected) purchaseWaits.push(desireAgeDays(desire.createdDate, event.date))
          break
      }
      if (event.date <= endDate) {
        asOf = { status, stillCooling: status === 'active' && category === 'want' && coolingEnd !== undefined && coolingEnd > endDate,
          cancelledInPeriod: event.type === 'cancelled' && selected }
      }
    }
    if (!asOf) continue
    if (createdInPeriod) cohort[asOf.status] += 1
    if (asOf.stillCooling) cooling += 1
    if (want && asOf.cancelledInPeriod && desire.estimatedPrice !== null) {
      costs.set(desire.currency, addPrices(costs.get(desire.currency) ?? 0, desire.estimatedPrice))
    }
  }
  return {
    cohort, created: cohort.active + cohort.cancelled + cohort.purchased,
    rejectionRate: percentage(cohort.cancelled, cohort.cancelled + cohort.purchased),
    cancelled: cancellationWaits.length, purchased: purchaseWaits.length, promoted, cooling,
    cancellationWait: average(cancellationWaits), purchaseWait: average(purchaseWaits),
    earlyCancellations, earlyRate: percentage(earlyCancellations, cancellationWaits.length),
    reasons: [...reasons].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)),
    costs: [...costs].sort(([a], [b]) => a.localeCompare(b)), months: [...months.values()],
  }
}
