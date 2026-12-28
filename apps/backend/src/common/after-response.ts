const CONTEXT = Symbol.for("@vercel/request-context");

type RequestContext = {
  get?: () => { waitUntil?: (work: Promise<unknown>) => void } | undefined;
};

export function afterResponse(
  work: Promise<unknown>,
  onError: (error: unknown) => void = () => undefined,
) {
  const settled = work.catch(onError);
  const context = (globalThis as Record<symbol, RequestContext | undefined>)[
    CONTEXT
  ]?.get?.();
  context?.waitUntil?.(settled);
}
