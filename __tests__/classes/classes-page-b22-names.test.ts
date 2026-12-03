/**
 * @jest-environment jsdom
 *
 * B22 follow-up (N36) — Classes page: a section whose stored incharge name
 * is lowercase ("ghzandar Ali") must DISPLAY title-cased ("Ghzandar Ali")
 * even when no staffList member matches it (e.g. the teacher is no longer
 * on the roster), so the page falls back to the stored section value.
 *
 * The fixture mirrors the live leak: the sections API returns the stored
 * lowercase incharge (planted by earlier reconciles from raw staff docs),
 * while the staff API returns the normalised directory (B22 #49). The
 * section's classTeacherId points at a staff record that is NOT in the
 * directory, so the page's staffList join cannot mask the stored value.
 *
 * Written with React.createElement (no JSX) because jest testMatch only
 * picks up *.test.ts / *.spec.ts files.
 */
import * as React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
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
import ClassesManagementPage from "@/app/(protected)/classes/page";

const mockedGet = apiClient.get as unknown as jest.Mock;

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
        React.createElement(ClassesManagementPage, null)
      )
    )
  );
}

describe("B22 follow-up (N36) — Classes page displays normalised teacher names", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGet.mockImplementation((url: string) => {
      if (url === "/classes") {
        return Promise.resolve([
          {
            id: "sec-1a",
            classGrade: "Class 1",
            sectionName: "A",
            section: "A",
            incharge: "ghzandar Ali",
            classTeacherName: "ghzandar Ali",
            classTeacherId: "stf_99",
            studentCount: 14,
            capacity: 30,
          },
          {
            id: "sec-1b",
            classGrade: "Class 1",
            sectionName: "B",
            section: "B",
            incharge: "hamza Nawaz",
            classTeacherName: "hamza Nawaz",
            classTeacherId: "stf_98",
            studentCount: 15,
            capacity: 30,
          },
        ]);
      }
      if (url === "/staff") {
        // Normalised directory (B22 #49) — but neither section teacher is
        // on it, so the page must fall back to the stored section value.
        return Promise.resolve([
          {
            id: "stf_03",
            fullName: "Iqra Qureshi",
            name: "Iqra Qureshi",
            classesAssigned: [],
            academic: { classesAssigned: [], sectionAssignment: "" },
          },
        ]);
      }
      if (url.startsWith("/students")) return Promise.resolve([]);
      if (url === "/academic-year") return Promise.resolve([]);
      return Promise.resolve(null);
    });
  });

  it("shows 'Ghzandar Ali' / 'Hamza Nawaz', never the stored lowercase", async () => {
    renderPage();

    expect(await screen.findByText("Ghzandar Ali")).toBeInTheDocument();
    expect(await screen.findByText("Hamza Nawaz")).toBeInTheDocument();
    expect(screen.queryByText("ghzandar Ali")).not.toBeInTheDocument();
    expect(screen.queryByText("hamza Nawaz")).not.toBeInTheDocument();
  });
});
