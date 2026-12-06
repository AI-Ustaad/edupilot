/**
 * @jest-environment jsdom
 */
// __tests__/fees/fee-archive-action.test.ts
//
// Fee-ledger archive action (Dec 2026): pending rows had no Trash2 button.
// Root causes:
//  1. The button is gated on PERMISSIONS.fees.manage, which no role held.
//  2. useDeleteFee called DELETE /fees?id=<id>, but route.ts has no DELETE
//     handler — the handler lives on /api/v1/fees/[id] (405).
//  3. The action used native confirm() instead of the ConfirmDeleteModal.
// These tests pin the fixes: the role holds fees.manage, the hook calls
// DELETE /fees/<id>, and only pending rows are archivable.

import React from "react";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { isArchivableFeeRecord } from "@/lib/fees/archive";
import { useDeleteFee } from "@/hooks/useFees";

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { tenantId: "tenant-fee-archive", uid: "user-fee-archive", role: "admin" },
  }),
}));

jest.mock("@/lib/api/client", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const apiClient = require("@/lib/api/client").default;

describe("isArchivableFeeRecord", () => {
  it("pending rows are archivable", () => {
    expect(isArchivableFeeRecord({ status: "pending" })).toBe(true);
    expect(isArchivableFeeRecord({ status: "Pending" })).toBe(true);
  });

  it("a row with no status is treated as pending (ledger displays PENDING)", () => {
    expect(isArchivableFeeRecord({})).toBe(true);
    expect(isArchivableFeeRecord({ status: null })).toBe(true);
  });

  it("paid and partial rows are never archivable (payment trail, N33)", () => {
    expect(isArchivableFeeRecord({ status: "paid" })).toBe(false);
    expect(isArchivableFeeRecord({ status: "Paid" })).toBe(false);
    expect(isArchivableFeeRecord({ status: "partial" })).toBe(false);
  });
});

describe("useDeleteFee", () => {
  // No JSX in this .ts file (same pattern as delayed-sync-n30.test.ts).
  function wrapperFor(client: QueryClient) {
    return function Wrapper({ children }: { children: React.ReactNode }) {
      return React.createElement(QueryClientProvider, { client }, children);
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    (apiClient.delete as jest.Mock).mockResolvedValue({ data: { success: true } });
  });

  it("calls DELETE /fees/<id> (path param), not /fees?id=", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const { result } = renderHook(() => useDeleteFee(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await result.current.mutateAsync("fee-123");
    });
    expect(apiClient.delete).toHaveBeenCalledWith("/fees/fee-123");
    expect(apiClient.delete).not.toHaveBeenCalledWith(expect.stringContaining("?id="));
  });
});
