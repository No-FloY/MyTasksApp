import { useSyncExternalStore } from 'react'
import type { AchievementSnapshot } from '@/services/achievements/unlocks'

type State = AchievementSnapshot & { loading: boolean; error: string | null }
let current: State = { unlocks: [], progress: [], loading: true, error: null }
const subscribers = new Set<() => void>()

function subscribe(onChange: () => void) {
  subscribers.add(onChange)
  return () => { subscribers.delete(onChange) }
}

export function publishAchievements(snapshot: AchievementSnapshot | null) {
  current = snapshot ? { ...snapshot, loading: false, error: null } : {
    unlocks: [], progress: [], loading: false, error: 'Не удалось прочитать достижения. Повторим попытку автоматически.',
  }
  subscribers.forEach((onChange) => onChange())
}

export function useAchievements() {
  return useSyncExternalStore(subscribe, () => current)
}
