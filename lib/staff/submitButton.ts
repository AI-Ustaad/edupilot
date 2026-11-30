// lib/staff/submitButton.ts
// Shared submit-button state for the staff add/edit forms.
//
// Why this exists: the Save/Update button used to keep its idle label and
// fade to 50% opacity while a save was in flight, so it read as a dead /
// disabled button while the record was actually being created (B21 live
// verification, 29 Nov 2026: "Save Staff Record" appeared disabled, yet
// the record was created). The in-flight state must say it is working:
// the label switches to "Saving…" / "Updating…", the spinner shows, and
// aria-busy marks it busy — the same pattern EditStaffModal already uses
// ("Saving & Syncing..."). The button stays disabled while pending so a
// second click cannot fire a duplicate POST; see the guard note below.

export interface StaffSubmitButtonState {
  /** Text shown on the button. */
  label: string;
  /** True while a save/update is in flight (button is disabled then). */
  disabled: boolean;
  /** True while a save/update is in flight (screen-reader busy state). */
  ariaBusy: boolean;
}

export function getStaffSubmitButtonState(
  isPending: boolean,
  idleLabel: string,
  pendingLabel: string
): StaffSubmitButtonState {
  return {
    label: isPending ? pendingLabel : idleLabel,
    disabled: isPending,
    ariaBusy: isPending,
  };
}

// Guard for a form's handleSubmit: a save already in flight must ignore a
// re-submit. The button's `disabled` attribute alone does NOT stop this —
// Enter-key implicit submission bypasses a disabled submit button, and
// React Query would fire a second POST (a duplicate staff record) while
// the button looks dead. Callers check `isDuplicateStaffSubmit(...)`
// first and return early when it is true.
export function isDuplicateStaffSubmit(isPending: boolean): boolean {
  return isPending;
}
