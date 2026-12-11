import { liveQuery } from 'dexie'
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { useDialog } from '@/components/ui/use-dialog'
import { useLocalDate } from '@/hooks/use-local-date'
import { isLocalDate } from '@/lib/local-date'
import type { Habit } from '@/models/habit'
import { isObservationalHabit } from '@/models/habit-policy'
import { HABIT_WEIGHTS, type HabitScoringRule, type HabitWeight, type ScoringConfiguration } from '@/models/scoring'
import { getHabitScoringRule, getScoringConfigurationForDate } from '@/services/scoring-configuration'
import { getScoringConfigurations, saveScoringConfiguration, restoreDefaultScoringConfiguration } from '@/services/scoring-configuration-service'

const priorities: Record<HabitWeight, string> = { 0: 'Не участвует', 0.5: 'Низкий · 0,5', 1: 'Обычный · 1', 2: 'Высокий · 2', 3: 'Критический · 3' }
interface Draft { habitId: string; weight: HabitWeight; capEnabled: boolean; maximum: string }

function ScoringEditor({ habits, configurations, onClose, onSaved, fallbackFocus }: {
  habits: Habit[]; configurations: ScoringConfiguration[]; onClose: () => void; onSaved: () => void
  fallbackFocus: RefObject<HTMLButtonElement | null>
}) {
  const today = useLocalDate()
  const id = useId()
  const { dialogRef, close, closeAfterChange } = useDialog(onClose, fallbackFocus)
  const [effectiveFrom, setEffectiveFrom] = useState<string>(today)
  const [edits, setEdits] = useState<Record<string, Partial<Draft>>>({})
  const selectedVersion = getScoringConfigurationForDate(configurations, isLocalDate(effectiveFrom) ? effectiveFrom : today)
  // A future version can have different priorities. Carry only the fields the user actually edited.
  const drafts = habits.map((habit) => {
    const rule = getHabitScoringRule(habit, selectedVersion)
    const draft = { habitId: habit.id, weight: rule.weight, capEnabled: Boolean(rule.cap), maximum: String(rule.cap?.maximum ?? 60), ...edits[habit.id] }
    return { ...draft, capEnabled: draft.weight !== 0 && draft.capEnabled }
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  function change(habitId: string, values: Partial<Draft>) {
    setEdits((rows) => ({ ...rows, [habitId]: { ...rows[habitId], ...values } }))
    setError('')
  }
  async function save(defaults = false) {
    if (savingRef.current) return
    setError('')
    if (!isLocalDate(effectiveFrom) || effectiveFrom < today) { setError('Выберите сегодняшнюю или будущую дату начала действия.'); return }
    savingRef.current = true
    setSaving(true)
    try {
      if (defaults) await restoreDefaultScoringConfiguration(effectiveFrom)
      else {
        const rules: HabitScoringRule[] = drafts.map((draft) => {
          const habit = habits.find((item) => item.id === draft.habitId)!
          if (draft.capEnabled && (!draft.maximum.trim() || !Number.isFinite(Number(draft.maximum)))) throw new Error('Укажите максимальную оценку от 0 до 100%.')
          return { habitId: draft.habitId, weight: draft.weight,
            ...(draft.capEnabled ? { cap: { maximum: Number(draft.maximum), trigger: habit.type === 'duration' ? 'worst-rating' as const : 'failure' as const } } : {}) }
        })
        await saveScoringConfiguration(rules, effectiveFrom)
      }
      onSaved()
      closeAfterChange()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось сохранить правила. Попробуйте ещё раз.') }
    finally { savingRef.current = false; setSaving(false) }
  }
  function submit(event: FormEvent) { event.preventDefault(); void save() }
  return <dialog ref={dialogRef} className="task-dialog scoring-dialog" aria-labelledby={`${id}-title`} onCancel={(event) => { event.preventDefault(); if (!saving) close() }}>
    <form onSubmit={submit}>
      <h2 id={`${id}-title`}>Система оценки</h2>
      <p className="settings-hint">Приоритет меняет вес внутри категории. Категории равнозначны. Ограничение срабатывает только при известном отрицательном результате.</p>
      <label className="scoring-effective-date">Действует с<input aria-label="Дата начала действия правил" type="date" min={today} value={effectiveFrom} disabled={saving} onChange={(event) => setEffectiveFrom(event.target.value)} required /></label>
      <p className="settings-hint">Прошлые дни сохраняют прежние веса и ограничения. Для недельной цели правила выбираются на понедельник её недели.</p>
      <fieldset disabled={saving} className="scoring-rules">
        <legend className="sr-only">Приоритеты и ограничения привычек</legend>
        {habits.map((habit) => {
          const draft = drafts.find((row) => row.habitId === habit.id)!
          const excluded = isObservationalHabit(habit) || habit.type === 'rating'
          const capAvailable = !excluded && draft.weight > 0 && !(habit.schedule?.type === 'weekly' && habit.schedule.weekday === undefined)
          return <div key={habit.id} className="scoring-rule" data-scoring-habit={habit.id}>
            <h3>{habit.name}</h3>
            <label htmlFor={`${id}-${habit.id}-priority`}>Приоритет</label>
            <select id={`${id}-${habit.id}-priority`} aria-label={`Приоритет: ${habit.name}`} value={draft.weight} disabled={excluded} onChange={(event) => {
              const weight = HABIT_WEIGHTS.find((value) => String(value) === event.target.value)!
              change(habit.id, { weight, ...(weight === 0 ? { capEnabled: false } : {}) })
            }}>{HABIT_WEIGHTS.map((weight) => <option key={weight} value={weight}>{priorities[weight]}</option>)}</select>
            {excluded ? <p className="settings-hint">{isObservationalHabit(habit) ? 'Нейтральное наблюдение: вне оценки и заполненности.' : 'Для этого типа пока не задана шкала.'}</p>
              : capAvailable ? <>
                <label className="scoring-cap-toggle"><input type="checkbox" checked={draft.capEnabled} onChange={(event) => change(habit.id, { capEnabled: event.target.checked })} />Ограничивать оценку дня</label>
                {draft.capEnabled && <label>Максимальная оценка, %<input aria-label={`Ограничение: ${habit.name}`} type="number" min="0" max="100" step="1" value={draft.maximum} onChange={(event) => change(habit.id, { maximum: event.target.value })} required /><small>{habit.type === 'duration' ? 'При худшей категории времени.' : habit.type === 'amount' ? 'Если цель завершённого дня не достигнута.' : 'При отрицательной отметке.'}</small></label>}
              </> : draft.weight > 0 && <p className="settings-hint">Дневное ограничение недоступно для недельной цели без назначенного дня.</p>}
          </div>
        })}
      </fieldset>
      {error && <p className="task-error" role="alert">{error}</p>}
      <div className="task-dialog-actions"><Button variant="ghost" type="button" disabled={saving} onClick={close}>Отмена</Button><Button type="submit" disabled={saving}>{saving ? 'Сохраняем…' : 'Сохранить правила'}</Button></div>
      <Button type="button" variant="outline" disabled={saving} onClick={() => { void save(true) }}>Стандартные правила с выбранной даты</Button>
    </form>
  </dialog>
}

export function ScoringSettings({ habits, disabled }: { habits: Habit[]; disabled: boolean }) {
  const today = useLocalDate()
  const trigger = useRef<HTMLButtonElement>(null)
  const [configurations, setConfigurations] = useState<ScoringConfiguration[] | null>(null)
  const [readError, setReadError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    const subscription = liveQuery(getScoringConfigurations).subscribe({ next: (rows) => { setConfigurations(rows); setReadError(false) }, error: () => setReadError(true) })
    return () => subscription.unsubscribe()
  }, [attempt])
  const active = getScoringConfigurationForDate(configurations ?? [], today)
  return <section className="settings-section scoring-settings" aria-labelledby="scoring-settings-title">
    <h2 id="scoring-settings-title">Система оценки</h2>
    <p className="settings-hint">{active ? `Действуют правила с ${active.effectiveFrom}.` : 'Стандартные правила: обычный приоритет, без ограничителей.'} История изменений сохраняется.</p>
    <Button ref={trigger} variant="outline" disabled={disabled || configurations === null || readError} onClick={() => setEditing(true)}>Настроить оценку</Button>
    {readError && <p role="alert">Не удалось загрузить правила. <Button variant="ghost" onClick={() => setAttempt((value) => value + 1)}>Повторить загрузку правил</Button></p>}
    {message && <p role="status">{message}</p>}
    {(configurations?.length ?? 0) > 0 && <details><summary>История правил · {configurations!.length}</summary><ul>{[...configurations!].reverse().map((item) => <li key={item.id}>С {item.effectiveFrom} · {item.rules.length === 0 ? 'стандартные правила' : `${item.rules.length} настроек`}{item.effectiveFrom > today ? ' · запланированы' : ''}</li>)}</ul></details>}
    {editing && configurations && <ScoringEditor habits={habits} configurations={configurations} fallbackFocus={trigger} onClose={() => setEditing(false)} onSaved={() => setMessage('Правила сохранены. Прошлая история не изменена.')} />}
  </section>
}
