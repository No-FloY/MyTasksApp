import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useHashParam } from '@/hooks/use-hash-param'
import { useLocalDate } from '@/hooks/use-local-date'
import type { Desire } from '@/models/desire'
import { getCoolingDays, getDesires, promoteDesire, restoreDesire } from '@/services/desire-service'
import { DesireAnalytics } from './DesireAnalytics'
import { DesireCard, type DesireAction } from './DesireCard'
import { DesireDialog, type DialogMode } from './DesireDialog'
import { addItemLabels } from './desire-presentation'
import { useDesireData } from './use-desire-data'
import '@/features/tasks/tasks.css'
import './desires.css'

const views = [
  { key: 'dream', label: 'Мечты', empty: 'Пока нет мечтаний.' },
  { key: 'want', label: 'Хотелки', empty: 'Пока нет хотелок на обдумывании.' },
  { key: 'necessary', label: 'Необходимое', empty: 'Список необходимых покупок пока пуст.' },
  { key: 'cancelled', label: 'Отменённые', empty: 'Отменённых желаний пока нет.' },
  { key: 'purchased', label: 'Купленные', empty: 'Купленных вещей пока нет.' },
  { key: 'analytics', label: 'Аналитика', empty: '' },
] as const
type View = typeof views[number]['key']
function openView(view: View) { window.location.hash = 'desires?view=' + view }
async function readWishlist() {
  const [desires, coolingDays] = await Promise.all([getDesires(), getCoolingDays()])
  return { desires, coolingDays }
}

export default function DesiresPage() {
  const today = useLocalDate()
  const selected = useHashParam('view')
  const view = views.find((item) => item.key === selected) ?? views[1]
  const category = view.key === 'dream' || view.key === 'want' || view.key === 'necessary' ? view.key : null
  const { data, error, retry } = useDesireData(readWishlist)
  const [dialog, setDialog] = useState<DialogMode | null>(null)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const tabRef = useRef<HTMLButtonElement>(null)
  const rows = data?.desires.filter((item) => category ? item.category === category && item.status === 'active' : item.status === view.key) ?? []

  function showResult(item: Desire) {
    const last = item.history.at(-1)?.type
    const message = { created: 'Добавлено', cancelled: 'Отменено', purchased: 'Покупка сохранена', restored: 'Восстановлено', promoted: 'Переведено в необходимое' }
    setMessage(`${last ? message[last] : 'Сохранено'} · ${item.title}`)
    openView(item.status === 'active' ? item.category : item.status)
  }
  async function act(item: Desire, action: DesireAction) {
    if (pending.current) return
    setMessage('')
    setFailure('')
    if (action === 'cancel' || action === 'purchase') { setDialog({ type: action, desire: item }); return }
    pending.current = true
    setBusy(true)
    try {
      const updated = action === 'restore' ? await restoreDesire(item.id) : await promoteDesire(item.id)
      showResult(updated)
      requestAnimationFrame(() => tabRef.current?.focus())
    } catch (reason) { setFailure(reason instanceof Error ? reason.message : 'Не удалось сохранить изменение.') }
    finally { pending.current = false; setBusy(false) }
  }
  return <div className="desires-page">
    <header className="tasks-page-heading"><div><h1>Желания и покупки<span className="heading-dot" aria-hidden="true">.</span></h1></div>
      {category && <Button disabled={!data || busy} onClick={() => { setMessage(''); setFailure(''); setDialog({ type: 'create', category }) }}><Plus size={18} aria-hidden="true" />{addItemLabels[category]}</Button>}
    </header>
    <div className="desire-tabs" role="tablist" aria-label="Представления желаний">{views.map((item, index) =>
      <button key={item.key} id={'desire-tab-' + item.key} role="tab" ref={item.key === view.key ? tabRef : undefined} aria-selected={item.key === view.key}
        aria-controls="desire-panel" tabIndex={item.key === view.key ? 0 : -1}
        onClick={() => { setFailure(''); setMessage(''); openView(item.key) }}
        onKeyDown={(event) => {
          const next = event.key === 'ArrowRight' ? (index + 1) % views.length : event.key === 'ArrowLeft' ? (index + views.length - 1) % views.length
            : event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1 : -1
          if (next < 0) return
          event.preventDefault()
          document.getElementById('desire-tab-' + views[next]!.key)?.focus()
          setFailure(''); setMessage(''); openView(views[next]!.key)
        }}>{item.label}</button>)}</div>
    {message && <p className="desire-feedback" role="status">{message}</p>}
    {failure && <p className="task-error" role="alert">{failure}</p>}
    <section id="desire-panel" role="tabpanel" aria-labelledby={'desire-tab-' + view.key} tabIndex={0}>
      {error ? <div className="task-read-state task-read-error" role="alert"><p>Не удалось загрузить желания.</p><Button variant="outline" onClick={retry}>Повторить загрузку</Button></div>
        : !data ? <p className="task-read-state" role="status">Загружаем желания…</p>
        : view.key === 'analytics' ? <DesireAnalytics desires={data.desires} today={today} />
        : <><header className="desire-list-title"><h2>{view.label}</h2><span>{rows.length}</span></header>
          {rows.length ? <ul className="desire-list">{rows.map((item) => <li key={item.id}><DesireCard item={item} today={today} busy={busy} onAction={(item, action) => { void act(item, action) }} /></li>)}</ul>
            : <p className="task-empty">{view.empty}</p>}</>}
    </section>
    {dialog && data && <DesireDialog mode={dialog} coolingDays={data.coolingDays} fallbackFocus={tabRef} onClose={() => setDialog(null)} onSaved={showResult} />}
  </div>
}
