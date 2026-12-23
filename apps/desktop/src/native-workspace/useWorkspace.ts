import { useEffect, useRef, useState } from "react";
import { nativeWorkspace } from "./bridge";
import {
  applyEvent,
  buildRequest,
  canBegin,
  canStop,
  canSubmit,
  initialTurn,
  running,
  unavailable,
  validPrompt,
  type Account,
  type AccountAction,
  type Catalog,
  type ChatEvent,
  type History,
  type Model,
  type Turn,
} from "./contracts";

export type Load<T> =
  { phase: "off" | "waiting" | "error" } | { phase: "ready"; data: T };
const off = { phase: "off" } as const;
type Timer = ReturnType<typeof setTimeout>;
export function useWorkspace(clearScene: () => void) {
  const [account, setAccount] = useState<Account>(unavailable),
    [accountBusy, setBusy] = useState(false),
    [connected, setConnected] = useState<boolean | null>(null),
    [accountError, setAccountError] = useState(false);
  const [catalog, setCatalog] = useState<Load<Catalog>>(off),
    [history, setHistory] = useState<Load<History>>(off),
    [selection, choose] = useState("");
  const [turns, setTurns] = useState<readonly Turn[]>([]),
    [listening, setListening] = useState(false),
    [stopError, setStopError] = useState(false);
  const alive = useRef(false),
    accountRef = useRef<Account>(unavailable),
    catalogRef = useRef<Catalog | null>(null),
    latest = useRef<Turn | null>(null);
  const authSerial = useRef(0),
    generation = useRef(0),
    catalogSerial = useRef(0),
    historySerial = useRef(0),
    authLock = useRef(false),
    stopLock = useRef(false),
    listener = useRef(false);
  const terminalTimer = useRef<Timer | undefined>(undefined);
  const clearSceneRef = useRef(clearScene);
  clearSceneRef.current = clearScene;

  function clearTurns() {
    clearTimeout(terminalTimer.current);
    latest.current = null;
    setTurns([]);
    setStopError(false);
    stopLock.current = false;
  }
  function restoreTurns(next: readonly Turn[]) {
    if (
      !alive.current ||
      latest.current ||
      next.some(running) ||
      (next.length > 0 && !accountRef.current.canChat)
    )
      return false;
    clearTimeout(terminalTimer.current);
    setTurns(next);
    setStopError(false);
    stopLock.current = false;
    return true;
  }
  function synchronize(next: Account | null) {
    const prior = accountRef.current,
      current = next ?? unavailable;
    accountRef.current = current;
    setAccount(current);
    setConnected(!!next);
    const accountBoundary =
      (prior.state === "signed-in") !== (current.state === "signed-in");
    if (accountBoundary) {
      generation.current++;
      catalogRef.current = null;
      setCatalog(off);
      setHistory(off);
      choose("");
    }
    if (accountBoundary || (prior.canChat && !current.canChat)) {
      clearTurns();
      clearSceneRef.current();
    }
    if (!current.canReadCatalog) {
      catalogRef.current = null;
      catalogSerial.current++;
      setCatalog(off);
      choose("");
    }
    if (!current.canReadHistory) {
      historySerial.current++;
      setHistory(off);
    }
  }
  function readAccount(action: AccountAction) {
    if (!alive.current || authLock.current) return;
    const before = accountRef.current;
    if (action === "begin" && !canBegin(before)) return;
    if (action === "cancel" && before.state !== "awaiting-browser") return;
    if (action === "logout" && before.state !== "signed-in") return;
    const serial = ++authSerial.current;
    authLock.current = true;
    setBusy(true);
    setAccountError(false);
    if (action === "logout") synchronize(null);
    void nativeWorkspace
      .account(action)
      .then(
        (next) => {
          if (!alive.current || serial !== authSerial.current) return;
          if (
            (action === "logout" || action === "cancel") &&
            (next?.state === "signed-in" || next?.state === "awaiting-browser")
          ) {
            setAccountError(true);
            synchronize(null);
          } else synchronize(next);
        },
        () => {
          if (!alive.current || serial !== authSerial.current) return;
          setAccountError(
            action !== "status" || before.state !== "unavailable",
          );
          synchronize(action === "begin" ? before : null);
        },
      )
      .finally(() => {
        if (alive.current && serial === authSerial.current) {
          authLock.current = false;
          setBusy(false);
        }
      });
  }
  const auth = useRef(readAccount);
  auth.current = readAccount;
  useEffect(() => {
    alive.current = true;
    auth.current("status");
    const check = () => {
      if (accountRef.current.state === "signed-in") auth.current("status");
    };
    window.addEventListener("focus", check);
    return () => {
      alive.current = false;
      authSerial.current++;
      authLock.current = false;
      clearTimeout(terminalTimer.current);
      window.removeEventListener("focus", check);
    };
  }, []);
  useEffect(() => {
    if (account.state !== "awaiting-browser" || accountBusy) return;
    const t = setTimeout(() => auth.current("status"), 650);
    return () => clearTimeout(t);
  }, [account.state, accountBusy]);

  function loadCatalog() {
    if (
      !alive.current ||
      accountRef.current.state !== "signed-in" ||
      !accountRef.current.canReadCatalog
    )
      return;
    const rev = ++catalogSerial.current,
      scope = generation.current;
    const current = () =>
      alive.current &&
      rev === catalogSerial.current &&
      scope === generation.current &&
      accountRef.current.canReadCatalog;
    catalogRef.current = null;
    setCatalog({ phase: "waiting" });
    void nativeWorkspace.catalog().then(
      (data) => {
        if (!current()) return;
        catalogRef.current = data;
        setCatalog({ phase: "ready", data });
        choose((old) => (data.models.some((m) => m.id === old) ? old : ""));
      },
      () => {
        if (current()) {
          setCatalog({ phase: "error" });
          choose("");
        }
      },
    );
  }
  function loadHistory() {
    if (
      !alive.current ||
      accountRef.current.state !== "signed-in" ||
      !accountRef.current.canReadHistory
    )
      return;
    const rev = ++historySerial.current,
      scope = generation.current;
    const current = () =>
      alive.current &&
      rev === historySerial.current &&
      scope === generation.current &&
      accountRef.current.canReadHistory;
    setHistory({ phase: "waiting" });
    void nativeWorkspace.history().then(
      (data) => {
        if (current()) setHistory({ phase: "ready", data });
      },
      () => {
        if (current()) setHistory({ phase: "error" });
      },
    );
  }
  const initialLoad = useRef({ loadCatalog, loadHistory });
  initialLoad.current = { loadCatalog, loadHistory };
  useEffect(() => {
    if (account.state === "signed-in" && account.canReadCatalog)
      initialLoad.current.loadCatalog();
  }, [account.state, account.canReadCatalog]);
  useEffect(() => {
    if (account.state === "signed-in" && account.canReadHistory)
      initialLoad.current.loadHistory();
  }, [account.state, account.canReadHistory]);

  function update(next: Turn) {
    if (
      !alive.current ||
      latest.current?.request.clientRequestId !== next.request.clientRequestId
    )
      return;
    const held = running(next);
    latest.current = held ? next : null;
    if (!held) {
      clearTimeout(terminalTimer.current);
      stopLock.current = false;
      setStopError(false);
    }
    setTurns((items) =>
      items.map((x) =>
        x.request.clientRequestId === next.request.clientRequestId ? next : x,
      ),
    );
  }
  const handle = useRef<(e: ChatEvent) => void>(() => {});
  handle.current = (e) => {
    const old = latest.current;
    if (!old) return;
    const next = applyEvent(old, e);
    if (next !== old) update(next);
  };
  const verified = canSubmit(
    account,
    catalog.phase === "ready" ? catalog.data : null,
  );
  useEffect(() => {
    if (!verified) {
      listener.current = false;
      setListening(false);
      return;
    }
    let disposed = false,
      unlisten: (() => void) | undefined;
    void nativeWorkspace
      .listen((e) => handle.current(e))
      .then(
        (fn) => {
          if (disposed) {
            fn();
            return;
          }
          unlisten = fn;
          listener.current = true;
          setListening(true);
        },
        () => {
          if (!disposed) {
            listener.current = false;
            setListening(false);
          }
        },
      );
    return () => {
      disposed = true;
      listener.current = false;
      unlisten?.();
    };
  }, [verified]);
  function submit(prompt: string, model: Model) {
    const current = catalogRef.current;
    if (
      !alive.current ||
      latest.current ||
      !current ||
      !listener.current ||
      !validPrompt(prompt) ||
      !canSubmit(accountRef.current, current)
    )
      return false;
    const canonical = current.models.find(
      (m) => m.id === model.id && m.creditCost === 0,
    );
    if (!canonical) return false;
    const request = buildRequest(prompt, canonical, crypto.randomUUID());
    if (!request) return false;
    const initial = initialTurn(request),
      scope = generation.current;
    latest.current = initial;
    setTurns((items) => [...items.slice(-23), initial]);
    const unknown = () => {
      const active = latest.current;
      if (
        alive.current &&
        generation.current === scope &&
        active?.request.clientRequestId === request.clientRequestId
      )
        update({ ...active, state: "unknown" });
    };
    terminalTimer.current = setTimeout(unknown, 125_000);
    void nativeWorkspace.start(request).catch(unknown);
    return true;
  }
  function stop() {
    const old = latest.current;
    if (
      !old ||
      stopLock.current ||
      old.state === "stopping" ||
      !canStop(accountRef.current, catalogRef.current)
    )
      return;
    stopLock.current = true;
    setStopError(false);
    update({ ...old, state: "stopping" });
    void nativeWorkspace
      .stop(old.request.clientRequestId)
      .catch(() => false)
      .then((ok) => {
        const active = latest.current;
        stopLock.current = false;
        if (
          !active ||
          active.request.clientRequestId !== old.request.clientRequestId ||
          ok
        )
          return;
        setStopError(true);
        update({ ...active, state: active.answer ? "streaming" : "sending" });
      });
  }
  const model =
    catalog.phase === "ready"
      ? catalog.data.models.find((m) => m.id === selection)
      : undefined;
  return {
    account,
    connected,
    accountBusy,
    accountError,
    auth: readAccount,
    catalog,
    history,
    loadCatalog,
    loadHistory,
    model,
    choose,
    verified,
    listening,
    turns,
    submit,
    stop,
    stopError,
    clearTurns,
    restoreTurns,
    active: turns.find(running),
    stopSupported: canStop(
      account,
      catalog.phase === "ready" ? catalog.data : null,
    ),
  };
}
