/**
 * 农历、节气、干支、生肖与节日计算模块。
 *
 * 选型与边界约定（`chinese-days@2.0.0`，MIT 协议）：
 * - 仅使用 `getLunarDate`、`getSolarTerms`、`getLunarFestivals` 三个 API；
 *   **严禁**导入或调用 `isHoliday`、`isWorkday`、`isInLieu`、`getDayDetail`、
 *   `getHolidaysInRange`、`getWorkdaysInRange`、`findWorkday`，法定节假日与补班
 *   数据唯一来源为 `NateScarlet/holiday-cn`（`src/lib/holidays.ts`）。
 * - **农历年边界**：按**农历正月初一（春节）**换年（非立春），`lunarYear`、
 *   `ganZhiYear`、`zodiac` 均与 `chinese-days` 的 `getLunarDate` 口径一致。
 * - **闰月中文名称**：`getLunarDate` 返回的 `lunarMonCN` 不带“闰”字，当
 *   `isLeap === true` 时由本模块补全 `'闰'` 前缀（如 `'闰六月'`）。
 * - **公历节日归属**：由独立静态映射表 `src/lib/solarFestivals.ts` 提供，
 *   写入 `solarFestivals`。
 */

import { getLunarDate, getLunarFestivals, getSolarTerms } from 'chinese-days'

import { getSolarFestivals } from './solarFestivals'
import type { IsoDateString } from './timezone'

/** 主要传统农历节日集合，用于在紧凑月历格优先展示 */
const PRIMARY_LUNAR_FESTIVALS = new Set([
  '除夕',
  '春节',
  '元宵节',
  '春龙节',
  '上巳节',
  '寒食节',
  '端午节',
  '乞巧节',
  '中元(鬼)节',
  '中秋节',
  '重阳节',
  '寒衣节',
  '下元节',
  '腊八节',
])

export interface LunarDayInfo {
  date: IsoDateString
  lunarYear: number
  lunarMonth: number
  lunarDay: number
  isLeapMonth: boolean
  lunarYearCn: string
  lunarMonthCn: string
  lunarDayCn: string
  ganZhiYear: string
  ganZhiMonth: string
  ganZhiDay: string
  zodiac: string
  solarTerm: string | null
  lunarFestivals: readonly string[]
  /** 常见公历节日名称（来自前端独立静态映射表，与 holiday-cn 法定放假标记分离） */
  solarFestivals: readonly string[]
}

export interface LunarCalculator {
  getDayInfo: (date: IsoDateString) => LunarDayInfo
  /** 批量计算闭区间 `[startDate, endDate]` 内的每日农历信息（避免重复扫描节气与节日） */
  getRangeInfo: (
    startDate: IsoDateString,
    endDate: IsoDateString,
  ) => ReadonlyMap<IsoDateString, LunarDayInfo>
}

function buildLunarDayInfo(
  date: IsoDateString,
  solarTerm: string | null,
  lunarFestivals: readonly string[],
): LunarDayInfo {
  const detail = getLunarDate(date)
  const lunarMonthCn = detail.isLeap ? `闰${detail.lunarMonCN}` : detail.lunarMonCN

  return {
    date,
    lunarYear: detail.lunarYear,
    lunarMonth: detail.lunarMon,
    lunarDay: detail.lunarDay,
    isLeapMonth: detail.isLeap,
    lunarYearCn: detail.lunarYearCN,
    lunarMonthCn,
    lunarDayCn: detail.lunarDayCN,
    ganZhiYear: detail.yearCyl,
    ganZhiMonth: detail.monCyl,
    ganZhiDay: detail.dayCyl,
    zodiac: detail.zodiac,
    solarTerm,
    lunarFestivals,
    solarFestivals: getSolarFestivals(date),
  }
}

/** 挑选适合月历单元格展示的首要农历节日（过滤偏冷门的民俗神诞别名） */
export function pickPrimaryLunarFestival(festivals: readonly string[]): string | null {
  for (const name of festivals) {
    if (PRIMARY_LUNAR_FESTIVALS.has(name)) {
      return name === '中元(鬼)节' ? '中元节' : name
    }
  }
  return null
}

/** 创建基于 `chinese-days` 与独立静态公历节日表的农历计算器 */
export function createLunarCalculator(): LunarCalculator {
  const dayCache = new Map<IsoDateString, LunarDayInfo>()

  const getRangeInfo = (
    startDate: IsoDateString,
    endDate: IsoDateString,
  ): ReadonlyMap<IsoDateString, LunarDayInfo> => {
    const termsByDate = new Map<string, string>()
    for (const term of getSolarTerms(startDate, endDate)) {
      if (!termsByDate.has(term.date)) {
        termsByDate.set(term.date, term.name)
      }
    }

    const festivalsByDate = new Map<string, readonly string[]>()
    for (const entry of getLunarFestivals(startDate, endDate)) {
      festivalsByDate.set(entry.date, entry.name)
    }

    const result = new Map<IsoDateString, LunarDayInfo>()
    const startMs = Date.parse(`${startDate}T00:00:00Z`)
    const endMs = Date.parse(`${endDate}T00:00:00Z`)
    const dayMs = 24 * 60 * 60 * 1000

    for (let ms = startMs; ms <= endMs; ms += dayMs) {
      const iso = new Date(ms).toISOString().slice(0, 10) as IsoDateString
      let info = dayCache.get(iso)
      if (!info) {
        info = buildLunarDayInfo(
          iso,
          termsByDate.get(iso) ?? null,
          festivalsByDate.get(iso) ?? [],
        )
        dayCache.set(iso, info)
      }
      result.set(iso, info)
    }

    return result
  }

  const getDayInfo = (date: IsoDateString): LunarDayInfo => {
    const cached = dayCache.get(date)
    if (cached) {
      return cached
    }

    const terms = getSolarTerms(date, date)
    const festivals = getLunarFestivals(date, date)
    const info = buildLunarDayInfo(
      date,
      terms[0]?.name ?? null,
      festivals[0]?.name ?? [],
    )
    dayCache.set(date, info)
    return info
  }

  return {
    getDayInfo,
    getRangeInfo,
  }
}
