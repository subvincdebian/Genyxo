"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface UndoRequest {
  readonly label: string;
  readonly commit: () => void;
  readonly revert: () => void;
}

export interface UndoState {
  readonly label: string | null;
  readonly run: (request: UndoRequest) => void;
  readonly undo: () => void;
  readonly finish: () => void;
}

export function useUndo(delay = 7000): UndoState {
  const [label, setLabel] = useState<string | null>(null);
  const waiting = useRef<UndoRequest | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const take = useCallback(() => {
    clearTimeout(timer.current);
    const request = waiting.current;
    waiting.current = null;
    return request;
  }, []);
  const finish = useCallback(() => {
    take()?.commit();
    setLabel(null);
  }, [take]);
  const undo = useCallback(() => {
    take()?.revert();
    setLabel(null);
  }, [take]);
  const run = useCallback(
    (request: UndoRequest) => {
      take()?.commit();
      waiting.current = request;
      setLabel(request.label);
      timer.current = setTimeout(finish, delay);
    },
    [delay, finish, take],
  );

  useEffect(() => {
    const leave = () => take()?.commit();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [take]);

  return { label, run, undo, finish };
}
