/**
 * @jest-environment jsdom
 */
// Batch 3 item 2: the notifications bell sits at the right edge of the
// 288px sidebar; the old `absolute right-0 w-80` panel extended past the
// left viewport edge (heading clipped) and its z-50 tied with the
// LanguageSwitcher below it, which painted over the panel. The panel must
// anchor inside the viewport and stack above the language switcher
// (relative z-50) in both the parent and admin shells (same component).
// No JSX (repo convention — testMatch is *.test.ts only).
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import NotificationsDropdown from "@/components/NotificationsDropdown";

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "tenant-1" } }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: [] }),
}));

describe("notifications dropdown positioning (batch 3 item 2)", () => {
  it("panel is viewport-anchored on small screens and left-anchored on sm+", () => {
    render(React.createElement(NotificationsDropdown));
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));

    const heading = screen.getByText("Notifications");
    const panel = heading.closest("div.fixed");
    expect(panel).not.toBeNull();
    const cls = panel!.className;
    // Small screens: pinned inside the viewport, never wider than it.
    expect(cls).toContain("fixed");
    expect(cls).toContain("inset-x-4");
    // sm+: opens rightward from the bell (over main content), width capped
    // to the viewport — never `right-0 w-80` past the left edge.
    expect(cls).toContain("sm:absolute");
    expect(cls).toContain("sm:left-0");
    expect(cls).toContain("sm:w-80");
    expect(cls).toContain("sm:max-w-[calc(100vw-2rem)]");
    expect(cls).not.toContain("right-0");
    // Above the LanguageSwitcher's relative z-50.
    expect(cls).toContain("z-[60]");
    expect(screen.getByText("No new notifications")).toBeTruthy();
  });
});
