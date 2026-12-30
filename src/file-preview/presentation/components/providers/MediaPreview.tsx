import { useState, type SyntheticEvent } from "react";
import { formatFileSize } from "../../../../directory-browsing";
import { usePreviewGateway } from "../../context/PreviewContext";
import { useMediaMemoryCopy } from "../../hooks/useMediaMemoryCopy";
import { describeMediaError } from "../../rendering/describe-media-error";
import {
  isAssetStreamingUnsupported,
  markAssetStreamingUnsupported,
} from "../../rendering/media-streaming-support";
import { PreviewAction, PreviewLoading, PreviewMessage } from "../PreviewStates";
import type { ProviderProps } from "./ProviderProps";
import styles from "./MediaPreview.module.css";

export const MEDIA_MEMORY_FALLBACK_LIMIT_BYTES = 256 * 1024 * 1024;
/** A memory player that errors is replaced with a fresh element this many times before the failure is shown. */
const MAX_MEMORY_PLAYER_RETRIES = 1;

interface MediaPreviewProps extends ProviderProps {
  media: "audio" | "video";
}

export function MediaPreview({ target, media, onOpenExternally }: MediaPreviewProps) {
  const gateway = usePreviewGateway();
  const assetUrl = gateway.assetUrl(target.path);
  const canUseMemoryFallback = target.sizeInBytes <= MEDIA_MEMORY_FALLBACK_LIMIT_BYTES;

  const [isPlayerShown, setIsPlayerShown] = useState(false);
  const [source, setSource] = useState<"asset" | "memory">(
    isAssetStreamingUnsupported() && canUseMemoryFallback ? "memory" : "asset",
  );
  const [playerAttempt, setPlayerAttempt] = useState(0);
  const [failureDetail, setFailureDetail] = useState<string | null>(null);

  const memoryCopy = useMediaMemoryCopy(isPlayerShown && source === "memory" ? assetUrl : null);
  const memoryUrl = memoryCopy.status === "ready" ? memoryCopy.url : null;

  function handleError(event: SyntheticEvent<HTMLMediaElement>) {
    if (source === "asset" && canUseMemoryFallback) {
      markAssetStreamingUnsupported();
      setSource("memory");
      return;
    }
    if (source === "memory" && playerAttempt < MAX_MEMORY_PLAYER_RETRIES) {
      setPlayerAttempt(playerAttempt + 1);
      return;
    }
    setFailureDetail(describeMediaError(event.currentTarget.error));
  }

  const openAction = <PreviewAction label="Open with default app" onClick={() => onOpenExternally(target.path)} />;

  if (source === "asset" && !canUseMemoryFallback && failureDetail !== null) {
    return (
      <PreviewMessage
        title={`This ${media} file cannot be played here`}
        detail={`${failureDetail}. It is also too large (${formatFileSize(target.sizeInBytes)}) to load in memory.`}
        actions={openAction}
      />
    );
  }
  if (failureDetail !== null || memoryCopy.status === "error") {
    return (
      <PreviewMessage
        title={`This ${media} file cannot be played here`}
        detail={`${failureDetail ?? (memoryCopy.status === "error" ? memoryCopy.message : "")}. On Linux this can also mean a missing GStreamer plugin (base, good, bad, libav).`}
        actions={openAction}
      />
    );
  }

  if (!isPlayerShown) {
    return (
      <div className={styles.frame}>
        <p className={styles.audioName}>{target.name}</p>
        <button type="button" className={styles.play} onClick={() => setIsPlayerShown(true)}>
          Play {media}
        </button>
        <p className={styles.hint}>The player only starts when you ask for it.</p>
      </div>
    );
  }

  if (source === "memory" && memoryUrl === null) return <PreviewLoading />;

  const playerProps = {
    src: source === "memory" ? (memoryUrl ?? undefined) : assetUrl,
    crossOrigin: source === "asset" ? ("anonymous" as const) : undefined,
    controls: true,
    autoPlay: true,
    onError: handleError,
  };

  return (
    <div className={styles.frame}>
      {media === "video" ? (
        <video key={playerAttempt} className={styles.video} {...playerProps} />
      ) : (
        <>
          <p className={styles.audioName}>{target.name}</p>
          <audio key={playerAttempt} className={styles.audio} {...playerProps} />
        </>
      )}
    </div>
  );
}
