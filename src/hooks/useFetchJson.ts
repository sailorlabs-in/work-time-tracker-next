"use client";

import { useCallback, useEffect, useState } from "react";

/** Pull a readable error message out of a failed JSON response. */
export async function readResponseError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string" && data.error) return data.error;
  } catch {
    // not JSON
  }
  return fallback;
}

interface Result<T> {
  key: string;
  data: T | null;
  error: string;
}

export interface FetchJsonState<T> {
  /** Data of the latest finished request for this URL (kept while reloading). */
  data: T | null;
  error: string;
  /** True until the request for the current URL / reload has finished. */
  loading: boolean;
  /** Re-fetch the current URL (the old data stays visible meanwhile). */
  reload: () => void;
}

/**
 * GET a JSON resource whenever `url` changes (null = don't fetch). Loading is
 * derived from "has the current URL finished yet", so no state is set
 * synchronously inside the effect.
 */
export function useFetchJson<T>(url: string | null, fallbackError = "Failed to load data."): FetchJsonState<T> {
  const [token, setToken] = useState(0);
  const [result, setResult] = useState<Result<T> | null>(null);
  const key = url ? `${token}|${url}` : "";

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const requestKey = `${token}|${url}`;
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          const error = await readResponseError(res, fallbackError);
          if (!controller.signal.aborted) setResult((prev) => ({ key: requestKey, data: prev?.data ?? null, error }));
          return;
        }
        const data = (await res.json()) as T;
        if (!controller.signal.aborted) setResult({ key: requestKey, data, error: "" });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || (err as Error)?.name === "AbortError") return;
        setResult((prev) => ({
          key: requestKey,
          data: prev?.data ?? null,
          error: "Couldn't reach the server. Check your connection and try again.",
        }));
      });
    return () => controller.abort();
  }, [url, token, fallbackError]);

  const reload = useCallback(() => setToken((t) => t + 1), []);

  return {
    data: result?.data ?? null,
    error: result && result.key === key ? result.error : "",
    loading: Boolean(url) && result?.key !== key,
    reload,
  };
}
