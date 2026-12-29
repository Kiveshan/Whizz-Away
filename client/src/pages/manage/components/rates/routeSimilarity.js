// Helpers for catching misspelled routes before they create a duplicate. Used by
// the driver-rate and client-rate forms, scored against routes already loaded in
// the browser. Keep the normalize rule identical to the server's normalizeName
// (driverRatesModel.js) so suggestions stay consistent with its de-dup rule.

// Collapse internal whitespace, trim, lowercase. "Cape  Town " -> "cape town".
export const normalize = (s) => (s || "").trim().replace(/\s+/g, " ").toLowerCase()

// Number of single-letter edits between two words. Two swapped neighbouring
// letters ("cpae" / "cape") count as one edit, since that is one typing slip.
export const editDistance = (a, b) => {
  a = a || ""
  b = b || ""
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) d[0][j] = j

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(
        d[i - 1][j] + 1, // deletion
        d[i][j - 1] + 1, // insertion
        d[i - 1][j - 1] + cost, // substitution
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1) // swapped letters
      }
    }
  }
  return d[a.length][b.length]
}

// How many edits still count as a typo, judged on the shorter word. Short words
// are mostly codes (TCY, PMB) and numbers identify a place (Depot 1 / Depot 2),
// so those must match exactly.
const allowedEdits = (a, b) => {
  if (/\d/.test(a) || /\d/.test(b)) return 0
  const length = Math.min(a.length, b.length)
  if (length <= 3) return 0
  return length <= 7 ? 1 : 2
}

// Total edits between two normalized place names, or null when any word differs
// by more than a typo. Comparing word by word matters: in "Terminal To TCY To
// Empty Depot" vs "Terminal To SACD To Empty Depot" the shared words would
// otherwise hide the one word that makes them different places.
const typoDistance = (a, b) => {
  if (a === b) return 0
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) return 1 // "capetown" / "cape town"

  const wordsA = a.split(" ")
  const wordsB = b.split(" ")
  if (wordsA.length !== wordsB.length) return null

  let total = 0
  for (let i = 0; i < wordsA.length; i++) {
    if (wordsA[i] === wordsB[i]) continue
    const edits = editDistance(wordsA[i], wordsB[i])
    if (edits > allowedEdits(wordsA[i], wordsB[i])) return null
    total += edits
  }
  return total
}

// Find the existing route most likely to be what the user meant to type. Returns
// the matching entry of routeOptions itself, or null when none looks like a typo.
// An exact normalized match also returns null: the forms report that separately
// as a hard "already exists" warning.
export const findClosestRoute = (startingpoint, destination, routeOptions, fields = {}) => {
  const { start = "startingpoint", end = "destination" } = fields
  const typedStart = normalize(startingpoint)
  const typedEnd = normalize(destination)
  if (!typedStart || !typedEnd || !Array.isArray(routeOptions)) return null

  let best = null
  let bestDistance = Infinity

  for (const opt of routeOptions) {
    const optStart = normalize(opt?.[start])
    const optEnd = normalize(opt?.[end])
    if (!optStart || !optEnd) continue
    if (optStart === typedStart && optEnd === typedEnd) return null

    const startDistance = typoDistance(typedStart, optStart)
    if (startDistance === null) continue
    const endDistance = typoDistance(typedEnd, optEnd)
    if (endDistance === null) continue

    if (startDistance + endDistance < bestDistance) {
      bestDistance = startDistance + endDistance
      best = opt
    }
  }

  return best
}
