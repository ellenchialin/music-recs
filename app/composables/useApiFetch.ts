// $fetch for our own API. Call at the top of setup.
// Retry is off: ofetch repeats a failed GET once, at once, 429 included, so a visitor over a rate
// limit used it up twice as fast. Every failure on the pages has its own Try again instead.
// During SSR the request doesn't go over the network, so the API sees no client IP and every
// visitor would share one rate-limit bucket. Forward the IP in x-forwarded-for (Vercel overwrites
// that header, so clients can't spoof it)
export function useApiFetch(): typeof $fetch {
  if (import.meta.client) return noRetry;
  const fetch = useRequestFetch();
  const forwarded = useRequestHeaders(["x-forwarded-for"])["x-forwarded-for"];
  const ip = forwarded ?? useRequestEvent()?.node.req.socket?.remoteAddress;
  // Not fetch.create: during SSR useRequestFetch returns a plain function with no `create`.
  // Loosely typed because $fetch's generics hit "type instantiation is excessively deep"
  type Fetch = (request: string, options?: { headers?: Record<string, string>; retry?: number }) => Promise<unknown>;
  const base = fetch as unknown as Fetch;
  const wrapped: Fetch = (request, options) =>
    base(request, { ...options, retry: 0, ...(ip ? { headers: { ...options?.headers, "x-forwarded-for": ip } } : {}) });
  return wrapped as unknown as typeof $fetch;
}

const noRetry = $fetch.create({ retry: 0 });
