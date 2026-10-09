export type FetchLike = typeof fetch;

const PROVIDER_LIMITS = [
  // The observed 10-second block lacked CORS headers, so fetch reported a TypeError.
  {
    host: "solidcommunity.net",
    corsMayHide429: true,
    fallbackDelayMs: 10_000,
    shareSubdomainCooldown: true,
  },
];
const MAX_RETRIES = 3;
const MAX_RETRY_WAIT = 120_000;

/** Converts Retry-After seconds or an HTTP date to milliseconds, falling back to the supplied backoff. */
function retryDelay(value: string | null, fallback: number): number {
  if (!value) return fallback;
  value = value.trim();
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  // HTTP dates start with a weekday. Date.parse also accepts numbers such as "1.5".
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i.test(value)) return fallback;
  const date = Date.parse(value);
  return Number.isNaN(date) ? fallback : Math.max(0, date - Date.now());
}

/** Waits for the delay or rejects if the caller aborts the request. */
function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    function abort() {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    }
    const timer = setTimeout(
      () => {
        signal?.removeEventListener("abort", abort);
        resolve();
      },
      Math.min(ms, 2 ** 31 - 1),
    );
    signal?.addEventListener("abort", abort, { once: true });
  });
}

/** Wraps fetch so requests on this page honor cooldowns after a rate-limit response. */
export function createRateLimiter(send: FetchLike): FetchLike {
  const cooldowns = new Map<string, number>();

  /** Extends the host's cooldown to the latest deadline requested by concurrent responses. */
  function pause(host: string, ms: number) {
    cooldowns.set(host, Math.max(cooldowns.get(host) ?? 0, Date.now() + ms));
  }

  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input), document.baseURI);
    const provider = PROVIDER_LIMITS.find(
      ({ host }) => url.hostname === host || url.hostname.endsWith("." + host),
    );
    const host = provider?.shareSubdomainCooldown
      ? provider.host
      : url.hostname;
    const fallbackDelayMs = provider?.fallbackDelayMs ?? 1000;
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const signal = init?.signal ?? request?.signal;
    const stream =
      typeof ReadableStream !== "undefined" &&
      init?.body instanceof ReadableStream;
    let target = input;

    for (let attempt = 0; ; attempt++) {
      for (;;) {
        if (signal?.aborted)
          throw signal.reason ?? new DOMException("Aborted", "AbortError");
        const delay = (cooldowns.get(host) ?? 0) - Date.now();
        if (delay <= 0) break;
        // A concurrent response can extend the cooldown while this request waits.
        await wait(delay, signal);
      }
      cooldowns.delete(host);

      const canRetry = !stream && attempt < MAX_RETRIES;
      const backoff = Math.min(fallbackDelayMs * 2 ** attempt, 30_000);
      // Send the caller's Request first. A retry needs its own copy of a consumed body.
      // Request.clone() can buffer an upload; pass a stream in init.body to send it just once.
      const currentTarget = target;
      if (
        canRetry &&
        target instanceof Request &&
        target.body !== null &&
        init?.body == null
      )
        target = target.clone();
      let response: Response;
      try {
        response = await send(currentTarget, init);
      } catch (error) {
        const corsRequest =
          url.origin !== location.origin &&
          (init?.mode ?? request?.mode ?? "cors") === "cors";
        const possibleHidden429 =
          error instanceof TypeError && corsRequest && provider?.corsMayHide429;
        if (!possibleHidden429) throw error;
        pause(host, backoff);
        // A network failure can also mean the server processed a write and its response was lost.
        if (!canRetry || !["GET", "HEAD", "OPTIONS"].includes(method))
          throw error;
        continue;
      }
      if (response.status !== 429) return response;
      const delay = retryDelay(response.headers.get("Retry-After"), backoff);
      pause(host, delay);
      if (!canRetry || delay > MAX_RETRY_WAIT) return response;
    }
  };
}
