import { useMemo, useState, type FormEvent } from 'react'
import { Bar, BarChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { LocalDate } from '@/lib/local-date'
import { displayPrice } from '@/lib/price'
import { CANCELLATION_LABELS, type Desire } from '@/models/desire'
import { calculateDesireAnalytics } from '@/services/desire-analytics'
import { getStatisticsPeriod } from '@/services/statistics/period-utils'
import './desire-analytics.css'

const presets = { week: 'Неделя', month: 'Месяц', '6m': 'Полгода', year: 'Год', custom: 'Произвольный' } as const
type Preset = keyof typeof presets
const formatNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const rate = (n: number | null) => n === null ? '—' : formatNumber.format(n) + '%'
const duration = (n: number | null) => n === null ? '—' : formatNumber.format(n) + ' дн.'
const outcomes = [
  { key: 'cancelled', name: 'Отменены', fill: '#ae795d' },
  { key: 'purchased', name: 'Куплены', fill: '#46715d' },
  { key: 'active', name: 'Ожидают решения', fill: '#afba9b' },
] as const

export function DesireAnalytics({ desires, today }: { desires: Desire[]; today: LocalDate }) {
  const [preset, setPreset] = useState<Preset>('month')
  const [custom, setCustom] = useState({ startDate: today as string, endDate: today as string })
  const [draft, setDraft] = useState(custom)
  const [error, setError] = useState('')
  const period = useMemo(() => getStatisticsPeriod(preset, today, custom), [preset, today, custom])
  const data = useMemo(() => calculateDesireAnalytics(desires, period), [desires, period])
  const chart = outcomes.map((row) => ({ ...row, value: data.cohort[row.key] }))
  const monthlyActivity = data.months.some((month) => month.created + month.cancelled > 0)
  function apply(event: FormEvent) {
    event.preventDefault()
    try { getStatisticsPeriod('custom', today, draft); setCustom(draft); setError('') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Проверьте даты периода.') }
  }
  return <section className="desire-analytics" aria-label="Аналитика желаний">
    <div className="desire-period"><label>Период аналитики<select value={preset} onChange={(event) => {
      setPreset(event.target.value as Preset); setError('')
    }}>{Object.entries(presets).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <p>{period.label}</p>
    </div>
    {preset === 'custom' && <form className="desire-period" onSubmit={apply}>
      <label>С<input type="date" max={today} value={draft.startDate} required onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} /></label>
      <label>По<input type="date" max={today} value={draft.endDate} required onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} /></label>
      <button type="submit">Показать</button>{error && <p role="alert">{error}</p>}
    </form>}
    <div className="desire-analysis-grid">
      <section className="desire-analysis-card"><h3>Доля отказа от хотелок</h3>
        <strong className="desire-figure" data-testid="desire-rejection">{rate(data.rejectionRate)}</strong>
        <p>Из {data.created} хотелок, созданных за период, окончательное решение принято по {data.cohort.purchased + data.cohort.cancelled}.</p>
        <div className="desire-outcomes">
          {data.created > 0 && <PieChart width={100} height={100} aria-hidden="true"><Pie data={chart} dataKey="value" innerRadius={30} outerRadius={46} stroke="none" isAnimationActive={false} /></PieChart>}
          <dl>{chart.map((row) => <div key={row.key}><dt><i style={{ backgroundColor: row.fill }} />{row.name}</dt><dd>{row.value}</dd></div>)}</dl>
        </div>
        <details><summary>Как считается доля</summary><p>Отменённые / (отменённые + купленные) × 100%. Статус берётся на конец периода. Переведённые в необходимое ждут решения до покупки или отмены.</p></details>
      </section>
      <section className="desire-analysis-card"><h3>Стоимость отменённых покупок</h3>
        {data.costs.length ? data.costs.map(([currency, value]) => <strong key={currency} className="desire-figure">{displayPrice(value, currency)}</strong>) : <p>Нет отменённых хотелок с указанной ценой.</p>}
        <p>Предполагаемая цена хотелок, отменённых за период и остававшихся отменёнными на его конец. Каждая вещь учтена один раз в своей валюте. Фактические сбережения могут отличаться.</p>
      </section>
      <section className="desire-analysis-card"><h3>Решения за период</h3><dl>
        <div><dt>Создано хотелок</dt><dd>{data.created}</dd></div><div><dt>Отмен хотелок</dt><dd>{data.cancelled}</dd></div>
        <div><dt>Переведено в необходимое</dt><dd>{data.promoted}</dd></div><div><dt>Куплено вещей</dt><dd>{data.purchased}</dd></div>
        <div><dt>На обдумывании к концу периода</dt><dd>{data.cooling}</dd></div>
        <div><dt>Среднее время до отказа</dt><dd>{duration(data.cancellationWait)}</dd></div>
        <div><dt>Среднее время до покупки</dt><dd>{duration(data.purchaseWait)}</dd></div>
        <div><dt>Отмены до конца обдумывания</dt><dd>{rate(data.earlyRate)}</dd></div>
      </dl><details><summary>Причины отмены</summary>{data.reasons.length ? <dl>{data.reasons.map(([key, n]) => <div key={key}><dt>{key === 'unspecified' ? 'Без причины' : CANCELLATION_LABELS[key]}</dt><dd>{n}</dd></div>)}</dl> : <p>За период отмен нет.</p>}
      <p>События относятся к дате решения. При повторном отказе после восстановления сохраняются обе отмены. Время считается от первого появления вещи.</p></details></section>
      <section className="desire-analysis-card"><h3>Хотелки по месяцам</h3>
      {monthlyActivity ? <>
        <div className="desire-bars" role="img" aria-label="Новые и отменённые хотелки по месяцам"><ResponsiveContainer width="100%" height={170} minWidth={0}>
          <BarChart data={data.months} margin={{ left: 0, right: 3, top: 10, bottom: 0 }}>
            <XAxis dataKey="month" tick={{ fontSize: 10 }} minTickGap={18} /><YAxis allowDecimals={false} width={26} tick={{ fontSize: 10 }} /><Tooltip />
            <Bar dataKey="created" name="Создано" fill="#46715d" isAnimationActive={false} /><Bar dataKey="cancelled" name="Отменено" fill="#ae795d" isAnimationActive={false} />
          </BarChart></ResponsiveContainer></div>
        <p>Зелёный — создано, терракотовый — отменено.</p>
        <details><summary>Числа по месяцам</summary><table><thead><tr><th>Месяц</th><th>Создано</th><th>Отменено</th></tr></thead><tbody>
          {data.months.map((row) => <tr key={row.month}><td>{row.month}</td><td>{row.created}</td><td>{row.cancelled}</td></tr>)}</tbody></table></details>
      </> : <p>За выбранный период новых хотелок и отмен нет.</p>}</section>
    </div>
  </section>
}
