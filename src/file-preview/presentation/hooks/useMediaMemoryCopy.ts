import { useEffect, useState } from "react";

export type MediaMemoryCopyState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "error"; message: string };

type SettledCopy = { status: "ready"; url: string } | { status: "error"; message: string };

interface Settlement {
  sourceUrl: string;
  copy: SettledCopy;
}

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : "Could not load the preview";
}

/**
 * Copies the media into a blob URL so the engine can play it without streaming the asset protocol.
 * The request and the object URL share one effect: cleanup aborts the request and revokes the URL,
 * and a response that arrives after cleanup never creates one.
 */
export function useMediaMemoryCopy(sourceUrl: string | null): MediaMemoryCopyState {
  const [settlement, setSettlement] = useState<Settlement | null>(null);

  useEffect(() => {
    if (sourceUrl === null) return;
    const requestUrl: string = sourceUrl;
    const controller = new AbortController();
    let objectUrl: string | null = null;

    async function load() {
      const response = await fetch(requestUrl, { signal: controller.signal });
      if (!response.ok) throw new Error(`The file could not be read (HTTP ${response.status})`);
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setSettlement({ sourceUrl: requestUrl, copy: { status: "ready", url: objectUrl } });
    }

    load().catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      setSettlement({ sourceUrl: requestUrl, copy: { status: "error", message: messageOf(failure) } });
    });

    return () => {
      controller.abort();
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [sourceUrl]);

  if (sourceUrl === null) return { status: "idle" };
  if (settlement?.sourceUrl !== sourceUrl) return { status: "loading" };
  return settlement.copy;
}
