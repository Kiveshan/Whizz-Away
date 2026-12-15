/**
 * useContainerManagement — container list state and operations for instruction forms.
 *
 * Manages: container array, field errors, loading/modified flags, delete flow
 * (including legs-exist check). Rate amount fetching (surcharge, hazardous, VGM)
 * is handled internally via fetchRatesService.
 *
 * @param {object} options
 * @param {boolean} [options.isImport]           – true for import shipment type
 * @param {boolean} [options.isExport]           – true for export shipment type
 * @param {boolean} [options.isCrossHaul]        – true for cross-haul shipment type
 * @param {boolean} [options.isWeightBased]      – true when weight-based rate mode
 * @param {string}  [options.clientId]           – current client (for rate fetching)
 * @param {string}  [options.pickup]             – current pickup location
 * @param {string}  [options.dropoff]            – current dropoff location
 * @param {string}  [options.shipmentTypeId]     – current shipment type id string
 * @param {boolean} [options.isAddOn]            – skip uniqueness check for add-on type
 * @param {boolean} [options.isReadOnly]         – guard: block delete if true
 * @param {string}  [options.instructionId]      – for container legs-exist check
 * @param {function} [options.onRecalculateTotalCost] – () => void — triggers cost recalc
 * @param {function} [options.onUpdateFormCounts]     – ({ num_six_meters, num_twelve_meters, num_abnormal, num_breakbulk }) => void
 *                                                      called after a container is confirmed-deleted so form counts stay in sync
 * @param {function} [options.onRequestConfirmation]  – (message) => void
 *                                                      called by handleRequestDeleteContainer to open the delete-container modal
 * @param {function} [options.onError]               – (message) => void — called on API errors
 *
 * @returns {{
 *   containers:               object[],
 *   setContainers:            function,
 *   containersRef:            React.MutableRefObject<object[]>,
 *   containerFieldErrors:     object,
 *   setContainerFieldErrors:  function,
 *   isContainerLoading:       boolean,
 *   setIsContainerLoading:    function,
 *   isContainerDataModified:  boolean,
 *   setIsContainerDataModified: function,
 *   containerSuccessMessage:  string,
 *   setContainerSuccessMessage: function,
 *   containerToDelete:        object | null,
 *   initializeContainers:     (currentContainers: object[], counts: object) => void,
 *   handleContainerChange:    (id, field, value) => Promise<void>,
 *   validateContainerUniqueness: () => boolean,
 *   handleRequestDeleteContainer: (container) => Promise<void>,
 *   confirmDeleteContainer:   () => void,
 *   cancelDeleteContainer:    () => void,
 * }}
 */

import { useState, useRef, useCallback } from "react";
import {
  fetchRates as fetchRatesService,
  checkContainerLegsExist as checkContainerLegsExistService,
} from "../services/instructionService.js";

// Valid container types, and a pure helper to derive form counts from the
// container rows. In the row-as-source-of-truth model the counts are always a
// projection of the container list, never edited directly.
const CONTAINER_TYPES = ["6m", "12m", "Abnormal", "BreakBulk"];

export function deriveCounts(list = []) {
  return {
    num_six_meters: list.filter((c) => c.containerType === "6m").length,
    num_twelve_meters: list.filter((c) => c.containerType === "12m").length,
    num_abnormal: list.filter((c) => c.containerType === "Abnormal").length,
    num_breakbulk: list.filter((c) => c.containerType === "BreakBulk").length,
  };
}

