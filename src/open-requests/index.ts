export type { OpenRequest } from "./domain/entities/open-request";
export type { OpenRequestsGateway, Unsubscribe } from "./application/ports/open-requests-gateway";
export { tauriOpenRequestsGateway } from "./infrastructure/gateways/tauri/tauri-open-requests-gateway";
