import { expect, test, type Page } from '@playwright/test'
import { downloadBackup, expectNoOverflow, fixture, instant, readDatabase, restoreBackup } from '../scripts/pwa-test/helpers'
import { isLocalDate } from '../src/lib/local-date'
import type { BooleanHabitEntry } from '../src/models/habit-entry'

function mark(habitId: string, day: number, status: BooleanHabitEntry['status']): BooleanHabitEntry {
  const date = `2026-10-${day}`
  if (!isLocalDate(date)) throw new Error('Invalid fixture date')
  const timestamp = `${date}T09:00:00.000Z`
  return { habitId, date, status, type: 'boolean', createdAt: timestamp, updatedAt: timestamp }
}

async function restoreOctoberHistory(page: Page) {
  const { habits, tasks, goals, goalMilestones } = fixture()
  const tracked = new Set(['english', 'reading', 'breakfast', 'early-rising', 'coffee', 'cleaning'])
  const legacy = { app: 'zadachnik', formatVersion: 4, exportedAt: instant.toISOString(), data: {
    habits: habits.map((habit) => ({ ...habit, missingDataPolicy: 'manual', archivedAt: tracked.has(habit.id) ? null : '2026-10-02T09:00:00.000Z' })),
    habitEntries: [
      ...[19, 20, 21, 22, 23].map((day) => mark('english', day, 'success')),
      ...[21, 22, 23].map((day) => mark('reading', day, 'failure')),
      ...[22, 23].map((day) => mark('breakfast', day, 'success')),
      ...[12, 19].map((day) => mark('cleaning', day, 'success')),
      ...[17, 18, 19, 20, 21, 22, 23].map((day) => mark('coffee', day, 'success')),
    ], tasks, goals, goalMilestones,
  } }
  await page.clock.setFixedTime(instant)
  await page.goto('/#settings')
  await restoreBackup(page, legacy)
  expect((await readDatabase(page)).scoringConfigurations).toEqual([])
}

async function scoringEditor(page: Page) {
  await page.getByRole('button', { name: 'Настроить оценку', exact: true }).click()
  return page.getByRole('dialog', { name: 'Система оценки', exact: true })
}

