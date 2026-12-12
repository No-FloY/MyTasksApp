import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { COOLING_DAYS, type CoolingDays } from '@/models/desire'
import { getCoolingDays, setCoolingDays } from '@/services/desire-service'
import { useDesireData } from './use-desire-data'
import './desires.css'

export function CoolingSettings({ disabled = false }: { disabled?: boolean }) {
  const { data: days, error, retry } = useDesireData(getCoolingDays)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const pending = useRef(false)
  const id = useId()
  async function save(value: CoolingDays) {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    setMessage('')
    setFailure('')
    try { await setCoolingDays(value); setMessage('Период обдумывания сохранён.') }
    catch (reason) { setFailure(reason instanceof Error ? reason.message : 'Не удалось сохранить период обдумывания.') }
    finally { setSaving(false); pending.current = false }
  }
  return <section className="settings-section cooling-settings" aria-labelledby={id + '-title'}>
    <h2 id={id + '-title'}>Желания и покупки</h2>
    <label htmlFor={id + '-days'}>Период обдумывания хотелки</label>
    <select id={id + '-days'} value={days ?? ''} disabled={disabled || days === null || saving} aria-describedby={id + '-help'}
      onChange={(event) => {
        const value = COOLING_DAYS.find((item) => String(item) === event.target.value)
        if (value) void save(value)
      }}>
      {days === null && <option value="">{error ? 'Недоступно' : 'Загружаем…'}</option>}
      {COOLING_DAYS.map((value) => <option key={value} value={value}>{value} {value === 3 ? 'дня' : 'дней'}</option>)}
    </select>
    <p id={id + '-help'} className="settings-hint">Этот срок применяется при добавлении или восстановлении хотелки. У уже начатого обдумывания сохраняется своя дата окончания.</p>
    {error && <div role="alert">Не удалось загрузить настройку. <Button type="button" onClick={retry} variant="ghost">Повторить загрузку</Button></div>}
    {failure && <p className="task-error" role="alert">{failure}</p>}
    {message && <p className="desire-feedback" role="status">{message}</p>}
  </section>
}
