/**
 * 周/月视图网格构建模块。
 *
 * - 周一作为每周第一列（对应参考图 M T W T F S S，六日列高亮珊瑚橙）。
 * - 月视图固定 6×7 = 42 格；周视图固定 1×7 = 7 格。
 */

import type { HolidayDayBadge, HolidayRepository } from './holidays'
import { pickPrimaryLunarFestival, type LunarCalculator, type LunarDayInfo } from './lunar'
import {
  addDaysToIsoDate,
  formatDateKeyParts,
  getWeekdayIndexMondayFirst,
  parseIsoDate,
  type IsoDateString,
} from './timezone'

export type CalendarViewMode = 'week' | 'month'

export const CALENDAR_ROWS = 6
export const CALENDAR_COLS = 7
export const CALENDAR_CELL_COUNT = CALENDAR_ROWS * CALENDAR_COLS
export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const

export interface CalendarGridCell {
  date: IsoDateString
  year: number
  month: number
  day: number
  inCurrentMonth: boolean
  isWeekend: boolean
  isToday: boolean
  lunar: LunarDayInfo
  holiday: HolidayDayBadge | null
  /** 格内优先展示的精简辅助标签（节日 > 节气 > 农历初一月名 > 农历日名） */
  subLabel: string
  /** 珊瑚橙指示圆点数量（0–3） */
  dotCount: number
}

function buildCellSubLabel(
  lunar: LunarDayInfo,
  holiday: HolidayDayBadge | null,
): string {
  const primaryLunarFestival = pickPrimaryLunarFestival(lunar.lunarFestivals)
  if (primaryLunarFestival) {
    return primaryLunarFestival
  }
  if (lunar.solarFestivals.length > 0) {
    return lunar.solarFestivals[0]
  }
  if (lunar.solarTerm) {
    return lunar.solarTerm
  }
  if (holiday) {
    return holiday.name
  }
  if (lunar.lunarDay === 1) {
    return lunar.lunarMonthCn
  }
  return lunar.lunarDayCn
}

function computeDotCount(
  lunar: LunarDayInfo,
  holiday: HolidayDayBadge | null,
): number {
  let score = 0
  if (holiday) {
    score += 1
  }
  if (lunar.solarTerm) {
    score += 1
  }
  if (pickPrimaryLunarFestival(lunar.lunarFestivals) || lunar.solarFestivals.length > 0) {
    score += 1
  }
  return Math.min(3, score)
}

function buildGridRange(
  startDate: IsoDateString,
  count: number,
  activeMonth: number,
  todayIso: IsoDateString,
  lunarCalculator: LunarCalculator,
  holidayRepository: HolidayRepository,
): readonly CalendarGridCell[] {
  const endDate = addDaysToIsoDate(startDate, count - 1)
  const lunarMap = lunarCalculator.getRangeInfo(startDate, endDate)

  const cells: CalendarGridCell[] = []
  for (let i = 0; i < count; i++) {
    const date = addDaysToIsoDate(startDate, i)
    const parts = parseIsoDate(date)
    const weekdayIndex = getWeekdayIndexMondayFirst(date)
    const lunar = lunarMap.get(date) ?? lunarCalculator.getDayInfo(date)
    const holiday = holidayRepository.getDayBadge(date)

    cells.push({
      date,
      year: parts.year,
      month: parts.month,
      day: parts.day,
      inCurrentMonth: parts.month === activeMonth,
      isWeekend: weekdayIndex >= 5,
      isToday: date === todayIso,
      lunar,
      holiday,
      subLabel: buildCellSubLabel(lunar, holiday),
      dotCount: computeDotCount(lunar, holiday),
    })
  }

  return cells
}

/** 构建指定公历年月的 6×7（42 格）月历网格 */
export function buildMonthGrid(
  year: number,
  month: number,
  todayIso: IsoDateString,
  lunarCalculator: LunarCalculator,
  holidayRepository: HolidayRepository,
): readonly CalendarGridCell[] {
  const firstOfMonth = formatDateKeyParts({ year, month, day: 1 })
  const leadingOffset = getWeekdayIndexMondayFirst(firstOfMonth)
  const gridStart = addDaysToIsoDate(firstOfMonth, -leadingOffset)
  return buildGridRange(
    gridStart,
    CALENDAR_CELL_COUNT,
    month,
    todayIso,
    lunarCalculator,
    holidayRepository,
  )
}

/** 构建包含 `anchorDate` 的 1×7（7 格）周历网格（周一至周日） */
export function buildWeekGrid(
  anchorDate: IsoDateString,
  activeMonth: number,
  todayIso: IsoDateString,
  lunarCalculator: LunarCalculator,
  holidayRepository: HolidayRepository,
): readonly CalendarGridCell[] {
  const leadingOffset = getWeekdayIndexMondayFirst(anchorDate)
  const weekStart = addDaysToIsoDate(anchorDate, -leadingOffset)
  return buildGridRange(
    weekStart,
    CALENDAR_COLS,
    activeMonth,
    todayIso,
    lunarCalculator,
    holidayRepository,
  )
}

/** 提取一组网格单元格中涉及的全部公历年份（用于跨年预加载节假日数据） */
export function collectGridYears(cells: readonly CalendarGridCell[]): readonly number[] {
  return Array.from(new Set(cells.map((cell) => cell.year)))
}
