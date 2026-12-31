import { useEffect, useRef, useState } from "react";

type ResourceState<Data> =
  | { status: "idle" | "loading" }
  | { status: "ready"; data: Data }
  | { status: "error"; message: string };

interface Settled<Data> {
  key: string;
  data: Data | null;
  message: string | null;
}

interface ResourceOptions<Data> {
  /** Waits this long before loading, so a key that changes quickly never starts a load. */
  delayMillis?: number;
  /** Releases a loaded value that is no longer shown, such as a blob URL. Also called for a value that arrives too late. */
  dispose?: (data: Data) => void;
}

function messageOf(failure: unknown): string {
  if (typeof failure === "object" && failure !== null && "message" in failure) {
    return String((failure as { message: unknown }).message);
  }
  return "Could not load the preview";
}

export function usePreviewResource<Data>(
  key: string | null,
  load: () => Promise<Data>,
  { delayMillis = 0, dispose }: ResourceOptions<Data> = {},
): ResourceState<Data> {
  const [settled, setSettled] = useState<Settled<Data> | null>(null);
  const loadRef = useRef(load);
  const disposeRef = useRef(dispose);
  const shownRef = useRef<Settled<Data> | null>(null);

  useEffect(() => {
    loadRef.current = load;
    disposeRef.current = dispose;
  });

  useEffect(() => {
    if (key === null) return;
    let isStale = false;
    const start = () => {
      loadRef.current().then(
        (data) => {
          if (isStale) {
            disposeRef.current?.(data);
            return;
          }
          shownRef.current = { key, data, message: null };
          setSettled(shownRef.current);
        },
        (failure: unknown) => {
          if (!isStale) setSettled({ key, data: null, message: messageOf(failure) });
        },
      );
    };
    const timer = delayMillis > 0 ? setTimeout(start, delayMillis) : undefined;
    if (delayMillis <= 0) start();
    return () => {
      isStale = true;
      clearTimeout(timer);
      const shown = shownRef.current;
      shownRef.current = null;
      if (shown?.data !== null && shown?.data !== undefined && shown.key === key) disposeRef.current?.(shown.data);
    };
  }, [key, delayMillis]);

  if (key === null) return { status: "idle" };
  if (settled?.key !== key) return { status: "loading" };
  if (settled.message !== null) return { status: "error", message: settled.message };
  return { status: "ready", data: settled.data as Data };
}
