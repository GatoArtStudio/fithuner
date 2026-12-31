import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { NativeDragGateway, NativeDragKeys, NativeDragOutcome } from "../../../application/ports/native-drag-gateway";

export const tauriNativeDragGateway: NativeDragGateway = {
  start: (paths, mode) => invoke<void>("start_native_drag", { paths, mode }),

  subscribeToFinished: (listener) =>
    listen<{ outcome: NativeDragOutcome }>("native-drag-finished", ({ payload }) => listener(payload.outcome)),

  subscribeToKeys: (listener) => listen<NativeDragKeys>("native-drag-keys", ({ payload }) => listener(payload)),
};
