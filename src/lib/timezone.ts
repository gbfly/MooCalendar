/**
 * 时区与日期边界工具。
 *
 * 约定：
 * - 日历主视图、农历换日与法定节假日日期键统一以中国标准时间（`Asia/Shanghai`）为准，
 *   避免海外用户浏览器本地时区在跨日/跨月临界点出现日期偏移。
 * - `IsoDateString` 为带品牌标记的 `YYYY-MM-DD` 字符串，所有外部输入需经 `parseIsoDate`
 *   或 `toIsoDateString` 校验格式（含补零）与公历日期合法性后方可使用。
 */

export const CHINA_TIMEZONE = 'Asia/Shanghai'

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const WEEKDAY_CN = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'] as const

/** 严格补零的 ISO 日期字符串（YYYY-MM-DD） */
export type IsoDateString = string & { readonly __brand: 'IsoDateString' }

export interface DateKeyParts {
  year: number
  month: number
  day: number
}

export interface YearMonth {
  year: number
  month: number
}

export interface TimezoneProvider {
  readonly timeZone: string
  /** 获取目标时区下的“今天”日期键（YYYY-MM-DD） */
  getTodayIsoDate: (now?: Date) => IsoDateString
  /** 将 Date 对象按目标时区格式化为 YYYY-MM-DD */
  toIsoDate: (date: Date) => IsoDateString
  /** 解析 YYYY-MM-DD 字符串为年月日数值 */
  parseIsoDate: (isoDate: string) => DateKeyParts
}

/**
 * 解析并校验 `YYYY-MM-DD` 字符串（严格要求两位月/日补零与合法公历日期）。
 */
export function parseIsoDate(value: string): DateKeyParts {
  const match = ISO_DATE_PATTERN.exec(value)
  if (!match) {
    throw new Error(`Invalid IsoDateString (expected YYYY-MM-DD): "${value}"`)
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  const utcDate = new Date(Date.UTC(year, month - 1, day))
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() + 1 !== month ||
    utcDate.getUTCDate() !== day
  ) {
    throw new Error(`Invalid Gregorian calendar date: "${value}"`)
  }

  return { year, month, day }
}

/** 类型守卫：判断字符串是否为合法且严格补零的 `YYYY-MM-DD` */
export function isIsoDateString(value: string): value is IsoDateString {
  try {
    parseIsoDate(value)
    return true
  } catch {
    return false
  }
}

/** 校验并将普通字符串收窄为 `IsoDateString` */
export function toIsoDateString(value: string): IsoDateString {
  parseIsoDate(value)
  return value as IsoDateString
}

/** 将年月日数值格式化为严格补零的 `IsoDateString` */
export function formatDateKeyParts(parts: DateKeyParts): IsoDateString {
  const yyyy = String(parts.year).padStart(4, '0')
  const mm = String(parts.month).padStart(2, '0')
  const dd = String(parts.day).padStart(2, '0')
  return toIsoDateString(`${yyyy}-${mm}-${dd}`)
}

/** 在纯日期键上加减天数（基于 UTC 日历运算，不受本地时区与夏令时影响） */
export function addDaysToIsoDate(isoDate: IsoDateString, deltaDays: number): IsoDateString {
  const { year, month, day } = parseIsoDate(isoDate)
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays))
  return formatDateKeyParts({
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  })
}

/** 获取周一为 0、周日为 6 的星期索引 */
export function getWeekdayIndexMondayFirst(isoDate: IsoDateString): number {
  const { year, month, day } = parseIsoDate(isoDate)
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return (jsDay + 6) % 7
}

/** 获取中文星期名称（如 `星期三`） */
export function getWeekdayChineseLabel(isoDate: IsoDateString): string {
  return WEEKDAY_CN[getWeekdayIndexMondayFirst(isoDate)]
}

/** 计算指定公历年月的总天数 */
export function getDaysInGregorianMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** 按月偏移计算目标年月 */
export function shiftYearMonth(year: number, month: number, deltaMonths: number): YearMonth {
  const utc = new Date(Date.UTC(year, month - 1 + deltaMonths, 1))
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
  }
}

/** 按指定时区提取公历年月日（默认 `Asia/Shanghai`） */
export function getDatePartsInTimeZone(
  date: Date = new Date(),
  timeZone: string = CHINA_TIMEZONE,
): DateKeyParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

  const parts = formatter.formatToParts(date)
  const year = Number(parts.find((part) => part.type === 'year')?.value)
  const month = Number(parts.find((part) => part.type === 'month')?.value)
  const day = Number(parts.find((part) => part.type === 'day')?.value)

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    throw new Error(`Failed to extract date parts for timezone "${timeZone}"`)
  }

  return { year, month, day }
}

/** 按指定时区将 `Date` 格式化为 `IsoDateString`（默认 `Asia/Shanghai`） */
export function formatIsoDateInTimeZone(
  date: Date = new Date(),
  timeZone: string = CHINA_TIMEZONE,
): IsoDateString {
  return formatDateKeyParts(getDatePartsInTimeZone(date, timeZone))
}

/** 创建基于 `Intl.DateTimeFormat` 的时区提供器 */
export function createTimezoneProvider(
  timeZone: string = CHINA_TIMEZONE,
): TimezoneProvider {
  return {
    timeZone,
    getTodayIsoDate: (now: Date = new Date()) => formatIsoDateInTimeZone(now, timeZone),
    toIsoDate: (date: Date) => formatIsoDateInTimeZone(date, timeZone),
    parseIsoDate,
  }
}
