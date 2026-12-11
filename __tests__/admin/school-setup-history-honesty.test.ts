/**
 * @jest-environment jsdom
 */
// Batch 3 item 7: school-setup fabricated five config-history entries
// (invented version labels, reasons, author, dates) when the API returned
// no history, plus a hardcoded version/completion fallback in the status
// card. Real history only; honest empty state otherwise. No JSX (repo
// convention — testMatch is *.test.ts only).
import React from "react";
import * as fs from "fs";
import * as path from "path";
import { render, screen } from "@testing-library/react";
import { ConfigurationHistoryCard } from "@/app/(protected)/admin/school-setup/components/ConfigurationHistoryCard";

describe("school-setup config history honesty (batch 3 item 7)", () => {
  it("page contains no hardcoded version history or fabricated dates", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "app/(protected)/admin/school-setup/page.tsx"),
      "utf8"
    );
    expect(src).not.toMatch(/versionLabel:\s*"Version \d+"/);
    expect(src).not.toMatch(/v_\d+_canonical/);
    expect(src).not.toMatch(/System Principal/);
    expect(src).not.toMatch(/Completed November 15, 2026/);
    expect(src).not.toMatch(/\|\|\s*"Version \d+"/);
    // History comes from the API response, nothing else.
    expect(src).toContain("data?.history || []");
  });

  it("empty history renders the honest empty state, no invented versions", () => {
    render(React.createElement(ConfigurationHistoryCard, { history: [] }));
    expect(screen.getByText("No configuration changes recorded yet.")).toBeTruthy();
    expect(screen.queryByText(/Version \d+/)).toBeNull();
  });

  it("real history entries still render", () => {
    render(
      React.createElement(ConfigurationHistoryCard, {
        history: [
          {
            id: "h1",
            versionLabel: "Version 2",
            reason: "Sections updated",
            formattedDate: "1 Dec 2026",
          } as never,
        ],
      })
    );
    expect(screen.getByText("Version 2")).toBeTruthy();
    expect(screen.getByText(/Sections updated/)).toBeTruthy();
  });
});
