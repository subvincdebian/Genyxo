"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { staffApi, StaffError } from "../model/api";
import type { StaffSession } from "../model/types";
import { explain, useWords } from "../model/words";
import { CodeForm } from "./CodeForm";
import { Modal } from "./Modal";
import styles from "./staff.module.css";

const SESSION = ["admin", "session"] as const;

interface StaffValue {
  session: StaffSession;
  can: (permission: string) => boolean;
  href: (path: string) => string;
  refresh: (session?: StaffSession) => Promise<void>;
  withCode: <Result>(run: () => Promise<Result>) => Promise<Result | null>;
  tell: (text: string, tone?: "good" | "bad") => void;
}

const StaffContext = createContext<StaffValue | null>(null);

export function useStaff() {
  const value = useContext(StaffContext);
  if (!value) throw new Error("useStaff needs StaffProvider");
  return value;
}

const once = (count: number, error: Error) =>
  !(error instanceof StaffError && error.status < 500) && count < 1;

export function StaffProvider({
  base,
  waiting,
  failed,
  children,
}: {
  base: string;
  waiting: ReactNode;
  failed: (retry: () => void) => ReactNode;
  children: ReactNode;
}) {
  const w = useWords();
  const client = useQueryClient();
  const [answer, setAnswer] = useState<((entered: boolean) => void) | null>(
    null,
  );
  const [note, setNote] = useState<{
    text: string;
    tone: "good" | "bad";
    id: number;
  } | null>(null);
  const session = useQuery({
    queryKey: SESSION,
    queryFn: ({ signal }) => staffApi<StaffSession>("session", { signal }),
    retry: once,
    staleTime: 60_000,
  });
  const lost =
    session.error instanceof StaffError &&
    [401, 403, 404].includes(session.error.status);
  useEffect(() => {
    if (lost) window.location.replace(base ? "/" : "/sign-in");
  }, [lost, base]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 6_000);
    return () => clearTimeout(timer);
  }, [note]);

  const refresh = useCallback(
    async (next?: StaffSession) => {
      if (next) client.setQueryData(SESSION, next);
      else await client.invalidateQueries({ queryKey: SESSION });
    },
    [client],
  );
  const finish = (entered: boolean) => {
    answer?.(entered);
    setAnswer(null);
  };
  const withCode = useCallback<StaffValue["withCode"]>(async (run) => {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof StaffError) || error.status !== 428) throw error;
    }
    const entered = await new Promise<boolean>((resolve) => {
      setAnswer(() => resolve);
    });
    return entered ? run() : null;
  }, []);
  const tell = useCallback<StaffValue["tell"]>(
    (text, tone = "good") => setNote({ text, tone, id: Date.now() }),
    [],
  );

  const data = session.data;
  const value = useMemo<StaffValue | null>(
    () =>
      data
        ? {
            session: data,
            can: (permission) => data.permissions.includes(permission),
            href: (path) => `${base}${path}`,
            refresh,
            withCode,
            tell,
          }
        : null,
    [data, base, refresh, withCode, tell],
  );

  if (!value || lost)
    return session.isError && !lost
      ? failed(() => void session.refetch())
      : waiting;
  return (
    <StaffContext.Provider value={value}>
      {children}
      <div className={styles.notes} role="status" aria-live="polite">
        {note && (
          <p key={note.id} data-tone={note.tone}>
            {note.text}
          </p>
        )}
      </div>
      {answer && (
        <Modal title={w("fresh_title")} onClose={() => finish(false)}>
          <p className={styles.lead}>{w("fresh_text")}</p>
          <CodeForm
            submit={w("continue")}
            send={async (code) => {
              await refresh(
                await staffApi<StaffSession>("second-step/enter", {
                  method: "POST",
                  body: { code },
                }),
              );
              finish(true);
            }}
          />
        </Modal>
      )}
    </StaffContext.Provider>
  );
}

export function useStaffQuery<Result>(path: string | null) {
  const { refresh } = useStaff();
  return useQuery({
    queryKey: ["admin", "read", path],
    enabled: path !== null,
    retry: once,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      try {
        return await staffApi<Result>(path ?? "", { signal });
      } catch (error) {
        if (
          error instanceof StaffError &&
          [401, 403, 404, 428].includes(error.status)
        )
          void refresh();
        throw error;
      }
    },
  });
}

export function useStaffAction() {
  const { withCode, tell } = useStaff();
  const w = useWords();
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const act = useCallback(
    async <Result,>(
      name: string,
      run: () => Promise<Result>,
      done?: string,
    ): Promise<Result | null> => {
      if (running.current) return null;
      running.current = true;
      setBusy(name);
      try {
        const result = await withCode(run);
        if (result !== null) {
          if (done) tell(done);
          await client.invalidateQueries({ queryKey: ["admin", "read"] });
        }
        return result;
      } catch (error) {
        tell(explain(error, w), "bad");
        return null;
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [client, tell, w, withCode],
  );
  return { act, busy };
}
