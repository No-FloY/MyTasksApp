import type { StatisticsDashboard } from '@/services/statistics/statistics-service'
import { formatRate } from './format-statistics'

export function PeriodComparison({ data }: { data: StatisticsDashboard }) {
  const comparison = data.advanced.comparison
  const delta = comparison.difference
  return <div className="period-comparison" data-testid="period-comparison">
    <strong>{delta === null ? 'Для сравнения пока мало данных' : `${delta > 0 ? '+' : ''}${Number(delta.toFixed(1)).toLocaleString('ru-RU')} п. п.`}</strong>
    <span>к предыдущему сопоставимому периоду</span>
    <details><summary>Периоды сравнения</summary><p>{comparison.current.label}: {formatRate(comparison.currentScore)}<br />{comparison.previous.label}: {formatRate(comparison.previousScore)}</p>
      <p>По {comparison.count} календарных дней. В каждом периоде не менее половины дней должны иметь заполненность от 50%. Разница указана в процентных пунктах. Для месяца сравниваются одинаковые первые дни; для недели — одинаковые дни недели.</p></details>
  </div>
}

export function AdvancedInsights({ data }: { data: StatisticsDashboard }) {
  const metrics = data.advanced
  return <details className="statistics-table-details advanced-insights"><summary>Стабильность и качество данных</summary>
    <dl className="dashboard-facts">
      <div><dt>Наиболее стабильная привычка</dt><dd>{metrics.stableHabit ? `${metrics.stableHabit.habit.name} · ${formatRate(metrics.stableHabit.rate)}` : 'Недостаточно данных'}</dd></div>
      <div><dt>Наиболее проблемная привычка</dt><dd>{metrics.problematicHabit ? `${metrics.problematicHabit.habit.name} · ${formatRate(metrics.problematicHabit.rate)}` : 'Недостаточно данных'}</dd></div>
      <div><dt>Дни с высокой оценкой · от 75%</dt><dd>{metrics.highDays}</dd></div><div><dt>Дни с низкой оценкой · ниже 40%</dt><dd>{metrics.lowDays}</dd></div>
      <div><dt>Средняя заполненность</dt><dd>{formatRate(data.dashboard.averageCoverage)}</dd></div>
      <div><dt>Явные результаты</dt><dd>{metrics.explicitCount} · {formatRate(metrics.explicitShare)}</dd></div>
      <div><dt>По правилам пропусков</dt><dd>{metrics.inferredCount} · {formatRate(metrics.inferredShare)}</dd></div>
    </dl><p className="dashboard-muted">Дни с заполненностью ниже 50% не получают метку высокого или низкого результата. Доли источников относятся к известным показателям дневной оценки. Кофе исключён. Стабильность — доля положительных среди положительных и отрицательных результатов; неизвестные и нейтральные исключены.</p>
  </details>
}
