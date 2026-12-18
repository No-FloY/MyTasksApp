import { lazy, Suspense } from 'react'
import { AppLayout } from '@/components/layout/AppLayout'
import { TodayPage } from '@/features/today/TodayPage'
import { useCurrentPage } from '@/hooks/use-current-page'
import { AchievementMonitor } from '@/features/achievements/AchievementMonitor'

const StatisticsPage = lazy(() => import('@/features/statistics/StatisticsPage'))
const CalendarPage = lazy(() => import('@/features/calendar/CalendarPage'))
const TasksPage = lazy(() => import('@/features/tasks/TasksPage'))
const GoalsPage = lazy(() => import('@/features/goals/GoalsPage'))
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'))
const DesiresPage = lazy(() => import('@/features/desires/DesiresPage'))
const AchievementsPage = lazy(() => import('@/features/achievements/AchievementsPage'))

export default function App() {
  const currentPage = useCurrentPage()

  return (
    <AppLayout currentPage={currentPage}>
      <AchievementMonitor />
      {currentPage === 'today' ? <TodayPage /> : currentPage === 'statistics'
        ? <Suspense fallback={<p role="status">Загружаем статистику…</p>}><StatisticsPage /></Suspense>
        : currentPage === 'calendar'
          ? <Suspense fallback={<p role="status">Загружаем календарь…</p>}><CalendarPage /></Suspense>
          : currentPage === 'tasks'
            ? <Suspense fallback={<p role="status">Загружаем задачи…</p>}><TasksPage /></Suspense>
          : currentPage === 'goals'
            ? <Suspense fallback={<p role="status">Загружаем цели…</p>}><GoalsPage /></Suspense>
          : currentPage === 'desires'
            ? <Suspense fallback={<p role="status">Загружаем желания и покупки…</p>}><DesiresPage /></Suspense>
          : currentPage === 'achievements'
            ? <Suspense fallback={<p role="status">Загружаем достижения…</p>}><AchievementsPage /></Suspense>
        : <Suspense fallback={<p role="status">Загружаем настройки…</p>}><SettingsPage /></Suspense>}
    </AppLayout>
  )
}
