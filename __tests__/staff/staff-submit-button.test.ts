import {
  getStaffSubmitButtonState,
  isDuplicateStaffSubmit,
} from "@/lib/staff/submitButton";

// Staff save/update submit button: while a save is in flight the button
// used to keep its idle label and fade to 50% opacity, so it read as a
// dead/disabled button while the record was actually being created
// (B21 live verification, 29 Nov 2026).

describe("getStaffSubmitButtonState", () => {
  it("idle: shows the idle label, enabled, not busy", () => {
    const state = getStaffSubmitButtonState(false, "Save Staff Record", "Saving…");
    expect(state).toEqual({
      label: "Save Staff Record",
      disabled: false,
      ariaBusy: false,
    });
  });

  it("pending: switches to the in-progress label, disabled, busy — never the idle label", () => {
    const state = getStaffSubmitButtonState(true, "Save Staff Record", "Saving…");
    expect(state.label).toBe("Saving…");
    expect(state.label).not.toBe("Save Staff Record");
    expect(state.disabled).toBe(true);
    expect(state.ariaBusy).toBe(true);
  });

  it("pending: update form switches to 'Updating…'", () => {
    const state = getStaffSubmitButtonState(true, "Update Staff Record", "Updating…");
    expect(state.label).toBe("Updating…");
    expect(state.disabled).toBe(true);
    expect(state.ariaBusy).toBe(true);
  });
});

describe("isDuplicateStaffSubmit", () => {
  it("is not a duplicate when no save is in flight", () => {
    expect(isDuplicateStaffSubmit(false)).toBe(false);
  });

  it("is a duplicate while a save is in flight (re-submit must be ignored)", () => {
    expect(isDuplicateStaffSubmit(true)).toBe(true);
  });
});
