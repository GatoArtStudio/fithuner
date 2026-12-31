import { SERVER_PREVIEW_DELAY_MS } from "../../../domain/services/decide-server-preview";
import { imageMimeTypeOf } from "../../../domain/services/image-mime-type";
import { usePreviewGateway } from "../../context/PreviewContext";
import { usePreviewResource } from "../../hooks/usePreviewResource";
import { PreviewAction, PreviewLoading, PreviewMessage } from "../PreviewStates";
import { ImageView } from "./ImagePreview";
import type { ProviderProps } from "./ProviderProps";

/** An image on a server, downloaded for the preview only. It is shown from a blob URL, never the asset protocol. */
export function ServerImagePreview(props: ProviderProps) {
  const { target, onOpenExternally } = props;
  const gateway = usePreviewGateway();
  const type = imageMimeTypeOf(target.name);
  const resource = usePreviewResource(
    `server-image:${target.path}`,
    async () => {
      const bytes = await gateway.readImage(target.path);
      return URL.createObjectURL(new Blob([bytes], { type }));
    },
    { delayMillis: SERVER_PREVIEW_DELAY_MS, dispose: (url) => URL.revokeObjectURL(url) },
  );

  if (resource.status === "error") {
    return (
      <PreviewMessage
        title="This image cannot be previewed"
        detail={resource.message}
        actions={<PreviewAction label="Open" onClick={() => onOpenExternally(target.path)} />}
      />
    );
  }
  if (resource.status !== "ready") return <PreviewLoading />;
  return <ImageView {...props} url={resource.data} />;
}
