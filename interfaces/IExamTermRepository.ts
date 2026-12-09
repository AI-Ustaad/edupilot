// interfaces/IExamTermRepository.ts
export interface IExamTermRepository {
  /** T11: create the exam term unless one with that name already exists. */
  ensureExamTerm(tenantId: string, name: string, academicYearId: string): Promise<void>;
}
