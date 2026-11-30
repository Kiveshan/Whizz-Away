import { useRoutePlaces } from "../../../../hooks/useRoutePlaces"
import PlaceCombobox from "./PlaceCombobox"
import DateRangePicker from "./DateRangePicker"
import "../../css/InstructionSearchBar.css"

const ICON_PROPS = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
}

const SearchIcon = () => (
  <svg {...ICON_PROPS}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
)

const StartIcon = () => (
  <svg {...ICON_PROPS}>
    <circle cx="12" cy="12" r="3" />
    <circle cx="12" cy="12" r="8" />
  </svg>
)

const PinIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11Z" />
    <circle cx="12" cy="10" r="2" />
  </svg>
)

const SwapIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M7 4 3 8l4 4" />
    <path d="M3 8h13" />
    <path d="m17 20 4-4-4-4" />
    <path d="M21 16H8" />
  </svg>
)

/**
 * Search inputs shared by the instruction overview pages and per-client lists: a free-text
 * box for refs/containers/instruction #, plus "From" (starting point) and "To" (destination)
 * boxes with type-ahead suggestions of places used on existing instructions, and a
 * creation date range. Any combination can be used; everything filled in must match.
 * State lives in useInstructionSearch.
 *
 * @param {string|number} [clientId]  limit place suggestions to this client's instructions
 */
const InstructionSearchBar = ({ search, onChange, onClear, clientId }) => {
  const places = useRoutePlaces(clientId)
  const hasInput = Boolean(search.q || search.from || search.to || search.dateFrom || search.dateTo)
  const canSwap = Boolean(search.from || search.to)

  const swapRoute = () => {
    onChange("from", search.to)
    onChange("to", search.from)
  }

  return (
    <div className="instruction-search-bar" role="search">
      <div className="instruction-search-bar-field instruction-search-bar-text">
        <span className="instruction-search-bar-icon">
          <SearchIcon />
        </span>
        <input
          type="text"
          className="instruction-search-bar-input"
          placeholder="Search by container, client ref, booking ref, KSM ref or instruction #"
          aria-label="Search instructions"
          title="Search by container, client ref, booking ref, KSM ref or instruction #"
          value={search.q}
          onChange={(e) => onChange("q", e.target.value)}
        />
      </div>

      <div className="instruction-search-bar-route">
        <PlaceCombobox
          icon={<StartIcon />}
          placeholder="From"
          ariaLabel="Starting point"
          emptyHint="No starting point matches — searching for this text anyway"
          places={places.from}
          value={search.from}
          onChange={(value) => onChange("from", value)}
        />
        <button
          type="button"
          className="instruction-search-bar-swap"
          onClick={swapRoute}
          disabled={!canSwap}
          title="Swap starting point and destination"
          aria-label="Swap starting point and destination"
        >
          <SwapIcon />
        </button>
        <PlaceCombobox
          icon={<PinIcon />}
          placeholder="To"
          ariaLabel="Destination"
          emptyHint="No destination matches — searching for this text anyway"
          places={places.to}
          value={search.to}
          onChange={(value) => onChange("to", value)}
        />
      </div>

      <DateRangePicker from={search.dateFrom} to={search.dateTo} onChange={onChange} />

      {onClear && (
        <button
          type="button"
          className="instruction-search-bar-clear"
          onClick={onClear}
          disabled={!hasInput}
          aria-hidden={!hasInput}
          tabIndex={hasInput ? 0 : -1}
        >
          Clear all
        </button>
      )}
    </div>
  )
}

export default InstructionSearchBar
