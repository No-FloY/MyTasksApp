import { ExternalLink } from 'lucide-react'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import type { LocalDate } from '@/lib/local-date'
import { CANCELLATION_LABELS, type Desire } from '@/models/desire'
import { getCoolingProgress } from '@/services/desire-service'
import { desireAgeDays } from '@/services/desire-validation'
import { categoryLabels, displayDate, displayPrice, priorityLabels } from './desire-presentation'

const eventLabels = { created: 'Добавлено', promoted: 'Переведено в необходимое', cancelled: 'Отменено', restored: 'Восстановлено', purchased: 'Куплено' }
export type DesireAction = 'cancel' | 'purchase' | 'promote' | 'restore'

export function DesireCard({ item, today, busy, onAction }: {
  item: Desire; today: LocalDate; busy: boolean; onAction: (item: Desire, action: DesireAction) => void
}) {
  const id = useId()
  const cooling = getCoolingProgress(item, today)
  const last = item.history.at(-1)
  const waitingDays = last ? desireAgeDays(item.createdDate, last.date) : 0
  const price = item.actualPrice ?? item.estimatedPrice
  return <article className="desire-card" aria-labelledby={id + '-title'} data-desire-id={item.id}>
    <header className="desire-card-heading"><h3 id={id + '-title'}>{item.title}</h3>
      {price !== null && <span className="desire-price" aria-label={(item.actualPrice !== null ? 'Фактическая цена ' : 'Предполагаемая цена ') + displayPrice(price, item.currency)}>
        {item.actualPrice === null && <span aria-hidden="true">≈ </span>}{displayPrice(price, item.currency)}</span>}
    </header>
    <div className="desire-card-meta">
      {item.category === 'necessary' && item.status === 'active' ? <><span className={'task-priority priority-' + item.priority}>{priorityLabels[item.priority]} приоритет</span>{item.group && <span>{item.group}</span>}</>
        : <span>{categoryLabels[item.originalCategory]}</span>}
      <span>Добавлено <time dateTime={item.createdDate}>{displayDate(item.createdDate)}</time></span>
      {item.deadline && <span>{item.category === 'necessary' ? 'Покупка к ' : 'Срок — '}<time dateTime={item.deadline}>{displayDate(item.deadline)}</time></span>}
    </div>
    {cooling && <section className="desire-cooling" aria-label="Обдумывание">
      <div className="desire-cooling-heading"><span>{cooling.remaining > 0 ? 'Обдумывание' : 'Период обдумывания завершён'}</span><strong>{cooling.elapsed} из {cooling.days} дн.</strong></div>
      <progress value={cooling.percent} max={100} aria-label="Период обдумывания" />
      <p id={id + '-cooling'}>{cooling.remaining > 0 ? `Осталось ${cooling.remaining} дн. Перевод доступен с ` : 'Перевод доступен с '}<time dateTime={cooling.endDate}>{displayDate(cooling.endDate)}</time>.</p>
    </section>}
    {item.status !== 'active' && last && <p className="desire-outcome">{eventLabels[last.type]} <time dateTime={last.date}>{displayDate(last.date)}</time> · {waitingDays} дн. с появления желания
      {last.type === 'cancelled' && last.reason && <span>{CANCELLATION_LABELS[last.reason]}</span>}</p>}
    <details className="desire-detail"><summary>Подробности и история</summary>
      <dl>
        {item.description && <div><dt>Описание</dt><dd>{item.description}</dd></div>}
        {item.reason && <div><dt>Почему хочется</dt><dd>{item.reason}</dd></div>}
        {item.notes && <div><dt>Заметки</dt><dd>{item.notes}</dd></div>}
        {item.url && <div><dt>Ссылка</dt><dd><a href={item.url} target="_blank" rel="noopener noreferrer">Открыть ссылку <ExternalLink size={14} aria-hidden="true" /></a></dd></div>}
        <div><dt>Исходная категория</dt><dd>{categoryLabels[item.originalCategory]}</dd></div>
        {item.estimatedPrice !== null && <div><dt>Предполагаемая цена</dt><dd>{displayPrice(item.estimatedPrice, item.currency)}</dd></div>}
        {item.status === 'purchased' && <div><dt>Фактическая цена</dt><dd>{item.actualPrice === null ? 'Не указана' : displayPrice(item.actualPrice, item.currency)}</dd></div>}
      </dl>
      <ol aria-label="История желания">{item.history.map((event, index) => <li key={index}><time dateTime={event.date}>{displayDate(event.date)}</time><span>{eventLabels[event.type]}
        {event.type === 'cancelled' && event.reason && ' · ' + CANCELLATION_LABELS[event.reason]}
        {(event.type === 'created' || event.type === 'restored') && event.coolingDays && ` · обдумывание ${event.coolingDays} дн.`}</span></li>)}</ol>
    </details>
    {item.status !== 'purchased' && <div className="desire-actions">
      {item.status === 'cancelled' ? <Button type="button" disabled={busy} variant="outline" onClick={() => onAction(item, 'restore')}>Восстановить</Button> : <>
        {cooling && <Button type="button" variant="outline" disabled={busy || cooling.remaining > 0} aria-describedby={id + '-cooling'} onClick={() => onAction(item, 'promote')}>В необходимое</Button>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => onAction(item, 'purchase')}>Отметить покупку</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onAction(item, 'cancel')}>Отказаться</Button>
      </>}
    </div>}
  </article>
}
