import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import {
  CALENDAR_CELL_COUNT,
  CALENDAR_COLS,
  CALENDAR_ROWS,
  WEEKDAY_LABELS,
  buildMonthGrid,
  buildWeekGrid,
  collectGridYears,
} from './calendarGrid'
import {
  HOLIDAY_DATA_BASE_PATH,
  createHolidayRepository,
  isValidHolidayDataset,
  type HolidayCnDataset,
} from './holidays'
import { createLunarCalculator, pickPrimaryLunarFestival } from './lunar'
import { getSolarFestivals } from './solarFestivals'
import {
  DEFAULT_THEME,
  THEME_COOKIE_NAME,
  THEME_STORAGE_KEY,
  buildThemeCookieHeader,
  getCookieDomain,
  getSavedTheme,
  persistTheme,
  readThemeFromCookie,
} from './theme'
import {
  CHINA_TIMEZONE,
  addDaysToIsoDate,
  createTimezoneProvider,
  formatIsoDateInTimeZone,
  getWeekdayChineseLabel,
  isIsoDateString,
  parseIsoDate,
  toIsoDateString,
} from './timezone'

const HOLIDAYS_DIR = resolve(import.meta.dirname, '../../public/data/holidays')

describe('MooCalendar timezone & ISO date helpers', () => {
  it('computes current date using Asia/Shanghai timezone boundaries', () => {
    const utcCrossYearBoundary = new Date('2026-12-31T18:00:00.000Z')
    expect(formatIsoDateInTimeZone(utcCrossYearBoundary, CHINA_TIMEZONE)).toBe('2027-01-01')

    const provider = createTimezoneProvider()
    expect(provider.timeZone).toBe('Asia/Shanghai')
    expect(provider.toIsoDate(utcCrossYearBoundary)).toBe('2027-01-01')
  })

  it('validates IsoDateString zero-padding, calendar bounds, and date arithmetic', () => {
    expect(parseIsoDate('2026-02-05')).toEqual({ year: 2026, month: 2, day: 5 })
    expect(isIsoDateString('2026-12-30')).toBe(true)
    expect(isIsoDateString('2026-1-1')).toBe(false)
    expect(isIsoDateString('2026-02-30')).toBe(false)
    expect(isIsoDateString('2026-13-01')).toBe(false)
    expect(() => toIsoDateString('2026-1-01')).toThrow()
    expect(() => parseIsoDate('2026-02-29')).toThrow()

    expect(addDaysToIsoDate(toIsoDateString('2026-12-31'), 1)).toBe('2027-01-01')
    expect(getWeekdayChineseLabel(toIsoDateString('2026-12-30'))).toBe('星期三')
  })
})

describe('MooCalendar lunar & solar festival integration', () => {
  it('computes lunar date, leap month prefix, solar terms, zodiac, and Spring Festival year boundary', () => {
    const lunar = createLunarCalculator()

    // 2025-07-25 is 闰六月初一; chinese-days lunarMonCN lacks '闰', module prepends it
    const leapDay = lunar.getDayInfo(toIsoDateString('2025-07-25'))
    expect(leapDay.isLeapMonth).toBe(true)
    expect(leapDay.lunarMonth).toBe(6)
    expect(leapDay.lunarMonthCn).toBe('闰六月')
    expect(leapDay.lunarDayCn).toBe('初一')

    // 2026-02-16 (除夕, 乙巳蛇年) -> 2026-02-17 (春节, 丙午马年): year changes on Spring Festival
    const eve = lunar.getDayInfo(toIsoDateString('2026-02-16'))
    const springFestival = lunar.getDayInfo(toIsoDateString('2026-02-17'))
    expect(eve.lunarYear).toBe(2025)
    expect(eve.ganZhiYear).toBe('乙巳')
    expect(eve.zodiac).toBe('蛇')
    expect(eve.lunarFestivals).toContain('除夕')
    expect(pickPrimaryLunarFestival(eve.lunarFestivals)).toBe('除夕')

    expect(springFestival.lunarYear).toBe(2026)
    expect(springFestival.ganZhiYear).toBe('丙午')
    expect(springFestival.zodiac).toBe('马')
    expect(springFestival.lunarFestivals).toContain('春节')
    expect(pickPrimaryLunarFestival(springFestival.lunarFestivals)).toBe('春节')

    // 2026-12-22 is 冬至
    const winterSolstice = lunar.getDayInfo(toIsoDateString('2026-12-22'))
    expect(winterSolstice.solarTerm).toBe('冬至')
  })

  it('provides independent static solar festivals separate from holiday-cn', () => {
    expect(getSolarFestivals(toIsoDateString('2026-01-01'))).toEqual(['元旦'])
    expect(getSolarFestivals(toIsoDateString('2026-10-01'))).toEqual(['国庆节'])
    expect(getSolarFestivals(toIsoDateString('2026-12-25'))).toEqual(['圣诞节'])
    expect(getSolarFestivals(toIsoDateString('2026-12-30'))).toEqual([])
  })
})

