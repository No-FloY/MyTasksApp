import { useRef, useState, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { useDialog } from '@/components/ui/use-dialog'
import type { StatisticsDashboard } from '@/services/statistics/statistics-service'
import type { HabitStreakAnalysis, Streak } from '@/services/statistics/advanced-streaks'
import { AmountStatisticsCard } from './AmountStatisticsCard'
import { DurationStatisticsCard } from './DurationStatisticsCard'
import { formatStatisticsDate } from './format-statistics'

function runLabel(run: Streak | null) { return run ? `${run.length} ${run.unit === 'weeks' ? 'нед.' : 'дн.'}` : 'Нет серии' }

function HabitDetail({ analysis, data, onClose, fallbackFocus }: {
  analysis: HabitStreakAnalysis; data: StatisticsDashboard; onClose: () => void; fallbackFocus: RefObject<HTMLButtonElement | null>
}) {
  const { dialogRef, close } = useDialog(onClose, fallbackFocus)
  const amount = data.amounts.find((item) => item.habit.id === analysis.habit.id)
  const duration = data.durations.find((item) => item.habit.id === analysis.habit.id)
  return <dialog ref={dialogRef} className="task-dialog habit-analysis-dialog" aria-labelledby="habit-analysis-title" onCancel={(event) => { event.preventDefault(); close() }}>
    <h2 id="habit-analysis-title">{analysis.habit.name}</h2><p>{data.period.label}</p>
    <dl className="dashboard-facts">
      {([['Текущая положительная', analysis.currentPositive], ['Текущая отрицательная', analysis.currentNegative], ['Рекордная положительная', analysis.recordPositive], ['Рекордная отрицательная', analysis.recordNegative]] as const).map(([label, run]) => <div key={label}><dt>{label}</dt><dd>{runLabel(run)}{run && <small>{formatStatisticsDate(run.startDate, true)} — {formatStatisticsDate(run.endDate, true)}</small>}</dd></div>)}
      <div><dt>Положительные результаты</dt><dd>{analysis.positive}</dd></div><div><dt>Отрицательные результаты</dt><dd>{analysis.negative}</dd></div>
      <div><dt>Нейтральные / неизвестные</dt><dd>{analysis.neutral} / {analysis.unknown}</dd></div>
    </dl>
    <p className="dashboard-muted">Текущие серии — на конец периода с предшествующей историей. Рекорды — в его границах. Неизвестный и нейтральный результат прерывают серию. Незавершённый день без записи её сохраняет. Для недельных рекордов учитываются полные недели.</p>
    {amount && <AmountStatisticsCard data={amount} />}{duration && <DurationStatisticsCard data={duration} />}
    <Button onClick={close}>Закрыть статистику привычки</Button>
  </dialog>
}

export function StreakHighlights({ data }: { data: StatisticsDashboard }) {
  const [mode, setMode] = useState<'current' | 'records'>('current')
  const [unit, setUnit] = useState<'days' | 'weeks'>('days')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const fallbackFocus = useRef<HTMLButtonElement>(null)
  const streaks = data.advanced.streaks
  const selected = streaks.habits.find((item) => item.habit.id === selectedId)
  const groups = streaks[mode][unit]
  return <section className="streak-highlights" aria-label="Лучшие и худшие серии" data-testid="streak-highlights">
    <div className="streak-toolbar"><div className="streak-mode" aria-label="Вид серий">
      <button ref={fallbackFocus} aria-pressed={mode === 'current'} onClick={() => setMode('current')}>Текущие серии</button>
      <button aria-pressed={mode === 'records'} onClick={() => setMode('records')}>Рекорды</button>
    </div><select aria-label="Единица серий" value={unit} onChange={(event) => setUnit(event.target.value === 'weeks' ? 'weeks' : 'days')}><option value="days">По дням</option><option value="weeks">По неделям</option></select></div>
    <div className="streak-cards">{(['positive', 'negative'] as const).map((polarity) => {
      const leader = groups[polarity][0]
      return <button key={polarity} className={`streak-card streak-${polarity}`} data-testid={`streak-${polarity}`} disabled={!leader} onClick={() => leader && setSelectedId(leader.habit.id)}>
        <span>{polarity === 'positive' ? 'Лучшая серия' : 'Худшая серия'}</span><strong>{runLabel(leader?.streak ?? null)}</strong>
        <span>{leader?.habit.name ?? 'Недостаточно данных'}</span>
        {leader && <small>{leader.streak.ongoing ? 'Продолжается на выбранную дату' : `${formatStatisticsDate(leader.streak.startDate)} — ${formatStatisticsDate(leader.streak.endDate)}`}</small>}
      </button>
    })}</div>
    <p className="streak-context">{mode === 'current' ? `На ${formatStatisticsDate(streaks.asOfDate, true)}, с учётом предшествующей истории.` : 'Рекорды только за выбранный период.'} {unit === 'weeks' && 'Недельные цели считаются отдельно.'}</p>
    {selected && <HabitDetail analysis={selected} data={data} onClose={() => setSelectedId(null)} fallbackFocus={fallbackFocus} />}
  </section>
}
