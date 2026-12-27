// Audit 27 Dec 2026: report-card remarks defaulted to "Excellent
// performance" even for a 27% (F) result. The fallback remark must
// match the actual percentage; a teacher-entered comment still wins.
export function remarkForPercentage(raw: number | string | null | undefined): string {
  const percentage = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(percentage)) {
    return "Performance recorded. Please discuss progress with the class teacher.";
  }
  if (percentage >= 85) return "Excellent performance. Demonstrated thorough subject comprehension and consistent academic dedication.";
  if (percentage >= 70) return "Very good performance. Shows strong understanding with room to reach excellence.";
  if (percentage >= 55) return "Good performance. Steady progress; continued effort will raise results further.";
  if (percentage >= 40) return "Satisfactory performance. Needs more consistent study and revision to improve.";
  if (percentage >= 33) return "Below expectations. Requires focused support and regular practice to pass securely.";
  return "Needs significant improvement. Parents are requested to meet the class teacher to plan support.";
}
