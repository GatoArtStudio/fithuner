import { lazy, Suspense } from "react";
import { formatFileSize } from "../../../directory-browsing";
import { isRemoteLocation } from "../../../shared/locations";
import { useSettings } from "../../../settings";
import type { PreviewDecision, PreviewKind, PreviewTarget } from "../../domain/entities/preview";
import { decidePreview } from "../../domain/services/decide-preview";
import { decideServerPreview, type ServerPreviewDecision } from "../../domain/services/decide-server-preview";
import { usePreview } from "../context/PreviewContext";
import { CsvPreview } from "./providers/CsvPreview";
import { FolderPreview } from "./providers/FolderPreview";
import { ImagePreview } from "./providers/ImagePreview";
import { JsonPreview } from "./providers/JsonPreview";
import { MediaPreview } from "./providers/MediaPreview";
import type { PreviewVariant, ProviderProps } from "./providers/ProviderProps";
import { TextPreview } from "./providers/TextPreview";
import { ServerImagePreview } from "./providers/ServerImagePreview";
import { PreviewErrorBoundary } from "./PreviewErrorBoundary";
import { PreviewAction, PreviewLoading, PreviewMessage } from "./PreviewStates";

const MarkdownPreview = lazy(() => import("./providers/MarkdownPreview"));
const PdfPreview = lazy(() => import("./providers/PdfPreview"));

const KIND_LABELS: Record<PreviewKind, string> = {
  image: "images",
  text: "text files",
  markdown: "Markdown files",
  json: "JSON files",
  csv: "CSV files",
  pdf: "PDF files",
  audio: "audio files",
  video: "video files",
  folder: "folders",
  unsupported: "this type of file",
};

interface PreviewBodyProps {
  target: PreviewTarget;
  variant: PreviewVariant;
  onOpenExternally: (path: string) => void;
}

function renderProvider(kind: PreviewKind, props: ProviderProps) {
  switch (kind) {
    case "image":
      return <ImagePreview {...props} />;
    case "text":
      return <TextPreview {...props} />;
    case "markdown":
      return (
        <Suspense fallback={<PreviewLoading />}>
          <MarkdownPreview {...props} />
        </Suspense>
      );
    case "json":
      return <JsonPreview {...props} />;
    case "csv":
      return <CsvPreview {...props} />;
    case "pdf":
      return (
        <Suspense fallback={<PreviewLoading />}>
          <PdfPreview {...props} />
        </Suspense>
      );
    case "folder":
      return <FolderPreview {...props} />;
    case "audio":
      return <MediaPreview {...props} media="audio" />;
    case "video":
      return <MediaPreview {...props} media="video" />;
    default:
      return (
        <PreviewMessage
          title="No preview available"
          actions={<PreviewAction label="Open with default app" onClick={() => props.onOpenExternally(props.target.path)} />}
        />
      );
  }
}

/** A file on a server: text and images are downloaded for the preview, the rest is only named and can be opened. */
function renderServerPreview(
  decision: ServerPreviewDecision,
  { target, variant, onOpenExternally }: PreviewBodyProps,
) {
  const openAction = <PreviewAction label="Open" onClick={() => onOpenExternally(target.path)} />;

  switch (decision.type) {
    case "folder":
      return null;
    case "details":
      return (
        <PreviewMessage
          title={`No preview for ${KIND_LABELS[decision.kind]} on a server`}
          detail="Opening downloads a copy to this computer."
        />
      );
    case "disabled":
      return (
        <PreviewMessage
          title={`Preview is turned off for ${KIND_LABELS[decision.kind]}`}
          detail="You can turn it on in Settings > Preview."
          actions={openAction}
        />
      );
    case "too-large":
      return (
        <PreviewMessage
          title="This image is too large to preview"
          detail={`Images over ${formatFileSize(decision.limitBytes)} are not downloaded for a preview on a server.`}
          actions={openAction}
        />
      );
    case "render":
      return (
        <PreviewErrorBoundary
          key={target.path}
          fallback={<PreviewMessage title="This preview could not be displayed" actions={openAction} />}
        >
          {decision.kind === "image" ? (
            <ServerImagePreview target={target} variant={variant} onOpenExternally={onOpenExternally} />
          ) : (
            renderProvider(decision.kind, { target, variant, onOpenExternally })
          )}
        </PreviewErrorBoundary>
      );
  }
}

export function PreviewBody(props: PreviewBodyProps) {
  const { target, variant, onOpenExternally } = props;
  const previewSettings = useSettings((state) => state.settings.preview);
  const forcedPaths = usePreview((state) => state.forcedPaths);
  const forcePreview = usePreview((state) => state.forcePreview);

  if (isRemoteLocation(target.path)) {
    return renderServerPreview(decideServerPreview(target, previewSettings), props);
  }

  const decision: PreviewDecision = decidePreview(target, previewSettings);
  const isForced =
    decision.type === "too-large" && decision.canForce && forcedPaths.includes(target.path);
  const openAction = (
    <PreviewAction label="Open with default app" onClick={() => onOpenExternally(target.path)} />
  );

  if (decision.type === "unsupported") {
    return <PreviewMessage title="No preview for this type of file" actions={target.kind === "file" ? openAction : undefined} />;
  }
  if (decision.type === "disabled") {
    return (
      <PreviewMessage
        title={`Preview is turned off for ${KIND_LABELS[decision.kind]}`}
        detail="You can turn it on in Settings > Preview."
        actions={target.kind === "file" ? openAction : undefined}
      />
    );
  }
  if (decision.type === "too-large" && !isForced) {
    return (
      <PreviewMessage
        title="This file is too large to preview"
        detail={`${formatFileSize(target.sizeInBytes)} is over the limit of ${formatFileSize(decision.limitBytes)}.`}
        actions={
          <>
            {decision.canForce && <PreviewAction label="Preview anyway" onClick={() => forcePreview(target.path)} />}
            {openAction}
          </>
        }
      />
    );
  }

  const kind = decision.type === "render" ? decision.kind : decision.kind;
  return (
    <PreviewErrorBoundary
      key={target.path}
      fallback={<PreviewMessage title="This preview could not be displayed" actions={openAction} />}
    >
      {renderProvider(kind, { target, variant, onOpenExternally })}
    </PreviewErrorBoundary>
  );
}