describe('MooCalendar holiday repository & fallback datasets', () => {
  it('loads valid JSON, caches results, and rejects SPA HTML 200 fallbacks', async () => {
    expect(HOLIDAY_DATA_BASE_PATH).toBe('/data/holidays')

    const mockDataset: HolidayCnDataset = {
      year: 2026,
      papers: ['https://www.gov.cn/example.htm'],
      days: [
        { name: '元旦', date: toIsoDateString('2026-01-01'), isOffDay: true },
        { name: '元旦', date: toIsoDateString('2026-01-04'), isOffDay: false },
      ],
    }

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input)
      if (url.endsWith('/2026.json')) {
        return new Response(JSON.stringify(mockDataset), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        })
      }
      // Simulate Cloudflare SPA not_found_handling returning 200 index.html for 2028.json
      return new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    })

    const repo = createHolidayRepository(mockFetch)
    const results = await repo.loadYears([2026, 2028, 2026])

    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(results.get(2026)).toEqual(mockDataset)
    expect(results.get(2028)).toBeNull()
    expect(repo.getYearStatus(2026)).toBe('available')
    expect(repo.getYearStatus(2028)).toBe('unavailable')
    expect(repo.getYearStatus(2027)).toBe('unloaded')

    expect(repo.getDayBadge(toIsoDateString('2026-01-01'))).toEqual({
      name: '元旦',
      date: '2026-01-01',
      kind: 'holiday',
      isOffDay: true,
    })
    expect(repo.getDayBadge(toIsoDateString('2026-01-04'))).toEqual({
      name: '元旦',
      date: '2026-01-04',
      kind: 'workday',
      isOffDay: false,
    })
  })

  it('includes valid built-in holiday-cn fallback datasets for 2026 and 2027', () => {
    for (const year of [2026, 2027]) {
      const filePath = resolve(HOLIDAYS_DIR, `${year}.json`)
      const raw = readFileSync(filePath, 'utf-8')
      const dataset = JSON.parse(raw) as unknown
      expect(isValidHolidayDataset(dataset, year)).toBe(true)
    }
  })
})

describe('MooCalendar month and week grid builders', () => {
  it('builds a 42-cell Monday-first month grid and 7-cell week grid matching December 2026 layout', () => {
    const lunar = createLunarCalculator()
    const repo = createHolidayRepository(async () => new Response('', { status: 404 }))
    const today = toIsoDateString('2026-12-27')

    const monthCells = buildMonthGrid(2026, 12, today, lunar, repo)
    expect(CALENDAR_ROWS).toBe(6)
    expect(CALENDAR_COLS).toBe(7)
    expect(CALENDAR_CELL_COUNT).toBe(42)
    expect(WEEKDAY_LABELS).toEqual(['一', '二', '三', '四', '五', '六', '日'])
    expect(monthCells).toHaveLength(42)

    // Dec 2026 starts on Tuesday, so cell 0 is Monday 2026-11-30 and cell 41 is Sunday 2027-01-10
    expect(monthCells[0].date).toBe('2026-11-30')
    expect(monthCells[0].inCurrentMonth).toBe(false)
    expect(monthCells[1].date).toBe('2026-12-01')
    expect(monthCells[1].inCurrentMonth).toBe(true)
    expect(monthCells[41].date).toBe('2027-01-10')
    expect(collectGridYears(monthCells)).toEqual([2026, 2027])

    const weekCells = buildWeekGrid(today, 12, today, lunar, repo)
    expect(weekCells).toHaveLength(7)
    expect(weekCells[0].date).toBe('2026-12-21')
    expect(weekCells[6].date).toBe('2026-12-27')
    expect(weekCells[6].isToday).toBe(true)
    expect(weekCells[6].isWeekend).toBe(true)
  })
})

describe('MooCalendar theme persistence', () => {
  it('defaults to light theme when no stored preference exists and persists manual toggles', () => {
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    }

    expect(DEFAULT_THEME).toBe('light')
    expect(getSavedTheme(null)).toBe('light')
    expect(getSavedTheme(mockStorage)).toBe('light')

    store.set(THEME_STORAGE_KEY, 'unknown')
    expect(getSavedTheme(mockStorage)).toBe('light')

    persistTheme('dark', mockStorage)
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark')
    expect(getSavedTheme(mockStorage)).toBe('dark')

    persistTheme('light', mockStorage)
    expect(getSavedTheme(mockStorage)).toBe('light')
  })

  it('prefers shared uucow-theme cookie, falls back to moocalendar-theme, and dual-writes', () => {
    const store = new Map<string, string>([[THEME_STORAGE_KEY, 'dark']])
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    }

    expect(getCookieDomain('calendar.uucow.com')).toBe('.uucow.com')
    expect(getCookieDomain('localhost')).toBeNull()
    expect(readThemeFromCookie('foo=1; uucow-theme=dark')).toBe('dark')

    // Cookie overrides moocalendar-theme localStorage
    expect(getSavedTheme(mockStorage, { cookie: 'uucow-theme=light' })).toBe('light')
    // Missing or invalid cookie falls back to moocalendar-theme localStorage
    expect(getSavedTheme(mockStorage, { cookie: '' })).toBe('dark')
    expect(getSavedTheme(mockStorage, { cookie: 'uucow-theme=invalid' })).toBe('dark')

    // Dual-writes Domain=.uucow.com cookie + moocalendar-theme in production
    const prodDoc = { cookie: '' }
    persistTheme('dark', mockStorage, prodDoc, {
      hostname: 'calendar.uucow.com',
      protocol: 'https:',
    })
    expect(prodDoc.cookie).toContain(`${THEME_COOKIE_NAME}=dark`)
    expect(prodDoc.cookie).toContain('Domain=.uucow.com')
    expect(prodDoc.cookie).toContain('Secure')
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark')

    // Falls back to host-only cookie on localhost
    const localHeader = buildThemeCookieHeader('dark', {
      hostname: 'localhost',
      protocol: 'http:',
    })
    expect(localHeader).toContain(`${THEME_COOKIE_NAME}=dark`)
    expect(localHeader).not.toContain('Domain=')
    expect(localHeader).not.toContain('Secure')
  })
})
