import type { OpenRequest } from "../../domain/entities/open-request";

export type Unsubscribe = () => void;

export interface OpenRequestsGateway {
  /** Returns the requests waiting in the backend. Each request is returned once. */
  take: () => Promise<OpenRequest[]>;
  /** Calls the listener when requests are waiting. The listener takes them with `take`. */
  subscribe: (listener: () => void) => Promise<Unsubscribe>;
}
