import {
  normalize,
  editDistance,
  findClosestRoute,
} from "../../pages/manage/components/rates/routeSimilarity.js"

describe("normalize", () => {
  it("trims, collapses whitespace, and lowercases", () => {
    expect(normalize("  Cape   Town ")).toBe("cape town")
    expect(normalize("")).toBe("")
    expect(normalize(null)).toBe("")
  })
})

describe("editDistance", () => {
  it("returns 0 for identical strings", () => {
    expect(editDistance("durban", "durban")).toBe(0)
  })
  it("counts single-character edits", () => {
    expect(editDistance("durban", "durbn")).toBe(1) // deletion
    expect(editDistance("tcy", "sacd")).toBe(3)
  })
  it("counts swapped neighbouring letters as one edit", () => {
    expect(editDistance("cape", "cpae")).toBe(1)
  })
  it("handles empty strings", () => {
    expect(editDistance("", "abc")).toBe(3)
    expect(editDistance("abc", "")).toBe(3)
  })
})

describe("findClosestRoute", () => {
  const routes = [
    { startingpoint: "Cape Town", destination: "Durban" },
    { startingpoint: "Bloemfontein", destination: "Kimberley" },
  ]

  it("returns null on an exact (normalized) match", () => {
    expect(findClosestRoute("cape town", " Durban ", routes)).toBeNull()
  })

  it("suggests the closest route for a misspelling", () => {
    const match = findClosestRoute("Cpae Town", "Durban", routes)
    expect(match).toEqual({ startingpoint: "Cape Town", destination: "Durban" })
  })

  it("returns null for a genuinely new route", () => {
    expect(findClosestRoute("Polokwane", "Nelspruit", routes)).toBeNull()
  })

  it("returns null when either field is empty", () => {
    expect(findClosestRoute("Cape Town", "", routes)).toBeNull()
    expect(findClosestRoute("", "Durban", routes)).toBeNull()
  })

  const suggest = (typed, existing) =>
    findClosestRoute(typed, "Empty Depot", [{ startingpoint: existing, destination: "Empty Depot" }])

  it("does not suggest a route whose place code differs", () => {
    expect(suggest("Terminal To TCY To Empty Depot", "Terminal To SACD To Empty Depot")).toBeNull()
    expect(suggest("Terminal To PMB", "Terminal To PMA")).toBeNull()
  })

  it("does not suggest a route whose number differs", () => {
    expect(suggest("Depot 1", "Depot 2")).toBeNull()
    expect(suggest("Warehouse12", "Warehouse13")).toBeNull()
  })

  it("does not suggest a route with an extra stop", () => {
    expect(suggest("Terminal To Yard", "Terminal")).toBeNull()
  })

  it("suggests a route for a typo in one word of a long name", () => {
    expect(suggest("Termnal To SACD To Empty Depot", "Terminal To SACD To Empty Depot")).not.toBeNull()
  })

  it("suggests a route when only a space is missing", () => {
    expect(suggest("CapeTown", "Cape Town")).not.toBeNull()
  })

  it("catches a typo in the destination", () => {
    expect(findClosestRoute("Cape Town", "Durbn", routes)).toBe(routes[0])
  })

  it("picks the closest of several candidates", () => {
    const options = [
      { startingpoint: "Bloemfontien", destination: "Kimberly" },
      { startingpoint: "Bloemfontein", destination: "Kimberley" },
    ]
    expect(findClosestRoute("Bloemfontein", "Kimberly", options)).toBe(options[0])
    expect(findClosestRoute("Bloemfontein", "Kimberlley", options)).toBe(options[1])
  })

  it("reads client-rate field names", () => {
    const options = [{ starting_point: "Cape Town", destination: "Durban" }]
    expect(findClosestRoute("Cpae Town", "Durban", options, { start: "starting_point" })).toBe(options[0])
  })
})
