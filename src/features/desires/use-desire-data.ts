import { liveQuery, type Subscription } from 'dexie'
import { useEffect, useState } from 'react'
import { initializeDatabase } from '@/db/database'

export function useDesireData<T>(read: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ attempt: number; data: T } | { attempt: number; error: true } | null>(null)
  useEffect(() => {
    let active = true
    let subscription: Subscription | undefined
    const fail = () => { if (active) setState({ attempt, error: true }) }
    void initializeDatabase().then(() => {
      if (active) subscription = liveQuery(read).subscribe({ next: (data) => { if (active) setState({ attempt, data }) }, error: fail })
    }).catch(fail)
    return () => { active = false; subscription?.unsubscribe() }
  }, [read, attempt])
  const current = state?.attempt === attempt ? state : null
  return { data: current && 'data' in current ? current.data : null, error: Boolean(current && 'error' in current), retry: () => setAttempt((value) => value + 1) }
}
