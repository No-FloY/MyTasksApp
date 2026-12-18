import type { AchievementDefinition } from '../../models/achievement'

type Level = [id: string, target: number, title: string, description: string, rarity?: 'Бронза' | 'Серебро' | 'Золото' | 'Платина']

function category(name: string) {
  return (icon: string, levels: Level[], group?: string): AchievementDefinition[] =>
    levels.map(([id, target, title, description, rarity]) => ({
      id, title, description, category: name, target, icon, group: group ?? title, ...(rarity ? { rarity } : {}),
    }))
}

const discipline = category('Дисциплина')
const study = category('Саморазвитие')
const training = category('Тренировки')
const food = category('Питание')
const screen = category('Экранное время')
const plans = category('Задачи и цели')
const purchases = category('Осознанные покупки')
const stability = category('Стабильность')
const avoidance = 'Учитываются дни по правилу пропусков, если в серии есть личная отметка.'
const scoring = 'Нужны личные отметки и заполненность от 50% хотя бы в половине дней.'

/** One measurement can open several levels. IDs are independent of labels and array order. */
export const achievementGroups = {
  full: discipline('CalendarCheck', [['full-day', 1, 'Первые шаги', 'Вручную заполнить все показатели оценки дня.']]),
  tracking: discipline('CalendarDays', [['tracking-3', 3, 'Начало пути', 'Отмечать хотя бы одну привычку три дня подряд.']]),
  streak: discipline('Flame', [
    ['streak-7', 7, 'Сила привычки', 'Выполнить одну оцениваемую привычку 7 раз подряд по расписанию. ' + avoidance, 'Бронза'],
    ['streak-30', 30, 'Железная воля', 'Выполнить одну оцениваемую привычку 30 раз подряд по расписанию. ' + avoidance, 'Серебро'],
    ['streak-100', 100, 'Несокрушимый', 'Выполнить одну оцениваемую привычку 100 раз подряд по расписанию. ' + avoidance, 'Золото'],
    ['streak-365', 365, 'Год стабильности', 'Выполнить одну оцениваемую привычку 365 раз подряд по расписанию. ' + avoidance, 'Платина'],
  ], 'Серия привычки'),
  reading: study('BookOpen', [
    ['reading-30', 30, 'Книжный червь', 'Читать в течение 30 разных дней.', 'Бронза'],
    ['reading-100', 100, 'Любитель литературы', 'Читать в течение 100 разных дней.', 'Серебро'],
  ], 'Дни чтения'),
  english: study('Languages', [['english-30', 30, 'Новый язык', 'Заниматься английским в течение 30 разных дней.']]),
  englishRun: study('Languages', [['english-streak', 30, 'Без остановки', 'Заниматься английским 30 дней подряд.']]),
  exercise: training('Dumbbell', [['exercise', 1, 'Первый подход', 'Выполнить дневную цель отжиманий, пресса, приседаний или подтягиваний.']]),
  pushDay: training('Dumbbell', [['push-ups-day', 100, 'Сотня', 'Достичь 100 отжиманий за день.']]),
  push: training('Dumbbell', [
    ['push-ups-100', 100, 'Первая сотня', 'Накопить 100 отжиманий за всё время.', 'Бронза'],
    ['push-ups-1000', 1000, 'Тысяча', 'Накопить 1 000 отжиманий за всё время.', 'Серебро'],
    ['push-ups-5000', 5000, 'Пять тысяч', 'Накопить 5 000 отжиманий за всё время.', 'Золото'],
    ['push-ups-10000', 10000, 'Десять тысяч', 'Накопить 10 000 отжиманий за всё время.', 'Платина'],
  ], 'Отжимания суммарно'),
  pull: training('Dumbbell', [['pull-ups', 1, 'Сильная спина', 'Выполнить дневную цель подтягиваний.']]),
  workout: training('CalendarDays', [['workout-20', 20, 'Активный месяц', 'Отметить тренировки в 20 разных днях одного календарного месяца.']]),
  walk: training('Footprints', [['walk-30', 30, 'Долгий путь', 'Пройти по 10 км в 30 разных днях.']]),
  meals: food('Utensils', [
    ['meals-1', 1, 'Баланс', 'Отметить завтрак, обед и ужин в один день.', 'Бронза'],
    ['meals-30', 30, 'Стабильное питание', 'Отметить все три приёма пищи в 30 разных днях.', 'Серебро'],
  ], 'Три приёма пищи'),
  mealRun: food('Utensils', [['meals-streak', 7, 'Режим питания', 'Отмечать все три приёма пищи 7 дней подряд.']]),
  water: food('Droplets', [['water-7', 7, 'Водный баланс', 'Выполнять дневную цель воды 7 дней подряд.']]),
  sweets: food('ShieldCheck', [['no-sweets-30', 30, 'Без сладкого', '30 дней подряд без сладкого. ' + avoidance]]),
  alcohol: food('ShieldCheck', [['no-alcohol-30', 30, 'Трезвый месяц', '30 дней подряд без алкоголя. ' + avoidance]]),
  gaming: screen('Timer', [['gaming-7', 7, 'Контроль времени', 'Получать положительную оценку времени в играх 7 дней подряд.']]),
  digital: screen('Timer', [['digital-30', 30, 'Цифровой баланс', 'В 30 разных днях получить положительные оценки и для игр, и для соцсетей.']]),
  noGaming: screen('Gamepad2', [['no-gaming', 1, 'День без игр', 'Явно записать 0 минут в играх за день.']]),
  tasks: plans('ListChecks', [
    ['tasks-1', 1, 'Первое дело', 'Выполнить задачу в срок.', 'Бронза'],
    ['tasks-10', 10, 'Продуктивность', 'Выполнить в срок 10 задач.', 'Серебро'],
    ['tasks-100', 100, 'Человек слова', 'Выполнить в срок 100 задач.', 'Золото'],
  ], 'Задачи в срок'),
  goals: plans('Target', [
    ['goals-1', 1, 'Цель достигнута', 'Завершить первую цель.', 'Бронза'],
    ['goals-10', 10, 'Целеустремлённость', 'Завершить 10 целей.', 'Серебро'],
  ], 'Завершённые цели'),
  cooling: purchases('Timer', [['cooling', 1, 'Обдуманное решение', 'Дождаться окончания срока обдумывания хотя бы одной хотелки.']]),
  cancelled: purchases('ShoppingBag', [
    ['cancelled-1', 1, 'Не поддался импульсу', 'Отказаться от одной хотелки.', 'Бронза'],
    ['cancelled-10', 10, 'Осознанность', 'Отказаться от 10 разных хотелок.', 'Серебро'],
    ['cancelled-30', 30, 'Холодный расчёт', 'Отказаться от 30 разных хотелок.', 'Золото'],
  ], 'Отказы от хотелок'),
  week: stability('Trophy', [['week-80', 80, 'Хорошая неделя', 'Набрать от 80% за завершённую неделю. ' + scoring]]),
  high: stability('Trophy', [['high-7', 7, 'Высокий результат', 'Завершить 7 дней с оценкой от 90%, личной отметкой и заполненностью от 50%.']]),
  month: stability('Trophy', [['month-80', 80, 'Месяц дисциплины', 'Получить среднюю оценку от 80% за завершённый календарный месяц. ' + scoring]]),
  marathon: stability('CalendarCheck', [['marathon', 100, 'Марафон', 'Отметить привычки в 100 разных днях. Пропуски и отметки «Нет данных» не считаются.']]),
}

export type AchievementMetric = keyof typeof achievementGroups
export const achievements: readonly AchievementDefinition[] = Object.values(achievementGroups).flat()
