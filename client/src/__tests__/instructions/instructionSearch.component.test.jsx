/**
 * Component tests for the instruction search on the client overview page
 * (CompanyInstructionView) and the per-client instruction list (CompanyInstructions).
 *
 * All API calls are mocked; the search endpoint's responses are controlled per test.
 */

import React, { act } from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import CompanyInstructionView from "../../pages/instructions/lists/views/CompanyInstructionView";
import CompanyInstructions from "../../pages/instructions/lists/views/CompanyInstructions";

jest.mock("../../api", () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
}));

import api from "../../api";

const CLIENTS = [
  { m5clientkey: 7, companyname: "AFRICA GLOBAL LOGISTICS", representative: "A", email: "a@x", new_count: 0, in_progress_count: 1, completed_count: 0 },
  { m5clientkey: 9, companyname: "Carizo Trade", representative: "C", email: "c@x", new_count: 0, in_progress_count: 0, completed_count: 2 },
];

const result = (overrides) => ({
  m1key: 2383,
  client: 7,
  companyname: "AFRICA GLOBAL LOGISTICS",
  ksm_file_ref: "SEP 92",
  client_ref: "REF1",
  booking_ref: "BK1",
  status: "In Progress",
  matched_fields: ["KSM file ref"],
  matched_containers: null,
  ...overrides,
});

const delay = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));

// Renders the target route's received state so navigation can be asserted.
const StateProbe = ({ name }) => {
  const location = useLocation();
  return <div data-testid="probe">{`${name}:${JSON.stringify(location.state)}`}</div>;
};

const renderOverview = () =>
  render(
    <MemoryRouter initialEntries={["/CompanyInstructionView"]}>
      <Routes>
        <Route path="/CompanyInstructionView" element={<CompanyInstructionView />} />
        <Route path="/Viewcontrollerinstructions" element={<StateProbe name="instruction" />} />
        <Route path="/CompanyInstructions" element={<StateProbe name="clientList" />} />
      </Routes>
    </MemoryRouter>,
  );

