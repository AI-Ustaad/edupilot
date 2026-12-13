// Canonical Parents Directory builder — ONE definition shared by
// /api/v1/admin/parents (the directory page) and the Configuration
// Dashboard parents count, so the two can never disagree again
// (PR #126 residual: dashboard 49 vs directory 48).
//
// Definition: registered portal parents (with linked students) +
// one guardian row per distinct guardian (deduped by phone or name)
// for students NOT already linked to a portal account. Deleted
// students never contribute a guardian row.
export function buildParentDirectory(registeredParents: any[], allStudents: any[]): any[] {
  const students = (Array.isArray(allStudents) ? allStudents : []).filter((s) => s && !s.deleted);
  const studentMap = new Map<string, any>();
  for (const s of students) {
    if (s.id) studentMap.set(s.id, s);
  }

  const result: any[] = [];
  const linkedStudentIds = new Set<string>();

  for (const p of Array.isArray(registeredParents) ? registeredParents : []) {
    if (!p || p.deleted) continue;
    const studentIds = p.relationships?.studentIds || p.studentIds || [];
    const linkedStudents = studentIds.map((id: string) => {
      linkedStudentIds.add(id);
      const st = studentMap.get(id);
      return st
        ? { id: st.id, name: st.fullName || st.name, classGrade: st.classGrade, section: st.section }
        : { id, name: "Student", classGrade: "", section: "" };
    });

    result.push({
      id: p.parentId || p.id,
      fullName: p.personal?.fullName || p.fullName || p.name || "Parent Account",
      email: p.personal?.email || p.email || "",
      phone: p.personal?.phone || p.phone || "—",
      accountType: "Registered Portal User",
      students: linkedStudents,
      createdAt: p.metadata?.createdAt || p.createdAt,
    });
  }

  for (const s of students) {
    const guardianName = s.guardianName || s.fatherName;
    const guardianPhone = s.guardianPhone || s.phone || s.emergencyContact;
    const guardianEmail = s.guardianEmail || "";

    if (guardianName && !linkedStudentIds.has(s.id)) {
      const existing = result.find(
        (r) =>
          (guardianPhone && r.phone !== "—" && r.phone === guardianPhone) ||
          (guardianName && r.fullName.toLowerCase() === String(guardianName).toLowerCase())
      );

      if (existing) {
        if (!existing.students.some((st: any) => st.id === s.id)) {
          existing.students.push({
            id: s.id,
            name: s.fullName || s.name,
            classGrade: s.classGrade,
            section: s.section,
          });
        }
      } else {
        result.push({
          id: `guardian_${s.id}`,
          fullName: guardianName,
          email: guardianEmail || "—",
          phone: guardianPhone || "—",
          accountType: "Student Guardian Record",
          students: [{
            id: s.id,
            name: s.fullName || s.name,
            classGrade: s.classGrade,
            section: s.section,
          }],
        });
      }
    }
  }

  return result;
}

export function countParentDirectory(registeredParents: any[], allStudents: any[]): number {
  return buildParentDirectory(registeredParents, allStudents).length;
}
