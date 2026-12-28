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
      className="gx:rounded-xl gx:border gx:border-[var(--gx-danger)] gx:bg-[var(--gx-hover)] gx:p-5 gx:flex gx:flex-col gx:sm:flex-row gx:sm:items-center gx:justify-between gx:gap-4"
    >
      <div className="gx:space-y-1">
        <div className="gx:text-sm gx:font-medium gx:text-[var(--gx-danger)]">{title}</div>
        <p className="gx:text-xs gx:text-[var(--gx-danger)]">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        disabled={isRetrying}
        className="gx:shrink-0 gx:rounded-lg gx:bg-[var(--gx-hover)] gx:hover:bg-[var(--gx-hover)] gx:border gx:border-[var(--gx-danger)] gx:text-[var(--gx-danger)] gx:font-medium gx:px-4 gx:py-2 gx:text-xs gx:transition-colors gx:disabled:opacity-50"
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
    <div className="gx:rounded-xl gx:border gx:border-dashed gx:border-[var(--gx-border)] gx:bg-[var(--gx-bg)] gx:p-6 gx:text-center gx:space-y-1">
      <div className="gx:text-sm gx:font-medium gx:text-[var(--gx-text)]">{title}</div>
      <p className="gx:text-xs gx:text-[var(--gx-muted)]">{description}</p>
    </div>
  );
}

export function QueryLoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6 gx:text-center gx:text-xs gx:text-[var(--gx-muted)] gx:animate-pulse">
      {label}
    </div>
  );
}
