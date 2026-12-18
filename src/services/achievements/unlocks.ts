import type { TaskTrackerDatabase } from '../../db/database'
import type { LocalDate } from '../../lib/local-date'
import type { AchievementProgress, AchievementUnlock } from '../../models/achievement'
import { achievements } from './catalog'
import { evaluateAchievements } from './evaluate'

export interface AchievementSnapshot {
  progress: AchievementProgress[]
  unlocks: AchievementUnlock[]
}

const targets = new Map(achievements.map(({ id, target }) => [id, target]))

export function newUnlocks(snapshot: AchievementSnapshot, today: LocalDate): AchievementUnlock[] {
  const saved = new Set(snapshot.unlocks.map(({ id }) => id))
  const awards: AchievementUnlock[] = []
  for (const { id, current, earnedOn } of snapshot.progress) {
    const target = targets.get(id)
    if (target === undefined || current < target || saved.has(id) || (earnedOn && earnedOn > today)) continue
    saved.add(id)
    awards.push({ id, earnedOn, detectedOn: today })
  }
  return awards
}

function sources(db: TaskTrackerDatabase) {
  return [db.habits, db.habitEntries, db.tasks, db.goals, db.desires, db.scoringConfigurations, db.achievementUnlocks]
}

async function snapshot(db: TaskTrackerDatabase, today: LocalDate): Promise<AchievementSnapshot> {
  const [habits, habitEntries, tasks, goals, desires, scoringConfigurations, unlocks] = await Promise.all([
    db.habits.toArray(), db.habitEntries.toArray(), db.tasks.toArray(), db.goals.toArray(),
    db.desires.toArray(), db.scoringConfigurations.toArray(), db.achievementUnlocks.toArray(),
  ])
  return { progress: evaluateAchievements({ habits, habitEntries, tasks, goals, desires, scoringConfigurations }, today), unlocks }
}

/** One read-only subscription covers all routes, including changes made by another tab. */
export function readAchievements(db: TaskTrackerDatabase, today: LocalDate) {
  return db.transaction('r', sources(db), () => snapshot(db, today))
}

/** Recheck candidates under the same lock as the insert. An import or a concurrent
 * edit may have replaced the entire history since the live query ran. */
export function saveNewAchievements(db: TaskTrackerDatabase, today: LocalDate): Promise<AchievementUnlock[]> {
  return db.transaction('rw', sources(db), async () => {
    const added = newUnlocks(await snapshot(db, today), today)
    if (added.length) await db.achievementUnlocks.bulkAdd(added)
    return added
  })
}
