/**
 * useRoutePlaces — starting points and destinations used on existing instructions,
 * for the instruction search bar's From/To suggestions. Most used first.
 *
 * Suggestions are a convenience: if the request fails the lists stay empty and the
 * boxes still work as plain free-text search.
 *
 * @param {string|number} [clientId]  only places used by this client
 * @returns {{ from: {name:string, count:number}[], to: {name:string, count:number}[] }}
 */

import { useState, useEffect } from "react";
import api from "../api.js";

const EMPTY = { from: [], to: [] };

export function useRoutePlaces(clientId) {
  const [places, setPlaces] = useState(EMPTY);

  useEffect(() => {
    let cancelled = false;
    const params = clientId ? `?${new URLSearchParams({ clientId })}` : "";

    // Wrapped so a synchronous throw (or a non-promise return) lands in .catch too.
    Promise.resolve()
      .then(() => api.get(`/api/instructions/route-places${params}`))
      .then((res) => {
        if (cancelled) return;
        const data = res?.data || {};
        setPlaces({
          from: Array.isArray(data.from) ? data.from : [],
          to: Array.isArray(data.to) ? data.to : [],
        });
      })
      .catch((err) => {
        console.error("Error loading route places for search suggestions", err);
        if (!cancelled) setPlaces(EMPTY);
      });

    return () => {
      cancelled = true;
    };
  }, [clientId]);

  return places;
}
