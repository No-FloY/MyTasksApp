import { useState } from 'react'
import {
  BookOpen, CalendarCheck, CalendarDays, Check, ChevronDown, Droplets, Dumbbell, Flame, Footprints,
  Gamepad2, Languages, ListChecks, Medal, ShieldCheck, ShoppingBag, Target, Timer, Trophy, Utensils,
  type LucideIcon,
} from 'lucide-react'
import { achievements } from '@/services/achievements/catalog'
import type { AchievementDefinition, AchievementUnlock } from '@/models/achievement'
import { useAchievements } from './use-achievements'
import './achievements.css'

const icons: Record<string, LucideIcon> = {
  BookOpen, CalendarCheck, CalendarDays, Droplets, Dumbbell, Flame, Footprints, Gamepad2, Languages,
  ListChecks, ShieldCheck, ShoppingBag, Target, Timer, Trophy, Utensils,
}
const filters = ['Все', 'Полученные', 'В процессе', 'Не полученные'] as const
type Filter = typeof filters[number]
type Level = AchievementDefinition & { current: number; unlock: AchievementUnlock | undefined }
const numbers = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
const categories = [...new Set(achievements.map(item => item.category))]

function matches(level: Level, filter: Filter) {
  switch (filter) {
    case 'Все': return true
    case 'Полученные': return Boolean(level.unlock)
    case 'В процессе': return !level.unlock && level.current > 0
    case 'Не полученные': return !level.unlock
  }
}

function groupByName(levels: Level[]) {
  const groups = new Map<string, Level[]>()
  for (const level of levels) {
    const group = groups.get(level.group)
    if (group) group.push(level)
    else groups.set(level.group, [level])
  }
  return [...groups.values()]
}

function AwardDate({ unlock }: { unlock: AchievementUnlock }) {
  const date = unlock.earnedOn ?? unlock.detectedOn
  return <span className="achievement-date">{unlock.earnedOn ? 'Получено' : 'Обнаружено'}{' '}
    <time dateTime={date}>{date.split('-').reverse().join('.')}</time></span>
}

function MedalIcon({ level }: { level: Level }) {
  const Icon = icons[level.icon] ?? Medal
  return <span className="achievement-medal" data-unlocked={Boolean(level.unlock)} data-rarity={level.rarity} aria-hidden="true">
    <Icon size={20} strokeWidth={1.8} />
    {level.unlock && <span><Check size={11} strokeWidth={3} /></span>}
  </span>
}

function valueText(level: Level) {
  return numbers.format(level.current) + ' / ' + numbers.format(level.target)
}

function LevelRow({ level }: { level: Level }) {
  const { current, target, unlock } = level
  return <div className="achievement-level" data-achievement-id={level.id} data-unlocked={Boolean(unlock)}>
    <div className="achievement-title">
      <MedalIcon level={level} />
      <div>
        <h4>{level.title}</h4>
        <div className="achievement-meta">
          {level.rarity && <span>{level.rarity}</span>}
          {unlock && <AwardDate unlock={unlock} />}
        </div>
      </div>
    </div>
    <p>{level.description}</p>
    <div className="achievement-values">
      <span>{unlock ? 'Сейчас' : current > 0 ? 'В процессе' : 'Не получено'}</span>
      <strong>{valueText(level)}</strong>
    </div>
    <progress max={target} value={Math.min(current, target)} aria-label={level.title} aria-valuetext={valueText(level)} />
    {unlock && current < target && <p className="achievement-correction">Достижение сохранено. По текущим данным условие не выполнено.</p>}
  </div>
}

function AchievementCard({ levels, showCount }: { levels: Level[]; showCount: boolean }) {
  const featured = levels.find(item => !item.unlock) ?? levels.at(-1)!
  const others = levels.filter(item => item !== featured)
  return <article className="achievement-card" aria-label={featured.group}>
    {featured.group !== featured.title && <div className="achievement-group">{featured.group}
      {showCount && <span>Открыто {levels.filter(level => level.unlock).length} из {levels.length}</span>}
    </div>}
    <LevelRow level={featured} />
    {others.length > 0 && <details>
      <summary>Другие уровни <span>{others.length}</span><ChevronDown aria-hidden="true" size={16} /></summary>
      {others.map(level => <LevelRow key={level.id} level={level} />)}
    </details>}
  </article>
}

