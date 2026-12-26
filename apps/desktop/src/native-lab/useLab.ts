import { useEffect, useRef, useState } from "react";
import {
  initialTurn,
  isRunning,
  reduceTurn,
  validPrompt,
  type Auth,
  type LabRuntime,
  type Turn,
} from "./contract";

const unknownAuth: Auth = { state: "unavailable", synthetic: true };
export function useLab(runtime: LabRuntime | null, resetShell: () => void) {
  const [auth, setAuth] = useState<Auth | null>(null),
    [authBusy, setAuthBusy] = useState(false),
    [authError, setAuthError] = useState(false),
    [ready, setReady] = useState(false),
    [turns, setTurns] = useState<readonly Turn[]>([]);
  const authRef = useRef<Auth | null>(null),
    lockAuth = useRef(false),
    authEpoch = useRef(0),
    alive = useRef(false),
    listenerReady = useRef(false);
  const active = useRef<Turn | null>(null),
    stopLock = useRef(false),
    timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    terminalWait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const resetShellRef = useRef(resetShell);
  resetShellRef.current = resetShell;
  function clearTimers() {
    window.clearTimeout(timeout.current);
    window.clearTimeout(terminalWait.current);
  }
  function resetStream() {
    const old = active.current;
    active.current = null;
    stopLock.current = false;
    clearTimers();
    setTurns([]);
    if (old && runtime) void runtime.stop(old.requestId).catch(() => false);
  }
  function acceptAuth(next: Auth) {
    const previous = authRef.current;
    authRef.current = next;
    setAuth(next);
    if ((previous?.state === "signed-in") !== (next.state === "signed-in")) {
      resetStream();
      resetShellRef.current();
    }
  }
  function updateTurn(next: Turn) {
    if (!alive.current || active.current?.requestId !== next.requestId) return;
    const stays = isRunning(next.state);
    active.current = stays ? next : null;
    if (!stays) {
      clearTimers();
      stopLock.current = false;
    }
    setTurns((items) =>
      items.map((x) => (x.requestId === next.requestId ? next : x)),
    );
  }
  const handler = useRef<{
    packet: Parameters<LabRuntime["listen"]>[0];
    accept: (a: Auth) => void;
  }>({ packet: () => {}, accept: () => {} });
  handler.current = {
    accept: acceptAuth,
    packet: (packet) => {
      const now = active.current;
      if (!now) return;
      const next = reduceTurn(now, packet);
      if (next !== now) {
        updateTurn(next);
        if (next.state === "interrupted" && packet.type === "token" && runtime)
          void runtime.stop(next.requestId).catch(() => false);
      }
    },
  };
  useEffect(() => {
    if (!runtime) return;
    alive.current = true;
    let detach: (() => void) | undefined;
    void runtime
      .listen((packet) => handler.current.packet(packet))
      .then(
        (stop) => {
          if (!alive.current) {
            stop();
            return;
          }
          detach = stop;
          listenerReady.current = true;
          setReady(true);
        },
        () => {
          if (alive.current) {
            listenerReady.current = false;
            setReady(false);
          }
        },
      );
    const version = authEpoch.current;
    void runtime.status().then(
      (a) => {
        if (alive.current && version === authEpoch.current)
          handler.current.accept(a);
      },
      () => {
        if (alive.current && version === authEpoch.current)
          handler.current.accept(unknownAuth);
      },
    );
    return () => {
      alive.current = false;
      listenerReady.current = false;
      detach?.();
      clearTimers();
    };
  }, [runtime]);
  useEffect(() => {
    if (!runtime || auth?.state !== "awaiting-browser" || authBusy) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const version = authEpoch.current;
    const check = async () => {
      const next = await runtime.status().catch(() => unknownAuth);
      if (closed || !alive.current || version !== authEpoch.current) return;
      handler.current.accept(next);
      if (next.state === "awaiting-browser")
        timer = setTimeout(() => void check(), 450);
    };
    timer = setTimeout(() => void check(), 450);
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [runtime, auth?.state, authBusy]);
  function account(action: "begin" | "logout" | "status") {
    if (!runtime || lockAuth.current || !alive.current) return;
    lockAuth.current = true;
    setAuthBusy(true);
    setAuthError(false);
    const version = ++authEpoch.current;
    const previous = authRef.current;
    // On a requested logout immediately hide/clear this profile's material; never treat errors as still signed-in.
    if (action === "logout") {
      acceptAuth({ state: "signed-out", synthetic: true });
    }
    void runtime[action]()
      .then(
        (next) => {
          if (!alive.current || version !== authEpoch.current) return;
          if (
            action === "logout" &&
            (next.state === "signed-in" || next.state === "awaiting-browser")
          ) {
            setAuthError(true);
            acceptAuth(unknownAuth);
          } else acceptAuth(next);
        },
        () => {
          if (alive.current && version === authEpoch.current) {
            setAuthError(true);
            acceptAuth(
              action === "begin" && previous?.state === "signed-out"
                ? previous
                : unknownAuth,
            );
          }
        },
      )
      .finally(() => {
        if (alive.current && version === authEpoch.current) {
          lockAuth.current = false;
          setAuthBusy(false);
        }
      });
  }
  function submit(prompt: string) {
    if (
      !runtime ||
      lockAuth.current ||
      !listenerReady.current ||
      authRef.current?.state !== "signed-in" ||
      active.current ||
      !validPrompt(prompt)
    )
      return false;
    const request = {
      requestId:
        "msg-" +
        [...crypto.getRandomValues(new Uint8Array(16))]
          .map((v) => v.toString(16).padStart(2, "0"))
          .join(""),
      prompt,
    };
    const turn = initialTurn(request);
    active.current = turn;
    stopLock.current = false;
    setTurns((items) => [...items.slice(-15), turn]);
    function interrupted() {
      const current = active.current;
      if (current?.requestId !== request.requestId) return;
      updateTurn({ ...current, state: "interrupted" });
      void runtime?.stop(request.requestId).catch(() => false);
    }
    timeout.current = setTimeout(interrupted, 35000);
    // Command acknowledgement is not a completed stream. Await the numbered terminal packet.
    void runtime.start(request).then(() => {
      if (active.current?.requestId === request.requestId)
        terminalWait.current = setTimeout(interrupted, 700);
    }, interrupted);
    return true;
  }
  function stop() {
    const now = active.current;
    if (!runtime || !now || stopLock.current || now.state === "stopping")
      return;
    stopLock.current = true;
    updateTurn({ ...now, state: "stopping" });
    void runtime
      .stop(now.requestId)
      .catch(() => false)
      .then((accepted) => {
        const latest = active.current;
        if (latest?.requestId !== now.requestId) return;
        stopLock.current = false;
        if (!accepted && latest.state === "stopping")
          updateTurn({
            ...latest,
            state: latest.bytes ? "streaming" : "waiting",
          });
      });
  }
  return {
    auth,
    authBusy,
    authError,
    account,
    ready,
    turns,
    busy: turns.some((x) => isRunning(x.state)),
    submit,
    stop,
    resetStream,
  };
}
