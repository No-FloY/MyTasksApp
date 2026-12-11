import { Card } from '@/components/ui/card'
import type { DayScoreData } from '@/services/statistics/day-score'
import { StatisticsChart } from './StatisticsChart'
import { formatRate, formatStatisticsDate } from './format-statistics'
import { getScoreTrend } from './score-trend'

export function ScoreTrend({ days, includeYear }: { days: DayScoreData[]; includeYear: boolean }) {
  const trend = getScoreTrend(days)
  if (trend.points.filter((point) => point.value !== null).length < 2) return null
  const aggregate = trend.unit !== 'days'
  const title = trend.unit === 'months' ? 'Средняя оценка по месяцам' : trend.unit === 'weeks' ? 'Средняя оценка по неделям' : 'Оценка по дням'
  return <Card className="dashboard-panel dashboard-trend" data-testid="dashboard-trend">
    <div className="dashboard-panel-heading"><h2>Ритм периода</h2><span>{title}</span></div>
    <StatisticsChart data={trend.points} label={`${title} в выбранном периоде`} valueLabel={aggregate ? 'Средняя оценка' : 'Оценка дня'} unit="%" percent includeYear={includeYear} />
    {aggregate && <p className="dashboard-muted">Средние по дням с заполненностью от 50%. Неполные недели и месяцы ограничены выбранным периодом; пустые промежутки остаются без данных.</p>}
    <details className="statistics-table-details"><summary>{aggregate ? 'Средние и дневные оценки' : 'Дневные оценки и заполненность'}</summary><div className="statistics-table-scroll">
      {aggregate && <table className="statistics-week-table"><caption>{title}</caption><thead><tr><th scope="col">Период</th><th scope="col">Оценка</th><th scope="col">Учтено дней</th></tr></thead>
        <tbody>{trend.points.map((point) => <tr key={point.date}><th scope="row">{formatStatisticsDate(point.date, includeYear)} — {formatStatisticsDate(point.endDate, includeYear)}</th><td>{formatRate(point.value)}</td><td>{point.scoredDays} / {point.totalDays}</td></tr>)}</tbody>
      </table>}
      <table className="statistics-week-table"><caption>Оценки по отметкам и правилам завершённых дней. «Нет данных» не равно нулю.</caption><thead><tr><th scope="col">Дата</th><th scope="col">Оценка</th><th scope="col">Заполнено</th></tr></thead>
        <tbody>{days.map((day) => <tr key={day.date}><th scope="row">{formatStatisticsDate(day.date, includeYear)}</th><td>{formatRate(day.score)}</td><td>{formatRate(day.coverage)}</td></tr>)}</tbody>
      </table></div></details>
  </Card>
}
