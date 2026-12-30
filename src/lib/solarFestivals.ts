/**
 * 常见公历节日静态映射表（MM-DD -> 节日名称列表）。
 *
 * 职责说明：
 * - 仅提供纯公历纪念日/节日展示名称，与 `holiday-cn` 的法定放假/调休徽标职责分离。
 * - `chinese-days` 不包含纯公历节日表，因此由本模块独立维护，避免引入第三方节假日调休数据。
 */

import type { IsoDateString } from './timezone'

const SOLAR_FESTIVAL_MAP: Readonly<Record<string, readonly string[]>> = {
  '01-01': ['元旦'],
  '02-14': ['情人节'],
  '03-08': ['妇女节'],
  '03-12': ['植树节'],
  '04-01': ['愚人节'],
  '05-01': ['劳动节'],
  '05-04': ['青年节'],
  '06-01': ['儿童节'],
  '07-01': ['建党节'],
  '08-01': ['建军节'],
  '09-10': ['教师节'],
  '10-01': ['国庆节'],
  '12-24': ['平安夜'],
  '12-25': ['圣诞节'],
}

/** 查询指定公历日期的常见公历节日名称 */
export function getSolarFestivals(date: IsoDateString): readonly string[] {
  const monthDay = date.slice(5)
  return SOLAR_FESTIVAL_MAP[monthDay] ?? []
}
