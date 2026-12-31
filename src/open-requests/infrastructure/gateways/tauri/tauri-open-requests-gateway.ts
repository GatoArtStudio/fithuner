import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { OpenRequest } from "../../../domain/entities/open-request";
import type { OpenRequestsGateway } from "../../../application/ports/open-requests-gateway";

export const OPEN_REQUESTS_CHANGED_EVENT = "open-requests-changed";

export const tauriOpenRequestsGateway: OpenRequestsGateway = {
  take: () => invoke<OpenRequest[]>("take_open_requests"),

  subscribe: (listener) => listen(OPEN_REQUESTS_CHANGED_EVENT, () => listener()),
};
