/**
 * useInstructionSearch — debounced search against /api/instructions/search, shared by
 * the client overview pages and the per-client instruction lists.
 *
 * Inputs, all optional, combined with AND on the server:
 *   q        — free text: container, client ref, booking ref, KSM ref or instruction #
 *   from     — starting point (pickup)
 *   to       — destination (dropoff)
 *   dateFrom — created on or after this day (YYYY-MM-DD)
 *   dateTo   — created on or before this day (YYYY-MM-DD)
 *
 * Only the latest search may update state: a slow response for a partial term
 * (e.g. "SEP") is discarded once the user has typed further (e.g. "SEP 92").
 *
 * @param {string|{q?, from?, to?, dateFrom?, dateTo?}} initialSearch  pre-filled search
 *        (e.g. carried over via navigation). A plain string is the free-text term.
 * @param {string|number} [clientId]  restrict matches to one client
 *
 * @returns {{
 *   search:      {q, from, to, dateFrom, dateTo}: string,  // live input values
 *   setSearchField: (field: "q"|"from"|"to"|"dateFrom"|"dateTo", value: string) => void,
 *   clearSearch: () => void,
 *   searchState: {q?, from?, to?, dateFrom?, dateTo?} | undefined, // trimmed, for navigation state
 *   query:       string,                 // shorthand for search.q
 *   setQuery:    (q: string) => void,    // shorthand for setSearchField("q", ...)
 *   isSearching: boolean,                // a (debounced) search is active
 *   results:     SearchResult[] | null,  // null until the active search has returned
 *   matchedKeys: Set<string> | null,     // m1keys of results, for filtering loaded lists
 *   loading:     boolean,              // active search awaiting its response
 *   error:       string | null,
 *   retry:       () => void,          // re-run the current search after an error
 * }}
 */

import { useState, useEffect, useMemo, useCallback } from "react";
import api from "../api.js";

const DEBOUNCE_MS = 400;
const FIELDS = ["q", "from", "to", "dateFrom", "dateTo"];
const EMPTY_SEARCH = Object.fromEntries(FIELDS.map((f) => [f, ""]));

const toSearch = (initial) => {
  if (typeof initial === "string") return { ...EMPTY_SEARCH, q: initial };
  if (initial && typeof initial === "object") {
    return Object.fromEntries(FIELDS.map((f) => [f, typeof initial[f] === "string" ? initial[f] : ""]));
  }
  return { ...EMPTY_SEARCH };
};

const trimSearch = (search) => Object.fromEntries(FIELDS.map((f) => [f, search[f].trim()]));
const hasAnyTerm = (trimmed) => FIELDS.some((f) => trimmed[f] !== "");
// Stable identity for a search, so a response can be matched to the search it answers.
const searchKey = (trimmed) => JSON.stringify(FIELDS.map((f) => trimmed[f]));

export function useInstructionSearch(initialSearch = "", clientId) {
  const [search, setSearch] = useState(() => toSearch(initialSearch));
  const [debounced, setDebounced] = useState(() => trimSearch(toSearch(initialSearch)));
  // Each response is tagged with the search it answers; anything for another search is ignored.
  const [response, setResponse] = useState({ key: null, rows: null, error: null });
  const [attempt, setAttempt] = useState(0);

  const trimmedLive = useMemo(() => trimSearch(search), [search]);
  const liveKey = searchKey(trimmedLive);

  useEffect(() => {
    // Clearing every box takes effect immediately; only typing is debounced.
    if (!hasAnyTerm(trimmedLive)) {
      setDebounced(trimmedLive);
      return;
    }
    const timer = setTimeout(() => setDebounced(trimmedLive), DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // trimmedLive is captured via liveKey; re-run only when the trimmed values change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey]);

  const key = searchKey(debounced);
  const isSearching = hasAnyTerm(debounced);

  useEffect(() => {
    if (!isSearching) return;

    let cancelled = false;

    const runSearch = async () => {
      try {
        const params = new URLSearchParams();
        FIELDS.forEach((f) => {
          if (debounced[f]) params.append(f, debounced[f]);
        });
        if (clientId) params.append("clientId", clientId);
        const res = await api.get(`/api/instructions/search?${params}`);
        if (!cancelled) setResponse({ key, rows: res.data || [], error: null });
      } catch (err) {
        console.error("Error running instruction search", err);
        if (!cancelled) setResponse({ key, rows: null, error: "Search failed. Please try again." });
      }
    };

    runSearch();
    return () => {
      cancelled = true;
    };
    // debounced is captured via key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, isSearching, clientId, attempt]);

  const current = isSearching && response.key === key ? response : null;
  const results = current ? current.rows : null;
  const error = current ? current.error : null;
  const loading = isSearching && !current;

  const matchedKeys = useMemo(
    () => (results ? new Set(results.map((r) => String(r.m1key))) : null),
    [results]
  );

  const setSearchField = useCallback((field, value) => {
    setSearch((prev) => ({ ...prev, [field]: value }));
  }, []);

  const setQuery = useCallback((value) => setSearchField("q", value), [setSearchField]);

  const clearSearch = useCallback(() => setSearch({ ...EMPTY_SEARCH }), []);

  const retry = useCallback(() => {
    setResponse({ key: null, rows: null, error: null });
    setAttempt((n) => n + 1);
  }, []);

  // Only the boxes in use, so navigation state stays small and readable.
  const searchState = useMemo(() => {
    const entries = FIELDS.filter((f) => trimmedLive[f]).map((f) => [f, trimmedLive[f]]);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }, [trimmedLive]);

  return {
    search,
    setSearchField,
    clearSearch,
    searchState,
    query: search.q,
    setQuery,
    isSearching,
    results,
    matchedKeys,
    loading,
    error,
    retry,
  };
}
