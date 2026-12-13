/**
 * @jest-environment jsdom
 *
 * F6 residual — WhatsApp addon toggle was UI theater: the Addons page
 * rendered an "Enable" toggle for "WhatsApp API — Send automated
 * attendance alerts", but no WhatsApp sender exists, nothing in the
 * codebase ever read `addons.whatsapp`, and the page GET/PUT
 * `/api/v1/settings` — whose GET returns no `addons` field and whose PUT
 * ignores `addons` in the body — so the toggle never persisted anything.
 *
 * Fix (option (a) — remove): the WhatsApp card is gone. The remaining
 * Stripe toggle now talks to the real addons store (GET/POST
 * `/api/v1/addons`), which is the endpoint the page should have used all
 * along — the wrong-endpoint bug affected the Stripe toggle too.
 *
 * Written with React.createElement (no JSX) because jest testMatch only
 * picks up *.test.ts / *.spec.ts files.
 */
import * as React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";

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
import AddonsPage from "@/app/(protected)/settings/addons/page";

const mockedGet = apiClient.get as unknown as jest.Mock;
const mockedPost = apiClient.post as unknown as jest.Mock;
const mockedPut = apiClient.put as unknown as jest.Mock;

function renderPage() {
  return render(
    React.createElement(
      ToastProvider,
      null,
      React.createElement(AddonsPage, null)
    )
  );
}

describe("F6 residual — Addons page no longer promises a WhatsApp integration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Real wire shape of GET /api/v1/addons (axios response wrapping the
    // { success, data } envelope); the stored doc has stripe disabled.
    mockedGet.mockResolvedValue({
      data: {
        success: true,
        message: "Success",
        data: { stripe: false },
      },
    });
    mockedPost.mockResolvedValue({ data: { success: true } });
  });

  it("loads from /api/v1/addons, never from /settings", async () => {
    renderPage();

    expect(await screen.findByText("Stripe Payments")).toBeInTheDocument();
    expect(mockedGet).toHaveBeenCalledWith("/addons");
    expect(mockedGet).not.toHaveBeenCalledWith("/settings");
  });

  it("renders no WhatsApp toggle, card, or copy anywhere", async () => {
    renderPage();

    expect(await screen.findByText("Stripe Payments")).toBeInTheDocument();
    expect(screen.queryByText("WhatsApp API")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Send automated attendance alerts.")
    ).not.toBeInTheDocument();
    // No Enable/Enabled toggle for WhatsApp either — the only toggle left
    // is Stripe's (stored stripe:false, so it reads "Enable").
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Enable" })).toBeInTheDocument();
  });

  it("persists the Stripe toggle via POST /addons, never PUT /settings", async () => {
    renderPage();

    const toggle = await screen.findByRole("button", { name: "Enable" });
    fireEvent.click(toggle);

    expect(await screen.findByText("Preference On")).toBeInTheDocument();
    expect(mockedPost).toHaveBeenCalledWith("/addons", { stripe: true });
    expect(mockedPut).not.toHaveBeenCalled();
  });
});
