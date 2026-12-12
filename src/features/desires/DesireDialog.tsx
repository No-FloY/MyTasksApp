import { useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { useDialog } from '@/components/ui/use-dialog'
import { CANCELLATION_LABELS, CANCELLATION_REASONS, type Desire, type DesireCategory, type DesireDraft } from '@/models/desire'
import { cancelDesire, createDesire, purchaseDesire } from '@/services/desire-service'
import { newItemTitles, optionalPrice, priorityLabels } from './desire-presentation'

export type DialogMode = { type: 'create'; category: DesireCategory } | { type: 'cancel' | 'purchase'; desire: Desire }

function draftFromForm(fields: FormData, category: DesireCategory): DesireDraft {
  const value = (name: string) => String(fields.get(name) ?? '').trim()
  const priority = value('priority')
  return {
    category, title: value('title'), description: value('description'), reason: value('reason'), notes: value('notes'),
    estimatedPrice: optionalPrice(value('price')), currency: value('currency').toUpperCase(), url: value('url'),
    group: value('group'), deadline: value('deadline') || null, priority: priority === 'high' || priority === 'low' ? priority : 'medium',
  }
}

function CreateFields({ category, id, coolingDays }: { category: DesireCategory; id: string; coolingDays: number }) {
  return <>
    <div className="task-field"><label htmlFor={id + '-name'}>Название</label><input id={id + '-name'} name="title" required autoFocus /></div>
    <div className="task-date-time-fields">
      <div className="task-field"><label htmlFor={id + '-price'}>Предполагаемая цена</label><input id={id + '-price'} name="price" type="text" inputMode="decimal" placeholder="Необязательно" /></div>
      <div className="task-field"><label htmlFor={id + '-currency'}>Валюта</label><input id={id + '-currency'} name="currency" defaultValue="RUB" list={id + '-codes'} required maxLength={3} pattern="[A-Za-z]{3}" title="Трёхбуквенный код валюты, например RUB" autoCapitalize="characters" />
        <datalist id={id + '-codes'}>{['RUB', 'USD', 'EUR', 'GBP', 'KZT', 'BYN', 'CNY'].map((code) => <option value={code} key={code} />)}</datalist></div>
    </div>
    {category === 'want' && <p className="desire-hint">Период обдумывания — {coolingDays} дн. с даты добавления.</p>}
    {category === 'necessary' && <div className="task-date-time-fields">
      <div className="task-field"><label htmlFor={id + '-priority'}>Приоритет</label><select id={id + '-priority'} name="priority" defaultValue="medium">{Object.entries(priorityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      <div className="task-field"><label htmlFor={id + '-group'}>Категория покупки</label><input id={id + '-group'} name="group" placeholder="Например, для дома" /></div>
    </div>}
    {category !== 'want' && <div className="task-field"><label htmlFor={id + '-deadline'}>{category === 'dream' ? 'Желаемый срок' : 'Желаемая дата покупки'}</label><input id={id + '-deadline'} name="deadline" type="date" /></div>}
    <details className="desire-extra-fields"><summary>Описание, ссылка и заметки</summary><div>
      <div className="task-field"><label htmlFor={id + '-description'}>Описание</label><textarea id={id + '-description'} name="description" rows={2} /></div>
      {category !== 'necessary' && <div className="task-field"><label htmlFor={id + '-reason'}>Почему хочется</label><textarea id={id + '-reason'} name="reason" rows={2} /></div>}
      <div className="task-field"><label htmlFor={id + '-url'}>Ссылка</label><input id={id + '-url'} name="url" type="url" placeholder="https://" /></div>
      <div className="task-field"><label htmlFor={id + '-notes'}>Заметки</label><textarea id={id + '-notes'} name="notes" rows={2} /></div>
    </div></details>
  </>
}

export function DesireDialog({ mode, coolingDays, onClose, onSaved, fallbackFocus }: {
  mode: DialogMode; coolingDays: number; onClose: () => void; onSaved: (item: Desire) => void; fallbackFocus: RefObject<HTMLButtonElement | null>
}) {
  const id = useId()
  const { dialogRef, close, closeAfterChange } = useDialog(onClose, fallbackFocus)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)
  const title = mode.type === 'create' ? newItemTitles[mode.category] : mode.type === 'purchase' ? 'Записать покупку' : 'Отказаться от желания'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current) return
    const fields = new FormData(event.currentTarget)
    saving.current = true
    setBusy(true)
    setError('')
    try {
      let item: Desire
      if (mode.type === 'create') item = await createDesire(draftFromForm(fields, mode.category))
      else if (mode.type === 'purchase') item = await purchaseDesire(mode.desire.id, optionalPrice(String(fields.get('actualPrice') ?? '')))
      else item = await cancelDesire(mode.desire.id, CANCELLATION_REASONS.find((reason) => reason === fields.get('cancellationReason')))
      onSaved(item)
      closeAfterChange()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить запись. Попробуйте ещё раз.')
      saving.current = false
      setBusy(false)
    }
  }
  return <dialog ref={dialogRef} className="task-dialog desire-dialog" aria-labelledby={id + '-heading'} onCancel={(event) => { event.preventDefault(); if (!saving.current) close() }}>
    <form onSubmit={(event) => { void submit(event) }}>
      <header className="task-dialog-heading"><h2 id={id + '-heading'}>{title}</h2>{mode.type !== 'create' && <p>{mode.desire.title}</p>}</header>
      <fieldset className="task-form-fields" disabled={busy}>
        {mode.type === 'create' && <CreateFields category={mode.category} id={id} coolingDays={coolingDays} />}
        {mode.type === 'purchase' && <div className="task-field"><label htmlFor={id + '-actual'}>Фактическая цена, {mode.desire.currency}</label><input id={id + '-actual'} name="actualPrice" type="text" inputMode="decimal" placeholder="Необязательно" /></div>}
        {mode.type === 'cancel' && <div className="task-field"><label htmlFor={id + '-reason'}>Причина отказа</label><select id={id + '-reason'} name="cancellationReason" defaultValue=""><option value="">Не указывать</option>{CANCELLATION_REASONS.map((reason) => <option key={reason} value={reason}>{CANCELLATION_LABELS[reason]}</option>)}</select></div>}
        {error && <p className="task-error" role="alert">{error}</p>}
      </fieldset>
      <footer className="task-dialog-footer"><Button type="button" variant="ghost" disabled={busy} onClick={close}>Назад</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Сохраняем…' : mode.type === 'cancel' ? 'Подтвердить отказ' : mode.type === 'purchase' ? 'Сохранить покупку' : 'Сохранить'}</Button></footer>
    </form>
  </dialog>
}
