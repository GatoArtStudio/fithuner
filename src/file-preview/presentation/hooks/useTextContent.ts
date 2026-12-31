import { isRemoteLocation } from "../../../shared/locations";
import { useSettings } from "../../../settings";
import type { PreviewTarget } from "../../domain/entities/preview";
import { limitInBytes } from "../../domain/services/decide-preview";
import { SERVER_PREVIEW_DELAY_MS } from "../../domain/services/decide-server-preview";
import { usePreviewGateway } from "../context/PreviewContext";
import { usePreviewResource } from "./usePreviewResource";

type TextKind = "text" | "markdown" | "json" | "csv";

export function useTextContent(target: PreviewTarget, kind: TextKind) {
  const gateway = usePreviewGateway();
  const providers = useSettings((state) => state.settings.preview.providers);
  const maxBytes = limitInBytes(providers, kind);

  const delayMillis = isRemoteLocation(target.path) ? SERVER_PREVIEW_DELAY_MS : 0;

  return usePreviewResource(
    `${kind}:${target.path}:${maxBytes}`,
    () => gateway.readText(target.path, maxBytes),
    { delayMillis },
  );
}
