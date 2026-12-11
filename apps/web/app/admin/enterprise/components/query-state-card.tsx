'use client';

interface QueryErrorStateProps {
  title: string;
  error: unknown;
  onRetry: () => void;
  isRetrying?: boolean;
}

export function QueryErrorState({
  title,
  error,
  onRetry,
  isRetrying = false,
}: QueryErrorStateProps) {
  const message =
    error instanceof Error && error.message
      ? error.message
      : 'Unable to reach the enterprise API. Check your connection or permissions.';

  return (
    <div
      role="alert"
      className="rounded-xl border border-red-500/40 bg-red-500/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="space-y-1">
        <div className="text-sm font-medium text-red-200">{title}</div>
        <p className="text-xs text-red-300/90">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        disabled={isRetrying}
        className="shrink-0 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-100 font-medium px-4 py-2 text-xs transition-colors disabled:opacity-50"
      >
        {isRetrying ? 'Retrying…' : 'Retry'}
      </button>
    </div>
  );
}

interface QueryEmptyStateProps {
  title: string;
  description: string;
}

export function QueryEmptyState({ title, description }: QueryEmptyStateProps) {
  return (
    <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-6 text-center space-y-1">
      <div className="text-sm font-medium text-zinc-200">{title}</div>
      <p className="text-xs text-zinc-400">{description}</p>
    </div>
  );
}

export function QueryLoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-6 text-center text-xs text-zinc-400 animate-pulse">
      {label}
    </div>
  );
}
