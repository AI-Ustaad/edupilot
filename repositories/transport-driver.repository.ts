import { BaseRepository } from "./base.repository";
import type { TransportDriver } from "@/types/transport";
import type { ITransportDriverRepository } from "@/interfaces/ITransportFeatureRepository";

export class TransportDriverRepository extends BaseRepository<TransportDriver> implements ITransportDriverRepository {
  constructor() {
    super("transport_drivers");
  }
}
