import { BaseRepository } from "./base.repository";
import type { TransportRoute } from "@/types/transport";
import type { ITransportRouteRepository } from "@/interfaces/ITransportFeatureRepository";

export class TransportRouteRepository extends BaseRepository<TransportRoute> implements ITransportRouteRepository {
  constructor() {
    super("transport_routes");
  }
}