test('applies dated priorities and a cap today, preserves yesterday, and restores the saved version from backup', async ({ page }) => {
  await restoreOctoberHistory(page)
  await page.goto('/#today')
  await expect(page.getByTestId('day-score-value')).toHaveText('75%')
  await expect(page.getByTestId('day-filled')).toHaveText('3 / 4')
  await page.goto('/#settings')
  const editor = await scoringEditor(page)
  await expect(editor.locator('[data-scoring-habit="coffee"] select')).toBeDisabled()
  await editor.locator('[data-scoring-habit="early-rising"] select').selectOption('0')
  const reading = editor.locator('[data-scoring-habit="reading"]')
  await reading.getByRole('combobox').selectOption('3')
  await reading.getByRole('checkbox').check()
  await reading.getByRole('spinbutton').fill('40')
  await editor.getByRole('button', { name: 'Сохранить правила', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect.poll(async () => (await readDatabase(page)).achievementUnlocks).toContainEqual(
    { id: 'full-day', earnedOn: '2026-10-23', detectedOn: '2026-10-23' })
  const saved = await downloadBackup(page)
  expect(saved.formatVersion).toBe(7)
  expect(saved.data.scoringConfigurations).toHaveLength(1)
  expect(saved.data.scoringConfigurations[0]).toMatchObject({ effectiveFrom: '2026-10-23', rules: expect.arrayContaining([
    { habitId: 'reading', weight: 3, cap: { maximum: 40, trigger: 'failure' } },
    { habitId: 'early-rising', weight: 0 },
  ]) })
  await page.goto('/#today')
  await page.reload()
  await expect(page.getByTestId('day-score-value')).toHaveText('40%')
  await expect(page.getByTestId('day-filled')).toHaveText('3 / 3')
  await expect(page.getByTestId('day-coverage')).toHaveText('100%')
  await page.getByLabel('Подробнее об оценке дня', { exact: true }).click()
  await expect(page.getByTestId('base-day-score')).toHaveText('62,5%')
  await expect(page.getByRole('list', { name: 'Действующие ограничения' })).toContainText(/Чтение.*40%.*критический/)
  await page.goto('/#calendar?date=2026-10-22')
  await expect(page.getByTestId('day-score-value')).toHaveText('75%')
  await expect(page.getByTestId('day-filled')).toHaveText('3 / 4')
  await page.goto('/#settings')
  const reset = await scoringEditor(page)
  await reset.getByRole('button', { name: 'Стандартные правила с выбранной даты' }).click()
  await expect(reset).toHaveCount(0)
  await page.goto('/#today')
  await expect(page.getByTestId('day-score-value')).toHaveText('75%')
  const afterReset = await readDatabase(page)
  expect(afterReset.scoringConfigurations).toHaveLength(2)
  expect(afterReset.scoringConfigurations).toEqual(expect.arrayContaining(saved.data.scoringConfigurations))
  expect(afterReset.habitEntries).toEqual(saved.data.habitEntries)
  await page.goto('/#settings')
  await restoreBackup(page, saved)
  await page.reload()
  expect(await readDatabase(page)).toEqual(saved.data)
  await page.goto('/#today')
  await expect(page.getByTestId('day-score-value')).toHaveText('40%')
})

test('opens the leading habits, clips records to the selected dates, and keeps weeks separate on small screens', async ({ page }, testInfo) => {
  await restoreOctoberHistory(page)
  await page.goto('/#statistics?period=custom&from=2026-10-22&to=2026-10-23')
  await expect(page.getByTestId('period-comparison')).toContainText('+25 п. п.')
  const highlights = page.getByTestId('streak-highlights')
  const best = highlights.getByTestId('streak-positive')
  const worst = highlights.getByTestId('streak-negative')
  await expect(best).toContainText(/5 дн\..*Английский/)
  await expect(worst).toContainText(/3 дн\..*Чтение/)
  await best.click()
  const detail = page.getByRole('dialog', { name: 'Английский каждый день', exact: true })
  await expect(detail).toContainText('19.10.2026 — 23.10.2026')
  await expect(detail).toContainText('22.10.2026 — 23.10.2026')
  await detail.getByRole('button', { name: 'Закрыть статистику привычки' }).click()
  await highlights.getByRole('button', { name: 'Рекорды' }).click()
  await expect(best).toContainText(/2 дн\..*Английский/)
  await expect(worst).toContainText(/2 дн\..*Чтение/)
  await highlights.getByLabel('Единица серий').selectOption('weeks')
  await expect(best).toBeDisabled()
  await highlights.getByRole('button', { name: 'Текущие серии' }).click()
  await expect(best).toContainText(/2 нед\..*Уборка/)
  await expect(worst).toBeDisabled()
  await highlights.getByLabel('Единица серий').selectOption('days')
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 720 })
    await expectNoOverflow(page)
    if (width === 320) {
      await highlights.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `.artifacts/advanced-series-${testInfo.project.name}-320.png` })
    }
    await worst.click()
    const reading = page.getByRole('dialog', { name: /Чтение/ })
    await expect(reading).toContainText('21.10.2026 — 23.10.2026')
    await expectNoOverflow(page)
    await reading.getByRole('button', { name: 'Закрыть статистику привычки' }).click()
  }
})

test('preserves planned priorities when editing another habit for the same future date', async ({ page }) => {
  await restoreOctoberHistory(page)
  const future = '2026-10-26'
  const first = await scoringEditor(page)
  await first.getByLabel('Дата начала действия правил').fill(future)
  await first.locator('[data-scoring-habit="reading"] select').selectOption('3')
  await first.getByRole('button', { name: 'Сохранить правила' }).click()
  await expect(first).toHaveCount(0)
  const original = (await readDatabase(page)).scoringConfigurations
  expect(original).toHaveLength(1)

  await page.reload()
  const next = await scoringEditor(page)
  const priority = (id: string) => next.locator(`[data-scoring-habit="${id}"] select`)
  await expect(priority('reading')).toHaveValue('1')
  // Choosing the effective date after making an edit must retain both changes.
  await priority('english').selectOption('2')
  await next.getByLabel('Дата начала действия правил').fill(future)
  await expect(priority('reading')).toHaveValue('3')
  await expect(priority('english')).toHaveValue('2')
  await next.getByRole('button', { name: 'Сохранить правила' }).click()
  await expect(next).toHaveCount(0)
  const versions = (await readDatabase(page)).scoringConfigurations
  expect(versions).toHaveLength(2)
  expect(versions).toEqual(expect.arrayContaining(original))
  const edited = versions.find((version) => version.id !== original[0]!.id)
  expect(edited).toMatchObject({ effectiveFrom: future, rules: expect.arrayContaining([
    { habitId: 'english', weight: 2 }, { habitId: 'reading', weight: 3 },
  ]) })
  await page.goto('/#today')
  await expect(page.getByTestId('day-score-value')).toHaveText('75%')
})
