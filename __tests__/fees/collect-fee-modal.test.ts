/**
 * @jest-environment jsdom
 */
// __tests__/fees/collect-fee-modal.test.ts
//
// Row 13 — Collect Fee (Dec 2026): the ledger and Student 360 had no
// Collect action at all. These tests pin the new shared modal:
//  1. The form renders with the student, month and amount due.
//  2. Confirm POSTs to /fees with status "paid" and the full amount
//     (existing POST path — createFee mints the receipt; the PUT path
//     does not, so it must not be used here).
//  3. A partial row collects its remaining due: amountPaid = prior paid
//     + remaining due.
//  4. On success the modal shows the receipt with the receipt number
//     returned by the server.
//
// No JSX in this .ts file (repo convention — testMatch is *.test.ts only),
// so the provider wrapper is built with React.createElement, same as
// fee-archive-action.test.ts.

import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CollectFeeModal, { type CollectFeeTarget } from "@/components/fees/CollectFeeModal";

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { tenantId: "tenant-collect", uid: "user-collect", role: "admin" },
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

jest.mock("@/components/ToastProvider", () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const apiClient = require("@/lib/api/client").default;

function renderModal(target: CollectFeeTarget | null, isOpen = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(CollectFeeModal, { target, isOpen, onClose: () => {} })
    )
  );
}

const pendingTarget: CollectFeeTarget = {
  fee: {
    id: "fee_s1_202611",
    studentId: "s1",
    feeMonth: "November 2026",
    amount: 5000,
    amountDue: 5000,
    amountPaid: 0,
    status: "pending",
  },
  studentName: "Ahmed Shah",
  studentClass: "1",
  studentSection: "A",
  rollNumber: 1,
};

const partialTarget: CollectFeeTarget = {
  fee: {
    id: "fee_s2_202611",
    studentId: "s2",
    feeMonth: "November 2026",
    amount: 5000,
    amountDue: 3000,
    amountPaid: 2000,
    status: "partial",
  },
  studentName: "Bilal Ahmed",
  studentClass: "2",
  studentSection: "B",
  rollNumber: 4,
};

function mockCollectSuccess(receiptNumber = "RCP-202612-ABC123") {
  apiClient.post.mockResolvedValue({
    data: {
      success: true,
      data: {
        receiptNumber,
        paidAt: "2026-12-06T12:00:00.000Z",
        status: "paid",
      },
    },
  });
}

describe("CollectFeeModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders nothing when closed", () => {
    const { container } = renderModal(pendingTarget, false);
    expect(container.textContent).not.toContain("Collect Fee");
  });

  it("renders the form with student, month and amount due", () => {
    renderModal(pendingTarget);
    expect(screen.getByText("Collect Fee")).toBeInTheDocument();
    expect(screen.getByText("Ahmed Shah")).toBeInTheDocument();
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    expect(screen.getByText("Rs. 5,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collect Rs\. 5,000/ })).toBeEnabled();
  });

  it("posts a full collection with status paid and shows the receipt", async () => {
    mockCollectSuccess();
    renderModal(pendingTarget);

    fireEvent.click(screen.getByRole("button", { name: /Collect Rs\. 5,000/ }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        "/fees",
        expect.objectContaining({
          studentId: "s1",
          feeMonth: "November 2026",
          amount: 5000,
          amountPaid: 5000,
          status: "paid",
          paymentMethod: "Cash",
        })
      );
    });
    const payload = apiClient.post.mock.calls[0][1];
    expect(typeof payload.paidAt).toBe("string");
    expect(payload.paidAt).toContain("T");

    await waitFor(() => {
      expect(screen.getByText("Fee Collected")).toBeInTheDocument();
      expect(screen.getByText("RCP-202612-ABC123")).toBeInTheDocument();
      expect(screen.getByText("PAID IN FULL")).toBeInTheDocument();
    });
  });

  it("a partial row collects its remaining due (prior paid + due)", async () => {
    mockCollectSuccess("RCP-202612-DEF456");
    renderModal(partialTarget);

    expect(screen.getByText("Rs. 2,000")).toBeInTheDocument(); // Already Paid
    fireEvent.click(screen.getByRole("button", { name: /Collect Rs\. 3,000/ }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        "/fees",
        expect.objectContaining({
          studentId: "s2",
          amountPaid: 5000,
          status: "paid",
        })
      );
    });
    await waitFor(() => {
      expect(screen.getByText("RCP-202612-DEF456")).toBeInTheDocument();
    });
  });
});