const typeSearch = (value) =>
  fireEvent.change(screen.getByPlaceholderText(/Search by container/), { target: { value } });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("CompanyInstructionView search", () => {
  test("shows matching instructions instead of clients, and opens one directly", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("/search")) return Promise.resolve({ data: [result()] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");

    typeSearch("SEP 92");

    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    expect(screen.getByText("KSM file ref")).toBeInTheDocument();
    expect(screen.getByText(/1 matching instruction across 1 client/)).toBeInTheDocument();
    // The client table (and its unrelated clients) is replaced while searching
    expect(screen.queryByText("Carizo Trade")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Open"));
    const probe = await screen.findByTestId("probe");
    expect(probe.textContent).toContain("instruction:");
    expect(probe.textContent).toContain('"instructionId":2383');
    expect(probe.textContent).toContain('"clientId":7');
  });

  test("a slow response for a partial term does not overwrite the final term's results", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      const q = new URLSearchParams(url.split("?")[1]).get("q");
      if (q === "SEP") {
        // Broad term: many clients, and slow
        return delay(900, { data: [result(), result({ m1key: 2408, client: 9, companyname: "Carizo Trade", ksm_file_ref: "SEP 109" })] });
      }
      if (q === "SEP 92") return delay(10, { data: [result()] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");

    typeSearch("SEP");
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining("q=SEP")), { timeout: 1000 });
    typeSearch("SEP 92");

    expect(await screen.findByText("Instruction 2383", {}, { timeout: 1500 })).toBeInTheDocument();
    // Let the stale "SEP" response land
    await act(() => delay(1000));
    expect(screen.queryByText("Instruction 2408")).not.toBeInTheDocument();
    expect(screen.queryByText("Carizo Trade")).not.toBeInTheDocument();
  });

  test("searches by starting point and destination together, and shows the route", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("/search")) {
        return Promise.resolve({
          data: [result({ pickup: "Durban Port", dropoff: "City Deep", matched_fields: ["Starting point", "Destination"] })],
        });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");

    fireEvent.change(screen.getByLabelText("Starting point"), { target: { value: "Durban" } });
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "City Deep" } });

    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    expect(screen.getByText("Durban Port → City Deep")).toBeInTheDocument();
    expect(screen.getByText("Starting point, Destination")).toBeInTheDocument();
    // Debounced: one request carrying both route terms, no empty free-text term
    expect(api.get).toHaveBeenCalledWith("/api/instructions/search?from=Durban&to=City+Deep");
    expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining("q="));

    // Opening the client list carries the route search along
    fireEvent.click(screen.getByText("Client list"));
    const probe = await screen.findByTestId("probe");
    expect(probe.textContent).toContain('"instructionSearch":{"from":"Durban","to":"City Deep"}');
  });

  test("an instruction found through one of its assignment legs names the leg that matched", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("/search")) {
        return Promise.resolve({
          data: [
            result({
              pickup: "Empty Depot To PT Engeneering",
              dropoff: "Terminal",
              matched_fields: ["Destination", "Assignment leg"],
              matched_legs: "Yard To Terminal",
            }),
          ],
        });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");

    fireEvent.change(screen.getByLabelText("Starting point"), { target: { value: "Yard" } });
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "Terminal" } });

    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    // The instruction's own (rate) route is still shown, and the leg is named
    expect(screen.getByText("Empty Depot To PT Engeneering → Terminal")).toBeInTheDocument();
    expect(screen.getByText("Destination, Leg Yard To Terminal")).toBeInTheDocument();
  });

  test("From/To suggest known places as you type, and picking one runs the search", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("route-places")) {
        return Promise.resolve({
          data: {
            from: [
              { name: "Durban Port", count: 40 },
              { name: "Empty Depot to AGL Paisley", count: 12 },
            ],
            to: [{ name: "City Deep", count: 30 }],
          },
        });
      }
      if (url.includes("/search")) return Promise.resolve({ data: [result({ pickup: "Durban Port", dropoff: "City Deep" })] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");
    expect(api.get).toHaveBeenCalledWith("/api/instructions/route-places");

    const from = screen.getByLabelText("Starting point");
    fireEvent.focus(from);
    // Focusing an empty box lists every place, most used first
    expect(await screen.findByRole("option", { name: /Durban Port/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Empty Depot to AGL Paisley/ })).toBeInTheDocument();

    // Typing narrows it — ignoring case and spaces, like the search itself
    fireEvent.change(from, { target: { value: "durbanp" } });
    expect(screen.queryByRole("option", { name: /Empty Depot/ })).not.toBeInTheDocument();

    // Keyboard: ↓ then Enter picks the highlighted place
    fireEvent.keyDown(from, { key: "ArrowDown" });
    fireEvent.keyDown(from, { key: "Enter" });
    expect(from).toHaveValue("Durban Port");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    // Mouse pick on the destination
    const to = screen.getByLabelText("Destination");
    fireEvent.focus(to);
    fireEvent.mouseDown(await screen.findByRole("option", { name: /City Deep/ }));
    expect(to).toHaveValue("City Deep");

    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/api/instructions/search?from=Durban+Port&to=City+Deep");
  });

  test("text that matches no known place still searches, and says so", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("route-places")) return Promise.resolve({ data: { from: [{ name: "Durban Port", count: 1 }], to: [] } });
      if (url.includes("/search")) return Promise.resolve({ data: [] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");

    const from = screen.getByLabelText("Starting point");
    fireEvent.focus(from);
    fireEvent.change(from, { target: { value: "Nowhere" } });
    expect(await screen.findByText(/No starting point matches/)).toBeInTheDocument();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/api/instructions/search?from=Nowhere"));
  });

  test("a date range on its own searches instructions created between those days", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("/search")) {
        return Promise.resolve({ data: [result({ matched_fields: [], startingdate: "2026-10-14T00:00:00.000Z" })] });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");

    fireEvent.click(screen.getByRole("button", { name: /Created date range: any date/ }));
    fireEvent.change(screen.getByLabelText("Created from"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("Created to"), { target: { value: "2026-10-31" } });
    fireEvent.click(screen.getByText("Done"));

    expect(screen.getByText("1 Oct – 31 Oct 2026")).toBeInTheDocument();
    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/api/instructions/search?dateFrom=2026-10-01&dateTo=2026-10-31");
    expect(screen.getByText("14 Oct 2026")).toBeInTheDocument();
    expect(screen.getByText("Date range")).toBeInTheDocument();

    // The × on the field clears just the dates
    fireEvent.click(screen.getByRole("button", { name: "Clear date range" }));
    expect(await screen.findByText("Carizo Trade")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Created date range: any date/ })).toBeInTheDocument();
  });

  test("date presets combine with other filters", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("/search")) return Promise.resolve({ data: [result()] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    const iso = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const today = new Date();
    const weekAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);

    renderOverview();
    await screen.findByText("Carizo Trade");

    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "Terminal" } });
    fireEvent.click(screen.getByRole("button", { name: /Created date range/ }));
    fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));

    // Picking a preset closes the panel and applies straight away
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(
      `/api/instructions/search?to=Terminal&dateFrom=${iso(weekAgo)}&dateTo=${iso(today)}`,
    );

    // Reopening shows the preset as selected
    fireEvent.click(screen.getByRole("button", { name: /Created date range/ }));
    expect(screen.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
  });

  test("Clear empties every search box and brings the client table back", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("/search")) return Promise.resolve({ data: [result()] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");

    typeSearch("SEP");
    fireEvent.change(screen.getByLabelText("Starting point"), { target: { value: "Durban" } });
    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Clear all"));
    expect(await screen.findByText("Carizo Trade")).toBeInTheDocument();
    expect(screen.getByLabelText("Starting point")).toHaveValue("");
    expect(screen.getByPlaceholderText(/Search by container/)).toHaveValue("");
  });

  test("a failed search says so and can be retried, instead of showing every client", async () => {
    let fail = true;
    api.get.mockImplementation((url) => {
      if (url.includes("client-instruction-stats")) return Promise.resolve({ data: CLIENTS });
      if (url.includes("/search")) return fail ? Promise.reject(new Error("boom")) : Promise.resolve({ data: [result()] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    renderOverview();
    await screen.findByText("Carizo Trade");
    typeSearch("SEP 92");

    expect(await screen.findByText(/Search failed/)).toBeInTheDocument();
    expect(screen.queryByText("Carizo Trade")).not.toBeInTheDocument();

    fail = false;
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
  });
});

describe("CompanyInstructions search", () => {
  test("finds a match outside the selected month and status tab, and clearing restores the filters", async () => {
    const now = new Date();
    const lastYear = new Date(now.getFullYear() - 1, now.getMonth(), 15).toISOString();
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    api.get.mockImplementation((url) => {
      if (url === "/api/instructions/instructions") {
        return Promise.resolve({
          data: [
            { m1key: 2383, client: 7, status: "Completed", startingdate: lastYear, ksm_file_ref: "SEP 92" },
            { m1key: 2500, client: 7, status: "New", startingdate: thisMonth, ksm_file_ref: "OCT 1" },
          ],
        });
      }
      if (url.includes("/search")) return Promise.resolve({ data: [result({ status: "Completed" })] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    render(
      <MemoryRouter initialEntries={[{ pathname: "/CompanyInstructions", state: { clientId: 7, clientName: "AGL", activeFilter: "New" } }]}>
        <Routes>
          <Route path="/CompanyInstructions" element={<CompanyInstructions />} />
        </Routes>
      </MemoryRouter>,
    );

    // Default view: current month, "New" tab — the old completed instruction is hidden
    expect(await screen.findByText("Instruction 2500")).toBeInTheDocument();
    expect(screen.queryByText("Instruction 2383")).not.toBeInTheDocument();

    typeSearch("SEP92");
    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    expect(screen.queryByText("Instruction 2500")).not.toBeInTheDocument();
    expect(screen.getByText(/1 match across all/)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(expect.stringMatching(/search\?q=SEP92&clientId=7/));

    fireEvent.click(screen.getByText("Clear search"));
    expect(await screen.findByText("Instruction 2500")).toBeInTheDocument();
    expect(screen.queryByText("Instruction 2383")).not.toBeInTheDocument();
  });

  test("a route search arriving from the overview is applied to the client's list", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/api/instructions/instructions") {
        return Promise.resolve({
          data: [
            { m1key: 2383, client: 7, status: "New", startingdate: new Date().toISOString(), ksm_file_ref: "SEP 92" },
            { m1key: 2500, client: 7, status: "New", startingdate: new Date().toISOString(), ksm_file_ref: "OCT 1" },
          ],
        });
      }
      if (url.includes("/search")) return Promise.resolve({ data: [result()] });
      return Promise.reject(new Error(`unexpected ${url}`));
    });

    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/CompanyInstructions", state: { clientId: 7, clientName: "AGL", instructionSearch: { to: "City Deep" } } }]}
      >
        <Routes>
          <Route path="/CompanyInstructions" element={<CompanyInstructions />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Instruction 2383")).toBeInTheDocument();
    expect(screen.queryByText("Instruction 2500")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Destination")).toHaveValue("City Deep");
    expect(api.get).toHaveBeenCalledWith("/api/instructions/search?to=City+Deep&clientId=7");
    // Place suggestions are limited to this client's instructions
    expect(api.get).toHaveBeenCalledWith("/api/instructions/route-places?clientId=7");
  });
});
