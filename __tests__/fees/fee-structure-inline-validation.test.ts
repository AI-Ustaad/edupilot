/**
 * @jest-environment jsdom
 */
// __tests__/fees/fee-structure-inline-validation.test.ts
//
// #56 follow-up (live-verified 6 Dec 2026): entering -100 in the Class 1
// fee field showed NO inline error, no warning, no red border, and
// "Save Fee Structure" stayed enabled. (Save-time validation already
// worked — the -100 was never persisted — so the gap is inline only.)
// These tests pin the fix: the error appears on the keystroke that makes
// the field invalid, Save disables while any field is invalid, and both
// clear the moment the field is valid again. No JSX in this .ts file.

import "@testing-library/jest-dom";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { tenantId: "tenant-56", uid: "user-56", role: "admin" },
    loading: false,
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
// eslint-disable-next-line @typescript-eslint/no-var-requires
const FeeStructurePage = require("@/app/(protected)/fees/structure/page").default;

const STRUCTURE = {
  classFees: [
    { classGrade: "Class 1", amount: 5000 },
    { classGrade: "Class 2", amount: 5000 },
  ],
  categories: [
    { name: "Monthly Tuition Fee", feeType: "Tuition", amount: 5000, frequency: "Monthly" },
  ],
  discounts: [{ name: "Sibling Discount", percentage: 20, type: "percentage" }],
};

function saveButton(): HTMLElement {
  return screen.getByRole("button", { name: /Save Fee Structure/i });
}

describe("Fee Structure page — inline validation (#56)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    apiClient.get.mockResolvedValue({ data: { success: true, data: STRUCTURE } });
    apiClient.post.mockResolvedValue({ data: {} });
  });

  test("typing -100 into Class 1 shows the inline error and disables Save", async () => {
    render(React.createElement(FeeStructurePage));
    await waitFor(() => expect(screen.getAllByDisplayValue("5000").length).toBeGreaterThan(0));
    expect(saveButton()).toBeEnabled();

    // Class 1 is the first class-fee input in DOM order.
    const class1Input = screen.getAllByDisplayValue("5000")[0];
    fireEvent.change(class1Input, { target: { value: "-100" } });

    await waitFor(() =>
      expect(screen.getByText("Class 1 fee must be greater than Rs 0.")).toBeInTheDocument()
    );
    expect(class1Input).toHaveAttribute("aria-invalid", "true");
    expect(saveButton()).toBeDisabled();

    // A disabled Save cannot post: clicking it posts nothing.
    fireEvent.click(saveButton());
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  test("correcting the field back to 5000 clears the error and re-enables Save", async () => {
    render(React.createElement(FeeStructurePage));
    await waitFor(() => expect(screen.getAllByDisplayValue("5000").length).toBeGreaterThan(0));
    const class1Input = screen.getAllByDisplayValue("5000")[0];
    fireEvent.change(class1Input, { target: { value: "-100" } });
    await waitFor(() =>
      expect(screen.getByText("Class 1 fee must be greater than Rs 0.")).toBeInTheDocument()
    );

    fireEvent.change(class1Input, { target: { value: "5000" } });
    await waitFor(() =>
      expect(screen.queryByText("Class 1 fee must be greater than Rs 0.")).not.toBeInTheDocument()
    );
    expect(class1Input).toHaveAttribute("aria-invalid", "false");
    expect(saveButton()).toBeEnabled();
  });

  test("an invalid category amount shows its own inline error and disables Save", async () => {
    render(React.createElement(FeeStructurePage));
    await waitFor(() => expect(screen.getAllByDisplayValue("5000").length).toBeGreaterThan(0));
    // Inputs in DOM order: Class 1, Class 2, then the category.
    const categoryInput = screen.getAllByDisplayValue("5000")[2];
    fireEvent.change(categoryInput, { target: { value: "0" } });
    await waitFor(() =>
      expect(screen.getByText("Monthly Tuition Fee amount must be greater than Rs 0.")).toBeInTheDocument()
    );
    expect(saveButton()).toBeDisabled();
  });
});
