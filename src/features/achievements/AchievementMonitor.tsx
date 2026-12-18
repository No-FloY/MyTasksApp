import { liveQuery, type Subscription } from 'dexie'
import { Award } from 'lucide-react'
import { useEffect, useState } from 'react'
import { db, initializeDatabase } from '@/db/database'
import { useLocalDate } from '@/hooks/use-local-date'
import { achievements } from '@/services/achievements/catalog'
import { newUnlocks, readAchievements, saveNewAchievements } from '@/services/achievements/unlocks'
import { publishAchievements } from './use-achievements'

export function AchievementMonitor() {
  const today = useLocalDate()
  const [notice, setNotice] = useState<{ text: string } | null>(null)

  useEffect(() => {
    let active = true
    let subscription: Subscription | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    function failed() {
      if (!active || retry !== undefined) return
      subscription?.unsubscribe()
      publishAchievements(null)
      retry = setTimeout(start, 5000)
    }
    async function start() {
      retry = undefined
      try {
        await initializeDatabase()
        if (!active) return
        subscription = liveQuery(() => readAchievements(db, today)).subscribe({
          next(snapshot) {
            if (!active) return
            if (!newUnlocks(snapshot, today).length) {
              publishAchievements(snapshot)
              return
            }
            // A successful insert wakes this same subscription. Notify only in
            // the tab that committed the rows, never when replaying saved history.
            void saveNewAchievements(db, today).then((added) => {
              if (!active || added.length === 0) return
              const first = achievements.find(({ id }) => id === added[0]?.id)
              setNotice({ text: added.length === 1 && first
                ? 'Новое достижение: ' + first.title : 'Получено достижений: ' + added.length })
            }).catch(failed)
          },
          error: failed,
        })
      } catch { failed() }
    }
    void start()
    return () => { active = false; clearTimeout(retry); subscription?.unsubscribe() }
  }, [today])

  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(null), 5200)
    return () => clearTimeout(timeout)
  }, [notice])

  return notice && <div role="status" data-testid="achievement-notice" className="achievement-notice">
    <Award size={21} aria-hidden="true" />{notice.text}
  </div>
}
