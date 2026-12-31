import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import {
  CALENDAR_COLS,
  WEEKDAY_LABELS,
  buildMonthGrid,
  buildWeekGrid,
  collectGridYears,
  type CalendarGridCell,
  type CalendarViewMode,
} from './lib/calendarGrid'
import { createHolidayRepository, type HolidayYearStatus } from './lib/holidays'
import { createLunarCalculator } from './lib/lunar'
import {
  applyThemeToDocument,
  getSavedTheme,
  persistTheme,
  type ThemeMode,
} from './lib/theme'
import {
  CHINA_TIMEZONE,
  addDaysToIsoDate,
  formatDateKeyParts,
  formatIsoDateInTimeZone,
  getDaysInGregorianMonth,
  getWeekdayChineseLabel,
  parseIsoDate,
  shiftYearMonth,
  type IsoDateString,
} from './lib/timezone'

interface DisplayPrefs {
  showLunarText: boolean
  showHolidayBadges: boolean
  showDots: boolean
}

function chunkIntoRows(
  cells: readonly CalendarGridCell[],
  cols: number,
): readonly (readonly CalendarGridCell[])[] {
  const rows: CalendarGridCell[][] = []
  for (let i = 0; i < cells.length; i += cols) {
    rows.push(cells.slice(i, i + cols))
  }
  return rows
}

function formatStatutoryStatus(
  cell: CalendarGridCell,
  yearStatus: HolidayYearStatus,
): string {
  if (cell.holiday) {
    const typeLabel = cell.holiday.isOffDay ? '法定放假（休）' : '调休补班（班）'
    return `${cell.holiday.name} · ${typeLabel}`
  }
  if (yearStatus === 'unavailable') {
    return cell.isWeekend ? '周末（该年法定节假日数据暂未公布）' : '工作日（该年法定节假日数据暂未公布）'
  }
  return cell.isWeekend ? '普通周末' : '普通工作日'
}

