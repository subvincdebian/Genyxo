import { useCallback, useEffect, useRef, useState } from "react";

export type Remote<T> = Readonly<{
  data: T | null;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
  change: (update: (data: T) => T) => void;
}>;

export function useRemote<T>(load: () => Promise<T>): Remote<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const version = useRef(0);

  const reload = useCallback(async () => {
    version.current += 1;
    const current = version.current;
    setLoading(true);
    try {
      const next = await load();
      if (version.current !== current) return;
      setData(next);
      setError(null);
    } catch (failure) {
      if (version.current === current) setError(failure);
    } finally {
      if (version.current === current) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void reload();
    return () => {
      version.current += 1;
    };
  }, [reload]);

  const change = useCallback((update: (data: T) => T) => {
    setData((current) => (current === null ? null : update(current)));
  }, []);
  return { data, error, loading, reload, change };
}
