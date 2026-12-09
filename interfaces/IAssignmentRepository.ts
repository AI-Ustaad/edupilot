// interfaces/IAssignmentRepository.ts
export interface IAssignmentRepository {
  bulkCreate(...args: any[]): Promise<any>;
  count(...args: any[]): Promise<any>;
  create(...args: any[]): Promise<any>;
  createSubmission(...args: any[]): Promise<any>;
  findSubmissionById(...args: any[]): Promise<any>;
  findSubmissionsByStudent(...args: any[]): Promise<any>;
  updateSubmission(...args: any[]): Promise<any>;
  delete(...args: any[]): Promise<any>;
  exists(...args: any[]): Promise<any>;
  findAll(...args: any[]): Promise<any>;
  findById(...args: any[]): Promise<any>;
  findSubmissionsByAssignment(...args: any[]): Promise<any>;
  paginate(...args: any[]): Promise<any>;
  softDelete(...args: any[]): Promise<any>;
  update(...args: any[]): Promise<any>;
}
