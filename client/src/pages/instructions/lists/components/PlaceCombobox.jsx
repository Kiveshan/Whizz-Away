import { useId, useMemo, useRef, useState, useEffect } from "react"

const MAX_SUGGESTIONS = 50

// Same loose matching as the server: case-insensitive, ignoring spaces and dashes.
const normalize = (value) => String(value || "").toLowerCase().replace(/[\s-]/g, "")

/**
 * Free-text input with a type-ahead dropdown of known places. Typing filters the list;
 * picking a suggestion fills the box, but any text can still be searched.
 * Keyboard: ↓/↑ to move, Enter to pick, Esc to close.
 */
const PlaceCombobox = ({ icon, value, onChange, places, placeholder, ariaLabel, emptyHint }) => {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listRef = useRef(null)

  const suggestions = useMemo(() => {
    const term = normalize(value)
    const matches = term ? places.filter((p) => normalize(p.name).includes(term)) : places
    // Hide the list once the box already holds exactly the one place it would suggest.
    if (matches.length === 1 && normalize(matches[0].name) === term) return []
    return matches.slice(0, MAX_SUGGESTIONS)
  }, [places, value])

  useEffect(() => setActive(-1), [value])

  useEffect(() => {
    if (active < 0 || !listRef.current) return
    listRef.current.children[active]?.scrollIntoView?.({ block: "nearest" })
  }, [active])

  const showList = open && (suggestions.length > 0 || (value && places.length > 0))

  const pick = (name) => {
    onChange(name)
    setOpen(false)
  }

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setOpen(true)
      setActive((i) => Math.min(i + 1, suggestions.length - 1))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, -1))
    } else if (e.key === "Enter" && open && active >= 0 && suggestions[active]) {
      e.preventDefault()
      pick(suggestions[active].name)
    } else if (e.key === "Escape" && open) {
      e.preventDefault()
      setOpen(false)
    }
  }

  return (
    <div className="instruction-search-bar-field">
      <span className="instruction-search-bar-icon">{icon}</span>
      <input
        type="text"
        className="instruction-search-bar-input"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <ul id={listId} ref={listRef} role="listbox" aria-label={`${ariaLabel} suggestions`} className="place-combobox-list">
          {suggestions.length === 0 ? (
            <li className="place-combobox-empty">{emptyHint}</li>
          ) : (
            suggestions.map((place, index) => (
              <li
                key={place.name}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={`place-combobox-option${index === active ? " active" : ""}`}
                // mousedown, not click: fires before the input's blur closes the list
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(place.name)
                }}
                onMouseEnter={() => setActive(index)}
              >
                <span className="place-combobox-name">{place.name}</span>
                <span className="place-combobox-count">{place.count}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}

export default PlaceCombobox