export function useContainerManagement({
  isImport = false,
  isExport = false,
  isCrossHaul = false,
  isWeightBased = false,
  clientId = "",
  pickup = "",
  dropoff = "",
  shipmentTypeId = "",
  isAddOn = false,
  isReadOnly = false,
  instructionId = null,
  onRecalculateTotalCost = null,
  onUpdateFormCounts = null,
  onRequestConfirmation = null,
  onError = null,
} = {}) {
  const [containers, setContainers] = useState([]);
  const containersRef = useRef([]);

  const [containerFieldErrors, setContainerFieldErrors] = useState({});
  const [containerSuccessMessage, setContainerSuccessMessage] = useState("");
  const [isContainerLoading, setIsContainerLoading] = useState(false);
  const [isContainerDataModified, setIsContainerDataModified] = useState(false);
  const [containerToDelete, setContainerToDelete] = useState(null);

  // Keep containersRef in sync (called imperatively, not via useEffect, to avoid
  // stale-closure issues in synchronous save handlers)
  const syncRef = useCallback((newContainers) => {
    containersRef.current = newContainers;
  }, []);

  // Wrap setContainers to keep the ref in sync
  const setContainersAndRef = useCallback((updater) => {
    setContainers((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      containersRef.current = next;
      return next;
    });
  }, []);

  // ── Removed-row buffer ──────────────────────────────────────────────────────
  // Lowering a container count drops rows off the end of that type. Users edit
  // the count by typing, so going 20 → 100 passes through "1" or "" (0), which
  // would otherwise wipe every captured row. Rows dropped by a count change are
  // parked here (per type, in original order) and restored first when the count
  // goes back up. Explicit row deletes do NOT go through this buffer.
  const removedRowsRef = useRef({ "6m": [], "12m": [], Abnormal: [], BreakBulk: [] });

  const clearRemovedRows = useCallback(() => {
    removedRowsRef.current = { "6m": [], "12m": [], Abnormal: [], BreakBulk: [] };
  }, []);

  const parkRemovedRows = useCallback((rows) => {
    const byType = {};
    rows.forEach((r) => {
      if (!byType[r.containerType]) byType[r.containerType] = [];
      byType[r.containerType].push(r);
    });
    Object.entries(byType).forEach(([type, list]) => {
      removedRowsRef.current[type] = [...list, ...(removedRowsRef.current[type] || [])];
    });
  }, []);

  const takeRemovedRows = useCallback((type, n) => {
    const parked = removedRowsRef.current[type] || [];
    if (n <= 0 || parked.length === 0) return [];
    const taken = parked.slice(0, n);
    removedRowsRef.current[type] = parked.slice(n);
    return taken;
  }, []);

  const needsWeightFor = useCallback(
    () =>
      isImport ||
      isExport ||
      String(shipmentTypeId) === "2" ||
      String(shipmentTypeId) === "3",
    [isImport, isExport, shipmentTypeId]
  );

  const makeBlankContainer = useCallback(
    (type, id) => ({
      id,
      containerKey: null,
      containerNum: "",
      fileRef: "",
      weight: needsWeightFor() ? "" : null,
      containerType: type,
      cargoDescription: "",
      hazardous: false,
      addSurcharges: false,
      surchargeAmount: 0,
      is_12m_surcharge: type === "12m",
      surcharge_12m_amount: 0,
      hazardousAmount: 0,
      vgm: false,
      vgmAmount: 0,
    }),
    [needsWeightFor]
  );

  // A restored row keeps its captured data, but its weight field must match the
  // current shipment type (weight-bearing types use "" for empty, others null).
  const normaliseRestored = useCallback(
    (row, id) => {
      const needsWeight = needsWeightFor();
      const weight = needsWeight
        ? row.weight === null || row.weight === undefined ? "" : row.weight
        : null;
      return { ...row, id, weight };
    },
    [needsWeightFor]
  );

  // ── adjustContainerCount ────────────────────────────────────────────────────
  // Bring the number of rows of `type` to `newCount`: drop rows off the end
  // (parking them) or append rows, restoring parked ones before adding blanks.

  const adjustContainerCount = useCallback(
    (type, newCount) => {
      if (!CONTAINER_TYPES.includes(type)) return;
      const target = Math.max(0, Number(newCount) || 0);
      const current = containersRef.current;
      const ofType = current.filter((c) => c.containerType === type);

      if (target < ofType.length) {
        const toRemove = ofType.slice(target);
        parkRemovedRows(toRemove);
        const removeSet = new Set(toRemove);
        setContainersAndRef(current.filter((c) => !removeSet.has(c)));
      } else if (target > ofType.length) {
        const needed = target - ofType.length;
        let nextId = current.length > 0 ? Math.max(...current.map((c) => c.id)) + 1 : 1;
        const restored = takeRemovedRows(type, needed).map((r) =>
          normaliseRestored(r, nextId++)
        );
        const blanks = Array.from({ length: needed - restored.length }, () =>
          makeBlankContainer(type, nextId++)
        );
        setContainersAndRef([...current, ...restored, ...blanks]);
      }
    },
    [setContainersAndRef, parkRemovedRows, takeRemovedRows, normaliseRestored, makeBlankContainer]
  );

  // Public setter: a wholesale replace (e.g. loading an instruction from the
  // server) invalidates parked rows; functional updates keep them.
  const setContainersPublic = useCallback(
    (updater) => {
      if (typeof updater !== "function") clearRemovedRows();
      setContainersAndRef(updater);
    },
    [setContainersAndRef, clearRemovedRows]
  );

  // ── clearContainerFieldError ────────────────────────────────────────────────

  const clearContainerFieldError = useCallback((containerId, fieldType) => {
    setContainerFieldErrors((prev) => ({
      ...prev,
      [`${fieldType}-${containerId}`]: "",
    }));
  }, []);

  // ── initializeContainers ────────────────────────────────────────────────────
  // Explicit-parameter version (Flag 4): no closure over containers state.

  const initializeContainers = useCallback(
    (currentContainers = [], counts = {}) => {
      const numSix = counts.num_six_meters ?? counts["6m"] ?? 0;
      const numTwelve = counts.num_twelve_meters ?? counts["12m"] ?? 0;
      const numAbnormal = counts.num_abnormal ?? counts["Abnormal"] ?? 0;
      const numBreakBulk = counts.num_breakbulk ?? counts["BreakBulk"] ?? 0;

      // Guard: if all counts are zero and there are existing containers, keep them
      if (
        currentContainers.length > 0 &&
        numSix === 0 &&
        numTwelve === 0 &&
        numAbnormal === 0 &&
        numBreakBulk === 0
      ) {
        return;
      }

      // A fresh start (no current rows) discards anything parked from before.
      if (currentContainers.length === 0) clearRemovedRows();

      // Group existing containers by type for data-preservation
      const byType = { "6m": [], "12m": [], Abnormal: [], BreakBulk: [] };
      currentContainers.forEach((c) => {
        if (byType[c.containerType]) byType[c.containerType].push(c);
      });

      const containersList = [];
      let nextId = 1;

      // Keep the first `count` existing rows; park the rest; top up from the
      // parked rows before creating blanks.
      const build = (type, count) => {
        const existing = byType[type];
        existing.slice(0, count).forEach((c) => containersList.push({ ...c, id: nextId++ }));
        if (existing.length > count) {
          parkRemovedRows(existing.slice(count));
          return;
        }
        const needed = count - existing.length;
        const restored = takeRemovedRows(type, needed);
        restored.forEach((r) => containersList.push(normaliseRestored(r, nextId++)));
        for (let i = restored.length; i < needed; i++) {
          containersList.push(makeBlankContainer(type, nextId++));
        }
      };

      build("6m", numSix);
      build("12m", numTwelve);
      build("Abnormal", numAbnormal);
      if (isCrossHaul || numBreakBulk > 0) {
        build("BreakBulk", numBreakBulk);
      } else {
        build("BreakBulk", 0);
      }

      setContainersAndRef(containersList);
      setIsContainerLoading(false);
    },
    [
      isCrossHaul, setContainersAndRef, clearRemovedRows, parkRemovedRows,
      takeRemovedRows, normaliseRestored, makeBlankContainer,
    ]
  );

  // ── Rate amount helpers ─────────────────────────────────────────────────────

  const fetchSurchargeForContainer = useCallback(
    async (containerId) => {
      if (!clientId || !pickup || !dropoff) return;
      try {
        const ratesData = await fetchRatesService(clientId, pickup, dropoff);
        const amount = ratesData?.surcharge || 0;
        const is12mSurcharge = Boolean(ratesData?.surcharge_12m);
        const amount12m = ratesData?.surcharge_12m || 0;
        setContainersAndRef((prev) =>
          prev.map((c) =>
            c.id === containerId
              ? { ...c, surchargeAmount: Number(amount), is_12m_surcharge: is12mSurcharge, surcharge_12m_amount: Number(amount12m) }
              : c
          )
        );
        onRecalculateTotalCost?.();
      } catch (error) {
        console.error("[useContainerManagement] Error fetching surcharge amount:", error);
        setContainersAndRef((prev) =>
          prev.map((c) =>
            c.id === containerId ? { ...c, surchargeAmount: 0 } : c
          )
        );
      }
    },
    [clientId, pickup, dropoff, setContainersAndRef, onRecalculateTotalCost]
  );

  const fetchHazardousForContainer = useCallback(
    async (containerId) => {
      if (!clientId || !pickup || !dropoff) return;
      try {
        const ratesData = await fetchRatesService(clientId, pickup, dropoff);
        const amount = ratesData?.hazardous || 0;
        setContainersAndRef((prev) =>
          prev.map((c) =>
            c.id === containerId
              ? { ...c, hazardousAmount: Number(amount) }
              : c
          )
        );
        setTimeout(() => onRecalculateTotalCost?.(), 0);
      } catch (error) {
        console.error("[useContainerManagement] Error fetching hazardous amount:", error);
        setContainersAndRef((prev) =>
          prev.map((c) =>
            c.id === containerId ? { ...c, hazardousAmount: 0 } : c
          )
        );
      }
    },
    [clientId, pickup, dropoff, setContainersAndRef, onRecalculateTotalCost]
  );

  const fetchVgmForContainer = useCallback(
    async (containerId) => {
      if (!clientId || !pickup || !dropoff) return;
      try {
        const ratesData = await fetchRatesService(clientId, pickup, dropoff);
        const amount = ratesData?.vgm || 0;
        setContainersAndRef((prev) =>
          prev.map((c) =>
            c.id === containerId ? { ...c, vgmAmount: Number(amount) } : c
          )
        );
        onRecalculateTotalCost?.();
      } catch (error) {
        console.error("[useContainerManagement] Error fetching VGM amount:", error);
        setContainersAndRef((prev) =>
          prev.map((c) =>
            c.id === containerId ? { ...c, vgmAmount: 0 } : c
          )
        );
      }
    },
    [clientId, pickup, dropoff, setContainersAndRef, onRecalculateTotalCost]
  );

  // ── changeContainersType ────────────────────────────────────────────────────
  // Switch one or more containers to a new type in place, preserving each row's
  // data (number, weight, cargo, hazardous, VGM) and its stable id. Counts are
  // re-derived from the rows. Shared by the per-row type dropdown and the
  // multi-select "set selected to type" action.

  const changeContainersType = useCallback(
    (ids, newType) => {
      if (isReadOnly) return;
      if (!CONTAINER_TYPES.includes(newType)) return;
      const idSet = new Set(Array.isArray(ids) ? ids : [ids]);
      if (idSet.size === 0) return;
      const surchargedIds = [];
      setContainersAndRef((prev) => {
        const next = prev.map((c) => {
          if (!idSet.has(c.id)) return c;
          if (c.addSurcharges) surchargedIds.push(c.id);
          return {
            ...c,
            containerType: newType,
            // 12m surcharge only applies to 12m rows; re-fetched below if needed
            is_12m_surcharge: newType === "12m" ? c.is_12m_surcharge : false,
            surcharge_12m_amount: newType === "12m" ? c.surcharge_12m_amount : 0,
          };
        });
        onUpdateFormCounts?.(deriveCounts(next));
        return next;
      });
      setIsContainerDataModified(true);
      // Surcharge amounts can differ by type, so re-fetch affected surcharged
      // rows; otherwise just recalculate the total.
      if (surchargedIds.length > 0) {
        surchargedIds.forEach((cid) => fetchSurchargeForContainer(cid));
      } else {
        onRecalculateTotalCost?.();
      }
    },
    [
      isReadOnly, setContainersAndRef, onUpdateFormCounts,
      fetchSurchargeForContainer, onRecalculateTotalCost,
    ]
  );

  // ── handleContainerChange ───────────────────────────────────────────────────

  const handleContainerChange = useCallback(
    async (id, field, value) => {
      // Normalize field name alias
      if (field === "file_ref") field = "fileRef";

      // ── containerNum validation ──
      if (field === "containerNum") {
        if (value.length > 20) return;
        let newValue = "";
        for (const char of value) {
          if (/^[a-zA-Z0-9]$/.test(char)) newValue += char;
        }
        if (newValue !== value) return;
        clearContainerFieldError(id, "container");
      }

      // ── fileRef ──
      if (field === "fileRef") {
        if (value.length > 20) return;
        setContainersAndRef((prev) =>
          prev.map((c) => (c.id === id ? { ...c, fileRef: value } : c))
        );
        setIsContainerDataModified(true);
        return;
      }

      // ── weight sanitization ──
      if (field === "weight") {
        clearContainerFieldError(id, "weight");
        const needsWeight =
          isImport ||
          String(shipmentTypeId) === "2" ||
          String(shipmentTypeId) === "3";
        if (!needsWeight) return;

        let sanitized = "";
        if (value && value.trim() !== "") {
          if (/^[0-9]*\.?[0-9]*$/.test(value.trim())) {
            const num = parseFloat(value.trim());
            sanitized = !isNaN(num) && num >= 0 ? num : value;
          } else {
            return; // invalid format
          }
        }
        setContainersAndRef((prev) =>
          prev.map((c) => (c.id === id ? { ...c, weight: sanitized } : c))
        );
        setIsContainerDataModified(true);
        return;
      }

      // ── checkbox fields (hazardous, addSurcharges, vgm) ──
      if (field === "hazardous" || field === "addSurcharges" || field === "vgm") {
        if (field === "addSurcharges") {
          if (value) {
            setContainersAndRef((prev) =>
              prev.map((c) => (c.id === id ? { ...c, addSurcharges: true } : c))
            );
            fetchSurchargeForContainer(id);
          } else {
            setContainersAndRef((prev) =>
              prev.map((c) =>
                c.id === id
                  ? { ...c, addSurcharges: false, surchargeAmount: 0, is_12m_surcharge: false, surcharge_12m_amount: 0 }
                  : c
              )
            );
            onRecalculateTotalCost?.();
          }
        } else if (field === "hazardous") {
          if (value) {
            try {
              const ratesData = await fetchRatesService(clientId, pickup, dropoff);
              const amount = ratesData?.hazardous || 0;
              setContainersAndRef((prev) =>
                prev.map((c) =>
                  c.id === id ? { ...c, hazardous: true, hazardousAmount: Number(amount) } : c
                )
              );
              setTimeout(() => onRecalculateTotalCost?.(), 0);
            } catch {
              setContainersAndRef((prev) =>
                prev.map((c) => (c.id === id ? { ...c, hazardous: true, hazardousAmount: 0 } : c))
              );
            }
          } else {
            setContainersAndRef((prev) =>
              prev.map((c) =>
                c.id === id ? { ...c, hazardous: false, hazardousAmount: 0 } : c
              )
            );
            onRecalculateTotalCost?.();
          }
        } else if (field === "vgm") {
          if (value) {
            setContainersAndRef((prev) =>
              prev.map((c) => (c.id === id ? { ...c, vgm: true } : c))
            );
            fetchVgmForContainer(id);
          } else {
            setContainersAndRef((prev) =>
              prev.map((c) =>
                c.id === id ? { ...c, vgm: false, vgmAmount: 0 } : c
              )
            );
            onRecalculateTotalCost?.();
          }
        }
        setIsContainerDataModified(true);
        return;
      }

      // ── containerType (in-place 6m ↔ 12m ↔ Abnormal switch) ──
      // Delegates to the batch helper so single-row and multi-row (mass edit)
      // switches share one code path.
      if (field === "containerType") {
        changeContainersType([id], value);
        return;
      }

      // ── default field update ──
      setContainersAndRef((prev) =>
        prev.map((c) => (c.id === id ? { ...c, [field]: value } : c))
      );
      setIsContainerDataModified(true);
    },
    [
      isImport, shipmentTypeId, clientId, pickup, dropoff,
      clearContainerFieldError, setContainersAndRef,
      fetchSurchargeForContainer, fetchVgmForContainer,
      changeContainersType, onRecalculateTotalCost,
    ]
  );

  // ── validateContainerUniqueness ─────────────────────────────────────────────

  const validateContainerUniqueness = useCallback(() => {
    if (isAddOn) return true;
    const nums = containersRef.current
      .map((c) => c.containerNum)
      .filter((n) => n.trim() !== "");
    const unique = new Set(nums);
    return nums.length === unique.size;
  }, [isAddOn]);

  // ── Delete flow ─────────────────────────────────────────────────────────────

  const handleRequestDeleteContainer = useCallback(
    async (container) => {
      if (isReadOnly) return;
      try {
        let hasLegs = false;
        if (instructionId && container.containerNum) {
          const legsData = await checkContainerLegsExistService(instructionId, container.containerNum);
          hasLegs = Boolean(legsData?.hasLegs);
        }
        const message = hasLegs
          ? "This container currently has legs assigned. Deleting this container will also remove all associated assignments. Are you sure you want to continue?"
          : "Are you sure you want to delete this container?";
        setContainerToDelete(container);
        onRequestConfirmation?.(message);
      } catch (error) {
        console.error("[useContainerManagement] Error checking container legs:", error);
        onError?.("Failed to verify container assignments before delete. Please try again.");
      }
    },
    [isReadOnly, instructionId, onRequestConfirmation, onError]
  );

  const confirmDeleteContainer = useCallback(() => {
    if (!containerToDelete) return;
    setContainersAndRef((prev) => {
      const updated = prev.filter((c) => c.id !== containerToDelete.id);
      onUpdateFormCounts?.(deriveCounts(updated));
      return updated;
    });
    setIsContainerDataModified(true);
    setContainerToDelete(null);
  }, [containerToDelete, setContainersAndRef, onUpdateFormCounts]);

  const cancelDeleteContainer = useCallback(() => {
    setContainerToDelete(null);
  }, []);

  return {
    containers,
    setContainers: setContainersPublic,
    containersRef,
    adjustContainerCount,
    containerFieldErrors,
    setContainerFieldErrors,
    isContainerLoading,
    setIsContainerLoading,
    isContainerDataModified,
    setIsContainerDataModified,
    containerSuccessMessage,
    setContainerSuccessMessage,
    containerToDelete,
    initializeContainers,
    handleContainerChange,
    changeContainersType,
    validateContainerUniqueness,
    handleRequestDeleteContainer,
    confirmDeleteContainer,
    cancelDeleteContainer,
  };
}
