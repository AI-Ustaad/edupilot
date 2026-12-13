/** Urdu labels for the parent sidebar (protected layout) + parent top nav.
 * Single map so the toggle switches every chrome label, not just headings. */
export const PARENT_SIDEBAR_URDU: Record<string, string> = {
  Parents: "والدین",
  "Parent Dashboard": "ڈیش بورڈ",
  Dashboard: "ڈیش بورڈ",
  Attendance: "حاضری",
  Fees: "فیس",
  Results: "نتیجہ",
  Homework: "ہوم ورک",
  Assignments: "اسائنمنٹس",
  Exams: "امتحانات",
  Timetable: "ٹائم ٹیبل",
  Documents: "دستاویزات",
  Library: "لائبریری",
  Transport: "ٹرانسپورٹ",
  "Parent Chat": "چیٹ",
  Chat: "چیٹ",
  "Child Health": "بچے کی صحت",
  "My Profile": "پروفائل",
  Profile: "پروفائل",
  "Secure Logout": "محفوظ لاگ آؤٹ",
  Logout: "لاگ آؤٹ",
  "School Management": "اسکول مینجمنٹ",
};

export function parentSidebarLabel(label: string, urdu: boolean): string {
  return urdu ? PARENT_SIDEBAR_URDU[label] || label : label;
}