function App() {
  const lunarCalculator = useMemo(() => createLunarCalculator(), [])
  const holidayRepository = useMemo(() => createHolidayRepository(), [])

  const todayIso = useMemo(() => formatIsoDateInTimeZone(new Date(), CHINA_TIMEZONE), [])
  const todayParts = useMemo(() => parseIsoDate(todayIso), [todayIso])

  const [viewMode, setViewMode] = useState<CalendarViewMode>('month')
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme())
  const [cursorYearMonth, setCursorYearMonth] = useState(() => ({
    year: todayParts.year,
    month: todayParts.month,
  }))
  const [selectedDate, setSelectedDate] = useState<IsoDateString>(todayIso)
  const [holidayTick, setHolidayTick] = useState(0)

  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [jumpYear, setJumpYear] = useState<number>(todayParts.year)
  const [jumpMonth, setJumpMonth] = useState<number>(todayParts.month)
  const [prefs, setPrefs] = useState<DisplayPrefs>({
    showLunarText: true,
    showHolidayBadges: true,
    showDots: true,
  })

  const popoverRef = useRef<HTMLDivElement | null>(null)
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null)

  const cells = useMemo(() => {
    void holidayTick
    if (viewMode === 'week') {
      return buildWeekGrid(
        selectedDate,
        cursorYearMonth.month,
        todayIso,
        lunarCalculator,
        holidayRepository,
      )
    }
    return buildMonthGrid(
      cursorYearMonth.year,
      cursorYearMonth.month,
      todayIso,
      lunarCalculator,
      holidayRepository,
    )
  }, [
    viewMode,
    selectedDate,
    cursorYearMonth.year,
    cursorYearMonth.month,
    todayIso,
    lunarCalculator,
    holidayRepository,
    holidayTick,
  ])

  const visibleYears = useMemo(() => collectGridYears(cells), [cells])
  const visibleYearsKey = visibleYears.join(',')

  useEffect(() => {
    let active = true
    const yearsToLoad = visibleYearsKey
      .split(',')
      .filter(Boolean)
      .map(Number)

    void holidayRepository.loadYears(yearsToLoad).then(() => {
      if (active) {
        setHolidayTick((tick) => tick + 1)
      }
    })

    return () => {
      active = false
    }
  }, [holidayRepository, visibleYearsKey])

  useEffect(() => {
    applyThemeToDocument(theme)
    persistTheme(theme)
  }, [theme])

  useEffect(() => {
    if (!isSettingsOpen) {
      return
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        popoverRef.current?.contains(target) ||
        settingsBtnRef.current?.contains(target)
      ) {
        return
      }
      setIsSettingsOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSettingsOpen(false)
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isSettingsOpen])

  const selectedCell = useMemo(() => {
    void holidayTick
    const existing = cells.find((cell) => cell.date === selectedDate)
    if (existing) {
      return existing
    }
    const parts = parseIsoDate(selectedDate)
    const lunar = lunarCalculator.getDayInfo(selectedDate)
    const holiday = holidayRepository.getDayBadge(selectedDate)
    return {
      date: selectedDate,
      year: parts.year,
      month: parts.month,
      day: parts.day,
      inCurrentMonth: true,
      isWeekend: false,
      isToday: selectedDate === todayIso,
      lunar,
      holiday,
      subLabel: '',
      dotCount: 0,
    } satisfies CalendarGridCell
  }, [cells, selectedDate, lunarCalculator, holidayRepository, todayIso, holidayTick])

  const unavailableYears = useMemo(() => {
    void holidayTick
    return visibleYears.filter(
      (year) => holidayRepository.getYearStatus(year) === 'unavailable',
    )
  }, [visibleYears, holidayRepository, holidayTick])

  const selectedYearStatus = useMemo(() => {
    void holidayTick
    return holidayRepository.getYearStatus(selectedCell.year)
  }, [holidayRepository, selectedCell.year, holidayTick])

  const rows = useMemo(() => chunkIntoRows(cells, CALENDAR_COLS), [cells])
  const selectedWeekdayCn = getWeekdayChineseLabel(selectedDate)
  const isViewingToday =
    selectedDate === todayIso &&
    cursorYearMonth.year === todayParts.year &&
    cursorYearMonth.month === todayParts.month

  const handleSelectDate = (cell: CalendarGridCell) => {
    setSelectedDate(cell.date)
    if (cell.year !== cursorYearMonth.year || cell.month !== cursorYearMonth.month) {
      setCursorYearMonth({ year: cell.year, month: cell.month })
      setJumpYear(cell.year)
      setJumpMonth(cell.month)
    }
  }

  const handleShiftPeriod = (delta: number) => {
    if (viewMode === 'week') {
      const nextDate = addDaysToIsoDate(selectedDate, delta * 7)
      const nextParts = parseIsoDate(nextDate)
      setSelectedDate(nextDate)
      setCursorYearMonth({ year: nextParts.year, month: nextParts.month })
      setJumpYear(nextParts.year)
      setJumpMonth(nextParts.month)
      return
    }

    const nextYm = shiftYearMonth(cursorYearMonth.year, cursorYearMonth.month, delta)
    const selectedParts = parseIsoDate(selectedDate)
    const clampedDay = Math.min(
      selectedParts.day,
      getDaysInGregorianMonth(nextYm.year, nextYm.month),
    )
    setCursorYearMonth(nextYm)
    setSelectedDate(formatDateKeyParts({ year: nextYm.year, month: nextYm.month, day: clampedDay }))
    setJumpYear(nextYm.year)
    setJumpMonth(nextYm.month)
  }

  const handleGoToday = () => {
    setSelectedDate(todayIso)
    setCursorYearMonth({ year: todayParts.year, month: todayParts.month })
    setJumpYear(todayParts.year)
    setJumpMonth(todayParts.month)
    setIsSettingsOpen(false)
  }

  const handleJumpToMonth = () => {
    const safeYear = Math.min(2099, Math.max(1900, jumpYear))
    const safeMonth = Math.min(12, Math.max(1, jumpMonth))
    setCursorYearMonth({ year: safeYear, month: safeMonth })
    setSelectedDate(formatDateKeyParts({ year: safeYear, month: safeMonth, day: 1 }))
    setIsSettingsOpen(false)
  }

  return (
    <div className="viewport-stage">
      <main className="calendar-shell" aria-label="MooCalendar 哞历">
        <div className="portal-bar">
          <div className="portal-brand">
            <span className="portal-brand-dot" aria-hidden="true" />
            <span className="portal-brand-en">MooCalendar</span>
            <span className="portal-brand-zh">哞历</span>
          </div>
          <a className="portal-back-link" href="https://uucow.com/">
            <span aria-hidden="true">←</span> uucow 哞工具箱
          </a>
        </div>

        <header className="top-toolbar">
          <div className="view-track" role="tablist" aria-label="日历视图切换">
            <button
              id="calendar-tab-week"
              type="button"
              role="tab"
              aria-selected={viewMode === 'week'}
              aria-controls="calendar-grid-panel"
              className={`view-segment ${viewMode === 'week' ? 'is-active' : ''}`}
              onClick={() => setViewMode('week')}
            >
              周
            </button>
            <button
              id="calendar-tab-month"
              type="button"
              role="tab"
              aria-selected={viewMode === 'month'}
              aria-controls="calendar-grid-panel"
              className={`view-segment ${viewMode === 'month' ? 'is-active' : ''}`}
              onClick={() => setViewMode('month')}
            >
              月
            </button>
          </div>

          <div className="toolbar-actions">
            <button
              type="button"
              className="circle-icon-btn"
              data-testid="theme-toggle"
              aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              aria-pressed={theme === 'dark'}
              title={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
                  <path
                    d="M12 3v2M12 19v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M3 12h2M19 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M20.35 14.7A8.5 8.5 0 0 1 9.3 3.65a8.5 8.5 0 1 0 11.05 11.05Z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>

            <button
              ref={settingsBtnRef}
              type="button"
              className="circle-icon-btn"
              aria-label="显示设置与快速跳转"
              aria-expanded={isSettingsOpen}
              aria-controls="calendar-settings-popover"
              onClick={() => setIsSettingsOpen((open) => !open)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <circle cx="16" cy="7" r="2" stroke="currentColor" strokeWidth="1.8" />
                <circle cx="10" cy="12" r="2" stroke="currentColor" strokeWidth="1.8" />
                <circle cx="18" cy="17" r="2" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </button>
          </div>

          {isSettingsOpen && (
            <div
              id="calendar-settings-popover"
              ref={popoverRef}
              className="settings-popover"
              role="dialog"
              aria-label="快速跳转与显示设置"
            >
              <div>
                <p className="popover-section-title">主题外观</p>
                <div
                  className="view-track is-compact"
                  role="group"
                  aria-label="主题切换"
                  data-testid="theme-segmented"
                >
                  <button
                    type="button"
                    aria-pressed={theme === 'light'}
                    className={`view-segment ${theme === 'light' ? 'is-active' : ''}`}
                    onClick={() => setTheme('light')}
                  >
                    浅色
                  </button>
                  <button
                    type="button"
                    aria-pressed={theme === 'dark'}
                    className={`view-segment ${theme === 'dark' ? 'is-active' : ''}`}
                    onClick={() => setTheme('dark')}
                  >
                    深色
                  </button>
                </div>
              </div>
              <div>
                <p className="popover-section-title">快速跳转</p>
                <div className="jump-row">
                  <select
                    className="neu-select"
                    aria-label="选择年份"
                    value={jumpYear}
                    onChange={(event) => setJumpYear(Number(event.target.value))}
                  >
                    {Array.from({ length: 21 }, (_, idx) => 2015 + idx).map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}年
                      </option>
                    ))}
                  </select>
                  <select
                    className="neu-select"
                    aria-label="选择月份"
                    value={jumpMonth}
                    onChange={(event) => setJumpMonth(Number(event.target.value))}
                  >
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map((mo) => (
                      <option key={mo} value={mo}>
                        {mo}月
                      </option>
                    ))}
                  </select>
                  <button type="button" className="neu-action-btn" onClick={handleJumpToMonth}>
                    跳转
                  </button>
                </div>
              </div>

              <div>
                <p className="popover-section-title">格内显示项</p>
                <div className="toggle-list">
                  <label className="toggle-item">
                    <span>显示农历 / 节气 / 节日</span>
                    <input
                      type="checkbox"
                      checked={prefs.showLunarText}
                      onChange={(event) =>
                        setPrefs((prev) => ({ ...prev, showLunarText: event.target.checked }))
                      }
                    />
                  </label>
                  <label className="toggle-item">
                    <span>显示「休 / 班」角标</span>
                    <input
                      type="checkbox"
                      checked={prefs.showHolidayBadges}
                      onChange={(event) =>
                        setPrefs((prev) => ({
                          ...prev,
                          showHolidayBadges: event.target.checked,
                        }))
                      }
                    />
                  </label>
                  <label className="toggle-item">
                    <span>显示珊瑚橙标记点</span>
                    <input
                      type="checkbox"
                      checked={prefs.showDots}
                      onChange={(event) =>
                        setPrefs((prev) => ({ ...prev, showDots: event.target.checked }))
                      }
                    />
                  </label>
                </div>
              </div>

              <button type="button" className="neu-action-btn" onClick={handleGoToday}>
                回到今天（{todayIso}）
              </button>
            </div>
          )}
        </header>

        <section className="hero-header" aria-label="当前选中日期概览">
          <div className="hero-day-number" aria-live="polite">
            {selectedCell.day}
          </div>

          <div className="hero-meta-block">
            <div className="hero-text-stack">
              <div className="hero-weekday">{selectedWeekdayCn}</div>
              <div className="hero-year-month">
                {cursorYearMonth.year}年{cursorYearMonth.month}月
              </div>
            </div>

            <div className="nav-controls" aria-label="日期范围切换">
              <button
                type="button"
                className="nav-arrow-btn"
                aria-label={viewMode === 'week' ? '上一周' : '上一月'}
                onClick={() => handleShiftPeriod(-1)}
              >
                ‹
              </button>
              <button
                type="button"
                className={`nav-pill-btn ${isViewingToday ? 'is-today-active' : ''}`}
                onClick={handleGoToday}
              >
                今天
              </button>
              <button
                type="button"
                className="nav-arrow-btn"
                aria-label={viewMode === 'week' ? '下一周' : '下一月'}
                onClick={() => handleShiftPeriod(1)}
              >
                ›
              </button>
            </div>
          </div>
        </section>

        <section
          id="calendar-grid-panel"
          className="calendar-well"
          role="tabpanel"
          aria-labelledby={viewMode === 'week' ? 'calendar-tab-week' : 'calendar-tab-month'}
          aria-label={viewMode === 'week' ? '周视图日历' : '月视图日历'}
        >
          <div
            className="calendar-table"
            role="grid"
            aria-label={`${cursorYearMonth.year}年${cursorYearMonth.month}月日历`}
          >
            <div className="weekday-row" role="row">
              {WEEKDAY_LABELS.map((label, index) => (
                <div
                  key={label}
                  role="columnheader"
                  className={`weekday-label ${index >= 5 ? 'is-weekend' : ''}`}
                >
                  {label}
                </div>
              ))}
            </div>

            {rows.map((weekRow, rowIndex) => (
              <div key={weekRow[0]?.date ?? rowIndex} className="calendar-week-row" role="row">
                {weekRow.map((cell) => {
                  const isSelected = cell.date === selectedDate
                  const tileClasses = [
                    'day-tile',
                    !cell.inCurrentMonth && viewMode === 'month' ? 'is-outside' : '',
                    cell.isToday ? 'is-today' : '',
                    isSelected ? 'is-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')

                  return (
                    <div
                      key={cell.date}
                      role="gridcell"
                      aria-selected={isSelected}
                      className="calendar-cell-slot"
                    >
                      <button
                        type="button"
                        className={tileClasses}
                        aria-label={`${cell.date} ${cell.lunar.lunarMonthCn}${cell.lunar.lunarDayCn}${
                          cell.holiday ? ` ${cell.holiday.name}` : ''
                        }`}
                        onClick={() => handleSelectDate(cell)}
                      >
                        {prefs.showHolidayBadges && cell.holiday && (
                          <span
                            className={`holiday-tag ${
                              cell.holiday.isOffDay ? 'is-holiday' : 'is-workday'
                            }`}
                          >
                            {cell.holiday.isOffDay ? '休' : '班'}
                          </span>
                        )}

                        <span className="day-number">{cell.day}</span>

                        {prefs.showLunarText && (
                          <span className="day-subtext">{cell.subLabel}</span>
                        )}

                        {prefs.showDots && cell.dotCount > 0 && (
                          <span className="day-dots" aria-hidden="true">
                            {Array.from({ length: cell.dotCount }, (_, dotIndex) => (
                              <span key={dotIndex} className="coral-dot" />
                            ))}
                          </span>
                        )}
                      </button>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </section>

        {unavailableYears.length > 0 && (
          <div className="holiday-notice" role="status">
            {unavailableYears.join('、')} 年法定节假日数据尚未公布，当前仅展示基础日历与农历信息。
          </div>
        )}

        <section className="detail-card" aria-label="选中日期详情" aria-live="polite">
          <div className="detail-header">
            <h2 className="detail-title">
              {selectedCell.year}年{selectedCell.month}月{selectedCell.day}日 · {selectedWeekdayCn}
            </h2>
            <div className="detail-pills">
              {selectedCell.isToday && <span className="detail-pill">今天</span>}
              {selectedCell.holiday && (
                <span
                  className={`detail-pill ${
                    selectedCell.holiday.isOffDay ? 'is-holiday' : 'is-workday'
                  }`}
                >
                  {selectedCell.holiday.name} · {selectedCell.holiday.isOffDay ? '休' : '班'}
                </span>
              )}
            </div>
          </div>

          <div className="detail-grid">
            <div className="detail-item">
              <span className="detail-label">农历</span>
              <span className="detail-value">
                {selectedCell.lunar.lunarYearCn}年 {selectedCell.lunar.lunarMonthCn}
                {selectedCell.lunar.lunarDayCn}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">干支 · 生肖</span>
              <span className="detail-value">
                {selectedCell.lunar.ganZhiYear}年 {selectedCell.lunar.ganZhiMonth}月{' '}
                {selectedCell.lunar.ganZhiDay}日 · 属{selectedCell.lunar.zodiac}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">二十四节气</span>
              <span className="detail-value">{selectedCell.lunar.solarTerm ?? '无'}</span>
            </div>

            <div className="detail-item">
              <span className="detail-label">法定节假日 / 调休</span>
              <span className="detail-value">
                {formatStatutoryStatus(selectedCell, selectedYearStatus)}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">农历节日</span>
              <span className="detail-value">
                {selectedCell.lunar.lunarFestivals.length > 0
                  ? selectedCell.lunar.lunarFestivals.join('、')
                  : '无'}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">公历节日</span>
              <span className="detail-value">
                {selectedCell.lunar.solarFestivals.length > 0
                  ? selectedCell.lunar.solarFestivals.join('、')
                  : '无'}
              </span>
            </div>
          </div>
        </section>

        <footer className="brand-footer">
          <span>MooCalendar 哞历 · 纯前端本地运算</span>
          <span>时区：Asia/Shanghai</span>
        </footer>
      </main>
    </div>
  )
}

export default App