function Highlights({ title, levels, empty }: { title: string; levels: Level[]; empty: string }) {
  return <section className="achievement-highlights" aria-label={title}>
    <h2>{title}</h2>
    {levels.length ? <ul>{levels.slice(0, 3).map(level => <li key={level.id}>
      <MedalIcon level={level} />
      <div><strong>{level.title}</strong>
        {level.unlock ? <AwardDate unlock={level.unlock} /> : <span>{valueText(level)}</span>}
      </div>
    </li>)}</ul> : <p>{empty}</p>}
  </section>
}

function AchievementSummary({ levels }: { levels: Level[] }) {
  const earned = levels.filter(level => level.unlock)
    .sort((a, b) => (b.unlock!.earnedOn ?? b.unlock!.detectedOn).localeCompare(a.unlock!.earnedOn ?? a.unlock!.detectedOn))
  const percent = Math.round(100 * earned.length / levels.length)
  const next = groupByName(levels.filter(item => !item.unlock)).map(group => group[0]!)
    .sort((a, b) => b.current / b.target - a.current / a.target || a.target - b.target)
  return <div className="achievement-overview">
    <section className="achievement-total" aria-label="Прогресс коллекции">
      <span className="achievement-ring" style={{ backgroundImage: `conic-gradient(#ccdcad ${percent}%, #537361 0)` }}>
        <span>{percent}%</span>
      </span>
      <div>
        <h2><Trophy size={15} aria-hidden="true" />Получено</h2>
        <strong>{earned.length} <span>из {levels.length}</span></strong>
        <p>Каждый уровень считается отдельно</p>
      </div>
    </section>
    <Highlights title="Последние полученные" levels={earned} empty="Здесь появятся первые достижения." />
    <Highlights title="Ближайшие" levels={next} empty="Все достижения открыты." />
  </div>
}

export default function AchievementsPage() {
  const { progress, unlocks, loading, error } = useAchievements()
  const [filter, setFilter] = useState<Filter>('Все')
  const [category, setCategory] = useState('')
  const amounts = new Map(progress.map(row => [row.id, row.current]))
  const earned = new Map(unlocks.map(row => [row.id, row]))
  const levels = achievements.map(item => ({ ...item, current: amounts.get(item.id) ?? 0, unlock: earned.get(item.id) }))
  const visible = levels.filter(item => (!category || category === item.category) && matches(item, filter))
  return <div className="achievements-page">
    <h1>Достижения<span className="heading-dot" aria-hidden="true">.</span></h1>
    {error ? <p role="alert">{error}</p> : loading ? <p role="status">Проверяем достижения…</p> : <>
      <AchievementSummary levels={levels} />
      <section aria-label="Коллекция достижений" className="achievement-collection">
        <div className="achievement-heading">
          <h2>Коллекция <span aria-live="polite">{visible.length} из {levels.length}</span></h2>
          <select aria-label="Категория достижений" value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">Все категории</option>
            {categories.map(name => <option key={name}>{name}</option>)}
          </select>
        </div>
        <div className="achievement-filters" role="group" aria-label="Статус достижения">
          {filters.map(name => <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>)}
        </div>
        {categories.map(name => {
          const items = visible.filter(item => item.category === name)
          if (!items.length) return null
          return <section className="achievement-category" key={name} aria-label={name}>
            <h3>{name}</h3>
            <div className="achievement-grid">{groupByName(items).map(group =>
              <AchievementCard key={group[0]!.group} levels={group} showCount={filter === 'Все'} />)}</div>
          </section>
        })}
        {!visible.length && <div className="achievement-empty"><p>По выбранным условиям достижений пока нет.</p>
          <button type="button" onClick={() => { setCategory(''); setFilter('Все') }}>Показать все</button></div>}
      </section>
    </>}
  </div>
}
