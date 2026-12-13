/**
 * @jest-environment jsdom
 *
 * N38 follow-up — Departments page must render the SAME list Config counts.
 *
 * Regression (live 3 Dec 2026): Config showed Departments: 1 but the
 * Departments page showed "No department data available" (0). The page
 * rendered from useStaffAnalytics() (GET /staff/analytics) with NO loading
 * state and NO error UI, so any query failure — e.g. the 15 s axios timeout
 * on a cold serverless start, never retried because refetchOnMount is
 * false — rendered exactly as the empty state.
 *
 * The page now fetches the staff directory (the endpoint that demonstrably
 * works live) and counts departments client-side with the shared
 * countStaffByDepartment helper (unassigned staff -> "General"), the same
 * rule Config's count uses. Loading and error states are distinct from the
 * empty state, with Retry.
 *
 * Written with React.createElement (no JSX) because jest testMatch only
 * picks up *.test.ts / *.spec.ts files.
 */
import * as React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

jest.mock("@/context/AuthContext", () => ({
  __esModule: true,
  useAuth: () => ({
    user: {
      uid: "test-admin",
      email: "sindhu.sgd143@gmail.com",
      role: "admin",
      tenantId: "test-tenant",
    },
    loading: false,
    refreshUser: jest.fn(async () => null),
    setUser: jest.fn(),
  }),
  AuthProvider: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

jest.mock("@/lib/api/client", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
    put: jest.fn(),
  },
}));

import apiClient from "@/lib/api/client";
import { ToastProvider } from "@/components/ToastProvider";
import StaffDepartmentsPage from "@/app/(protected)/staff/departments/page";

const mockedGet = apiClient.get as unknown as jest.Mock;

// Live audit fixture (3 Dec 2026): all 10 staff have no department
// assignment, so the shared rule resolves every one to "General".
const ALL_UNASSIGNED = [
  { id: "STF-001", name: "Ghzandar Ali" },
  { id: "STF-003", name: "Fahad Siddiqui" },
  { id: "STF-004", name: "Hamza Nawaz" },
  { id: "STF-005", name: "Hassan Hussain" },
  { id: "STF-006", name: "Hamza Khan" },
  { id: "STF-007", name: "Bilal Sheikh" },
  { id: "STF-008", name: "Ali Ansari" },
  { id: "STF-009", name: "Usman Haider" },
  { id: "STF-010", name: "Iqra Qureshi" },
  { id: "TEST-P29", name: "Test — Phone Norm 29 Nov" },
];

const SPLIT = [
  { id: "STF-001", name: "Ghzandar Ali", department: "Mathematics" },
  { id: "STF-003", name: "Fahad Siddiqui", department: "Mathematics" },
  ...ALL_UNASSIGNED.slice(2),
];

function directoryEnvelope(staff: any[]) {
  return {
    data: {
      success: true,
      message: "Staff directory fetched",
      data: { data: staff, total: staff.length, page: 1, totalPages: 1 },
      meta: { page: 1, limit: 1000, total: staff.length, totalPages: 1 },
      traceId: "test-trace",
      timestamp: "2026-12-03T00:00:00.000Z",
    },
    status: 200,
    headers: {},
    config: {},
  };
}

function analyticsEnvelope(byDepartment: Record<string, number>) {
  return {
    data: {
      success: true,
      message: "Staff analytics fetched",
      data: { byDepartment, total: 10 },
      traceId: "test-trace",
      timestamp: "2026-12-03T00:00:00.000Z",
    },
    status: 200,
    headers: {},
    config: {},
  };
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(
        ToastProvider,
        null,
        React.createElement(StaffDepartmentsPage, null)
      )
    )
  );
}

describe("N38 follow-up — Departments page renders the staff-directory counts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("renders General: 10 from the staff directory and never calls /staff/analytics", async () => {
    mockedGet.mockImplementation((url: string) => {
      if (url.startsWith("/staff?")) return Promise.resolve(directoryEnvelope(ALL_UNASSIGNED));
      if (url === "/staff/analytics") return Promise.resolve(analyticsEnvelope({}));
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
    renderPage();

    await screen.findByText("General");
    expect(screen.getByText("10 staff members")).toBeInTheDocument();
    expect(screen.queryByText("No department data available")).not.toBeInTheDocument();
    expect(
      mockedGet.mock.calls.some(([url]: [string]) => url === "/staff/analytics")
    ).toBe(false);
  });

  test("counts assigned departments with the shared rule (Mathematics 2, General 8)", async () => {
    mockedGet.mockImplementation((url: string) => {
      if (url.startsWith("/staff?")) return Promise.resolve(directoryEnvelope(SPLIT));
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
    renderPage();

    await screen.findByText("Mathematics");
    expect(screen.getByText("2 staff members")).toBeInTheDocument();
    expect(screen.getByText("General")).toBeInTheDocument();
    expect(screen.getByText("8 staff members")).toBeInTheDocument();
  });

  test("shows a loading spinner (not the empty message) while the directory loads", () => {
    mockedGet.mockImplementation(() => new Promise(() => {}));
    renderPage();

    expect(document.querySelector(".animate-spin")).not.toBeNull();
    expect(screen.queryByText("No department data available")).not.toBeInTheDocument();
  });

  test("shows an error with Retry (not the empty message) when the directory fails, and Retry refetches", async () => {
    mockedGet.mockRejectedValue(new Error("Network Error"));
    renderPage();

    await screen.findByText("Failed to load departments.");
    expect(screen.queryByText("No department data available")).not.toBeInTheDocument();
    const retry = screen.getByText("Retry");
    expect(retry).toBeInTheDocument();

    fireEvent.click(retry);
    await waitFor(() => expect(mockedGet).toHaveBeenCalledTimes(3)); // + /departments list fetch
  });
});
