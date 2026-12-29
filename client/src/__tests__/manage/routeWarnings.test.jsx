import { act, render, screen, fireEvent, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import ClientRatesForm from "../../pages/manage/components/clientRates/ClientRatesForm.jsx"
import DriverRateForm from "../../pages/manage/components/rates/DriverRateForm.jsx"
import DriverRatePeriodsForm from "../../pages/manage/components/rates/DriverRatePeriodsForm.jsx"
import api from "../../api.js"
import Swal from "sweetalert2"

jest.mock("../../api.js", () => ({ __esModule: true, default: { get: jest.fn() } }))

jest.mock("sweetalert2", () => ({ __esModule: true, default: { fire: jest.fn() } }))

const answer = (isConfirmed) => Swal.fire.mockResolvedValue({ isConfirmed })
beforeEach(() => Swal.fire.mockReset())

const SACD = "Terminal To SACD To Empty Depot"

describe("ClientRatesForm similar route warning", () => {
  const saved = (id, starting_point) => ({
    client_rate_id: id,
    starting_point,
    destination: "Empty Depot",
    "6m_rate": 100,
  })

  const setup = (rates) => {
    window.HTMLElement.prototype.scrollIntoView = jest.fn()
    const onSave = jest.fn().mockResolvedValue(true)
    render(<ClientRatesForm clientData={{ rates }} loading={false} onSave={onSave} onCancel={() => {}} />)
    return onSave
  }

  const addRoute = (start) => {
    fireEvent.click(screen.getByText("+ Add"))
    const last = (els) => els[els.length - 1]
    fireEvent.change(last(screen.getAllByPlaceholderText("e.g., Johannesburg")), { target: { value: start } })
    fireEvent.change(last(screen.getAllByPlaceholderText("e.g., Cape Town")), { target: { value: "Empty Depot" } })
    // First "0.00" field of each card is its 6m rate; there are 7 per card.
    const amounts = screen.getAllByPlaceholderText("0.00")
    fireEvent.change(amounts[amounts.length - 7], { target: { value: "200" } })
  }

  it("saves a similar route only after the user confirms it is different", async () => {
    const onSave = setup([saved(1, SACD)])
    addRoute("Termnal To SACD To Empty Depot")
    expect(screen.getByText("Similar route exists:")).toBeInTheDocument()
    answer(true)
    fireEvent.click(screen.getByText("Save"))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const { html, focusCancel } = Swal.fire.mock.calls[0][0]
    expect(html.textContent).toContain("Termnal To SACD To Empty Depot → Empty Depot")
    expect(html.textContent).toContain(`${SACD} → Empty Depot`)
    expect(focusCancel).toBe(true)
  })

  it("does not save a similar route when the user goes back", async () => {
    const onSave = setup([saved(1, SACD)])
    addRoute("Termnal To SACD To Empty Depot")
    answer(false)
    await act(async () => {
      fireEvent.click(screen.getByText("Save"))
    })
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()
  })

  it("saves a clearly different route without asking", async () => {
    const onSave = setup([saved(1, SACD)])
    addRoute("Terminal To TCY To Empty Depot")
    fireEvent.click(screen.getByText("Save"))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(Swal.fire).not.toHaveBeenCalled()
  })

  it("blocks saving an exact duplicate, ignoring spacing and capitals", () => {
    const onSave = setup([saved(1, SACD)])
    addRoute("  terminal to  SACD to empty depot ")
    expect(screen.getByText(/Can't save/)).toBeInTheDocument()
    expect(screen.getByText("Save")).toBeDisabled()
    fireEvent.submit(document.querySelector("form"))
    expect(onSave).not.toHaveBeenCalled()
  })

  it("does not warn when the place code differs", () => {
    setup([saved(1, SACD)])
    addRoute("Terminal To TCY To Empty Depot")
    expect(screen.queryByText("Similar route exists:")).not.toBeInTheDocument()
  })

  it("flags saved routes only once they are renamed", () => {
    setup([saved(1, SACD), saved(2, "Termnal To SACD To Empty Depot")])
    expect(screen.queryByText("Similar route exists:")).not.toBeInTheDocument()
    fireEvent.change(screen.getAllByPlaceholderText("e.g., Johannesburg")[1], {
      target: { value: "Termial To SACD To Empty Depot" },
    })
    expect(screen.getAllByText("Similar route exists:")).toHaveLength(1)
  })
})

describe("DriverRateForm similar route warning", () => {
  const setup = async (startingpoint) => {
    const onSave = jest.fn().mockResolvedValue(true)
    api.get.mockResolvedValue({ data: [{ startingpoint: SACD, destination: "Empty Depot" }] })
    render(
      <DriverRateForm
        driverRate={{ startingpoint, destination: "Empty Depot", effective_from: "2026-01-01" }}
        loading={false}
        onSave={onSave}
        onCancel={() => {}}
        onChange={() => {}}
      />,
    )
    // Let the route list load, so "no suggestion" can't pass just by being early.
    await act(async () => {})
    expect(api.get).toHaveBeenCalledWith("/api/driver-rates/route-options")
    return onSave
  }

  it("suggests the existing route for a typo and leaves Save enabled", async () => {
    await setup("Termnal To SACD To Empty Depot")
    expect(screen.getByText("Use this route")).toBeInTheDocument()
    expect(screen.getByText("Save")).toBeEnabled()
  })

  it.each([
    ["Termnal To SACD To Empty Depot", true, 1, 1],
    ["Termnal To SACD To Empty Depot", false, 1, 0],
    ["Terminal To TCY To Empty Depot", false, 0, 1],
  ])("saving %s with confirm=%s asks %i time(s) and saves %i time(s)", async (route, confirm, asked, savedTimes) => {
    const onSave = await setup(route)
    answer(confirm)
    await act(async () => {
      fireEvent.click(screen.getByText("Save"))
    })
    expect(Swal.fire).toHaveBeenCalledTimes(asked)
    expect(onSave).toHaveBeenCalledTimes(savedTimes)
  })

  it("blocks saving a route that already exists", async () => {
    await setup("terminal to  SACD to empty depot")
    expect(screen.getByText("Can't save:")).toBeInTheDocument()
    expect(screen.getByText("Save")).toBeDisabled()
  })

  it("closes the suggestion list when tabbing away", async () => {
    await setup(SACD)
    const input = document.querySelector(".route-autocomplete input")
    fireEvent.focus(input)
    expect(screen.getByRole("listbox")).toBeInTheDocument()
    fireEvent.keyDown(input, { key: "Tab" })
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument()
  })

  it("does not suggest SACD when TCY was typed", async () => {
    await setup("Terminal To TCY To Empty Depot")
    expect(screen.queryByText("Use this route")).not.toBeInTheDocument()
  })
})

describe("DriverRatePeriodsForm rename checks", () => {
  const YARD = "Yard To Empty Depot"

  const setup = async (original, renamed) => {
    const onSave = jest.fn().mockResolvedValue(true)
    api.get.mockResolvedValue({
      data: [SACD, YARD, original].map((startingpoint) => ({ startingpoint, destination: "Empty Depot" })),
    })
    render(
      <DriverRatePeriodsForm
        route={{ startingpoint: original, destination: "Empty Depot" }}
        periods={[{ m5ratekey: 1, effective_from: "2026-01-01", driver_six_meter_rate: 100 }]}
        loading={false}
        onSave={onSave}
        onCancel={() => {}}
        onAddPeriod={() => {}}
        onRemovePeriod={() => {}}
        onChangePeriod={() => {}}
      />,
    )
    await act(async () => {})
    if (renamed) fireEvent.change(screen.getByLabelText("Starting point"), { target: { value: renamed } })
    return onSave
  }

  const clickSave = () =>
    act(async () => {
      fireEvent.click(screen.getAllByText("Save All")[0])
    })

  it("blocks renaming onto an existing route", async () => {
    await setup(YARD, "terminal to  SACD to empty depot")
    expect(screen.getByText("Can't save:")).toBeInTheDocument()
    screen.getAllByText("Save All").forEach((button) => expect(button).toBeDisabled())
  })

  it("asks before renaming to a likely misspelling, and stops on Go back", async () => {
    await setup(YARD, "Termnal To SACD To Empty Depot")
    expect(screen.getByText("Similar route exists:")).toBeInTheDocument()
    answer(false)
    await clickSave()
    expect(Swal.fire).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("Confirm Save")).not.toBeInTheDocument()
  })

  it("continues to the normal save step once confirmed", async () => {
    const onSave = await setup(YARD, "Termnal To SACD To Empty Depot")
    answer(true)
    await clickSave()
    await act(async () => {
      fireEvent.click(screen.getByText("Confirm & Save"))
    })
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it("does not warn when correcting the route's own spelling", async () => {
    await setup("Warehose To Yard", "Warehouse To Yard")
    expect(screen.queryByText("Similar route exists:")).not.toBeInTheDocument()
    await clickSave()
    expect(Swal.fire).not.toHaveBeenCalled()
    expect(screen.getByText("Confirm Save")).toBeInTheDocument()
  })

  it("does not warn about an already saved misspelling when only rates are edited", async () => {
    await setup("Termnal To SACD To Empty Depot")
    expect(screen.queryByText("Similar route exists:")).not.toBeInTheDocument()
    await clickSave()
    expect(Swal.fire).not.toHaveBeenCalled()
  })
})
