import {
  CalendarDays,
  ChartNoAxesCombined,
  CircleCheck,
  ListTodo,
  Medal,
  Settings2,
  ShoppingBag,
  Target,
} from 'lucide-react'

export const navigation = [
  { id: 'today', label: 'Сегодня', icon: CircleCheck },
  { id: 'calendar', label: 'Календарь', icon: CalendarDays },
  { id: 'tasks', label: 'Задачи', icon: ListTodo },
  { id: 'goals', label: 'Цели', icon: Target },
  { id: 'statistics', label: 'Статистика', icon: ChartNoAxesCombined },
  { id: 'settings', label: 'Настройки', icon: Settings2 },
  { id: 'desires', label: 'Желания и покупки', icon: ShoppingBag },
  { id: 'achievements', label: 'Достижения', icon: Medal, extra: true },
] as const

export type PageId = (typeof navigation)[number]['id']

export function getCurrentPage(): PageId {
  const hash = window.location.hash.slice(1).split('?')[0]
  return navigation.find((page) => page.id === hash)?.id ?? 'today'
}
