import { useEffect, useId, useRef, useState } from "react"

// Dates are plain calendar days in the user's local time, as YYYY-MM-DD strings
// (the format <input type="date"> and the search API both use).
const toIso = (date) => {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

const fromIso = (iso) => {
  const [y, m, d] = iso.split("-").map(Number)
  return new Date(y, m - 1, d)
}

const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

/** Quick ranges, relative to today. Each returns [from, to] as YYYY-MM-DD. */
export const DATE_PRESETS = [
  { label: "Today", range: (t) => [t, t] },
  { label: "Yesterday", range: (t) => [addDays(t, -1), addDays(t, -1)] },
  { label: "Last 7 days", range: (t) => [addDays(t, -6), t] },
  { label: "Last 30 days", range: (t) => [addDays(t, -29), t] },
  { label: "This month", range: (t) => [new Date(t.getFullYear(), t.getMonth(), 1), t] },
  {
    label: "Last month",
    range: (t) => [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)],
  },
  { label: "This year", range: (t) => [new Date(t.getFullYear(), 0, 1), t] },
].map((preset) => ({
  ...preset,
  dates: (today) => preset.range(new Date(today.getFullYear(), today.getMonth(), today.getDate())).map(toIso),
}))

const formatDay = (iso, withYear = true) =>
  fromIso(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  })

/** "1 Oct – 31 Oct 2026", "From 1 Oct 2026", "Until 31 Oct 2026", or "" for no range. */
export const describeDateRange = (from, to) => {
  if (from && to) {
    if (from === to) return formatDay(from)
    const sameYear = from.slice(0, 4) === to.slice(0, 4)
    return `${formatDay(from, !sameYear)} – ${formatDay(to)}`
  }
  if (from) return `From ${formatDay(from)}`
  if (to) return `Until ${formatDay(to)}`
  return ""
}

const CalendarIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18" />
  </svg>
)

/**
 * Compact date-range field for the instruction search bar. Shows the chosen range (or
 * "Any date"); clicking opens a panel with quick presets and From/To date pickers.
 * Either end may be left open. Changes apply as they are made.
 */
const DateRangePicker = ({ from, to, onChange, label = "Created" }) => {
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef(null)
  const hasRange = Boolean(from || to)
  const summary = describeDateRange(from, to)
  const today = new Date()

  // Close on a click outside, or Esc anywhere while open.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const setRange = (nextFrom, nextTo) => {
    onChange("dateFrom", nextFrom)
    onChange("dateTo", nextTo)
  }

  return (
    <div className="date-range" ref={wrapperRef}>
      <button
        type="button"
        className={`date-range-trigger${hasRange ? " has-value" : ""}${open ? " open" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${label} date range: ${summary || "any date"}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="instruction-search-bar-icon">
          <CalendarIcon />
        </span>
        <span className={`date-range-summary${hasRange ? "" : " placeholder"}`}>{summary || "Any date"}</span>
      </button>
      {hasRange && (
        <button
          type="button"
          className="date-range-reset"
          aria-label="Clear date range"
          title="Clear date range"
          onClick={() => setRange("", "")}
        >
          ×
        </button>
      )}

      {open && (
        <div id={panelId} role="dialog" aria-label={`${label} date range`} className="date-range-panel">
          <div className="date-range-heading">{label} between</div>
          <div className="date-range-presets">
            {DATE_PRESETS.map((preset) => {
              const [presetFrom, presetTo] = preset.dates(today)
              const active = presetFrom === from && presetTo === to
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`date-range-preset${active ? " active" : ""}`}
                  aria-pressed={active}
                  onClick={() => {
                    setRange(presetFrom, presetTo)
                    setOpen(false)
                  }}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>

          <div className="date-range-inputs">
            <label className="date-range-input">
              <span>From</span>
              <input
                type="date"
                aria-label={`${label} from`}
                value={from}
                max={to || undefined}
                onChange={(e) => onChange("dateFrom", e.target.value)}
              />
            </label>
            <span className="date-range-dash" aria-hidden="true">
              –
            </span>
            <label className="date-range-input">
              <span>To</span>
              <input
                type="date"
                aria-label={`${label} to`}
                value={to}
                min={from || undefined}
                onChange={(e) => onChange("dateTo", e.target.value)}
              />
            </label>
          </div>

          <div className="date-range-footer">
            <button type="button" className="date-range-link" disabled={!hasRange} onClick={() => setRange("", "")}>
              Any date
            </button>
            <button type="button" className="date-range-done" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default DateRangePicker
