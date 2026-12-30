/**
 * 中国法定节假日与调休数据加载与查询模块。
 *
 * 数据来源约定：唯一数据源为 NateScarlet/holiday-cn（https://github.com/NateScarlet/holiday-cn）
 * - 构建期内置静态兜底数据位于 `public/data/holidays/{year}.json`
 * - 严禁混用 `chinese-days` 或其他第三方库自带的节假日/调休数据
 *
 * SPA 404 回退防护：
 * - `wrangler.jsonc` 配置了 `not_found_handling: "single-page-application"`。
 * - 请求尚未同步的 `/data/holidays/{year}.json` 时，Cloudflare 会返回 HTTP 200 的
 *   `index.html`（`text/html`）而非 404。
 * - 因此本模块除检查 `response.ok` 外，还会校验 `Content-Type` 包含 `application/json`
 *   以及 JSON 负载符合 `HolidayCnDataset` schema，不合法时返回 `null` 并将年份标记为
 *   `'unavailable'`，避免抛出 `SyntaxError`。
 */

import { isIsoDateString, type IsoDateString } from './timezone'

export const HOLIDAY_DATA_BASE_PATH = '/data/holidays'

/** NateScarlet/holiday-cn 单日条目结构 */
export interface HolidayCnDay {
  name: string
  date: IsoDateString
  isOffDay: boolean
}

/** NateScarlet/holiday-cn 年度 JSON 数据结构 */
export interface HolidayCnDataset {
  $schema?: string
  $id?: string
  year: number
  papers: readonly string[]
  days: readonly HolidayCnDay[]
}

export type HolidayDayKind = 'holiday' | 'workday'

export interface HolidayDayBadge {
  name: string
  date: IsoDateString
  kind: HolidayDayKind
  isOffDay: boolean
}

export type HolidayYearStatus = 'unloaded' | 'available' | 'unavailable'

export interface HolidayRepository {
  /** 加载指定公历年份的节假日数据集，未命中、非 JSON 回退或失败时返回 null */
  loadYear: (year: number) => Promise<HolidayCnDataset | null>
  /** 批量加载多个公历年份（用于跨年月份边界），返回年份到数据集的映射 */
  loadYears: (years: readonly number[]) => Promise<ReadonlyMap<number, HolidayCnDataset | null>>
  /** 查询指定年份的加载状态 */
  getYearStatus: (year: number) => HolidayYearStatus
  /** 查询已加载数据中指定日期的节假日/调休标记 */
  getDayBadge: (date: IsoDateString) => HolidayDayBadge | null
}

/** 运行时校验 `holiday-cn` JSON 数据结构与年份归属 */
export function isValidHolidayDataset(
  payload: unknown,
  expectedYear: number,
): payload is HolidayCnDataset {
  if (typeof payload !== 'object' || payload === null) {
    return false
  }

  const record = payload as Record<string, unknown>
  if (record.year !== expectedYear) {
    return false
  }

  if (!Array.isArray(record.papers) || !Array.isArray(record.days)) {
    return false
  }

  if (
    !record.papers.every((paper) => typeof paper === 'string' && paper.length > 0)
  ) {
    return false
  }

  const yearPrefix = `${expectedYear}-`
  return record.days.every((item) => {
    if (typeof item !== 'object' || item === null) {
      return false
    }
    const day = item as Record<string, unknown>
    return (
      typeof day.name === 'string' &&
      day.name.length > 0 &&
      typeof day.date === 'string' &&
      isIsoDateString(day.date) &&
      day.date.startsWith(yearPrefix) &&
      typeof day.isOffDay === 'boolean'
    )
  })
}

/** 创建基于同源静态 JSON 的节假日仓库（含内存缓存与并发去重） */
export function createHolidayRepository(
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  basePath: string = HOLIDAY_DATA_BASE_PATH,
): HolidayRepository {
  const datasets = new Map<number, HolidayCnDataset | null>()
  const inflight = new Map<number, Promise<HolidayCnDataset | null>>()
  const badgesByDate = new Map<IsoDateString, HolidayDayBadge>()

  const loadYear = async (year: number): Promise<HolidayCnDataset | null> => {
    if (!Number.isInteger(year) || year < 1900 || year > 2100) {
      return null
    }

    if (datasets.has(year)) {
      return datasets.get(year) ?? null
    }

    const existingPromise = inflight.get(year)
    if (existingPromise) {
      return existingPromise
    }

    const request = (async (): Promise<HolidayCnDataset | null> => {
      try {
        const response = await fetcher(`${basePath}/${year}.json`, {
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) {
          datasets.set(year, null)
          return null
        }

        const contentType = response.headers.get('content-type') ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
          datasets.set(year, null)
          return null
        }

        const json: unknown = await response.json()
        if (!isValidHolidayDataset(json, year)) {
          datasets.set(year, null)
          return null
        }

        datasets.set(year, json)
        for (const day of json.days) {
          badgesByDate.set(day.date, {
            name: day.name,
            date: day.date,
            kind: day.isOffDay ? 'holiday' : 'workday',
            isOffDay: day.isOffDay,
          })
        }
        return json
      } catch {
        datasets.set(year, null)
        return null
      } finally {
        inflight.delete(year)
      }
    })()

    inflight.set(year, request)
    return request
  }

  const loadYears = async (
    years: readonly number[],
  ): Promise<ReadonlyMap<number, HolidayCnDataset | null>> => {
    const uniqueYears = Array.from(new Set(years))
    const entries = await Promise.all(
      uniqueYears.map(async (year) => [year, await loadYear(year)] as const),
    )
    return new Map(entries)
  }

  const getYearStatus = (year: number): HolidayYearStatus => {
    if (!datasets.has(year)) {
      return 'unloaded'
    }
    return datasets.get(year) ? 'available' : 'unavailable'
  }

  const getDayBadge = (date: IsoDateString): HolidayDayBadge | null =>
    badgesByDate.get(date) ?? null

  return {
    loadYear,
    loadYears,
    getYearStatus,
    getDayBadge,
  }
}
