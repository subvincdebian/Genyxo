import { useEffect, useRef, useState } from "react";
import { productionAccount } from "./bridge";
import {
  catalogAllowed,
  canBegin,
  type AccountAction,
  type AccountStatus,
  type Catalog,
  type OfficialDestination,
} from "./contract";

type CatalogView =
  | { state: "off" | "loading" | "unavailable" }
  | { state: "ready"; value: Catalog };
const off: CatalogView = { state: "off" };
export function useAccount(
  enabled: boolean,
  browserSupport: boolean,
  onSessionChange: () => void,
) {
  const [status, setStatus] = useState<AccountStatus | null | undefined>(
    undefined,
  );
  const [catalog, setCatalog] = useState<CatalogView>(off),
    [selection, select] = useState("");
  const [busy, setBusy] = useState(false),
    [accountError, setAccountError] = useState(false);
  const [opening, setOpening] = useState<"account" | "chat" | null>(null),
    [openError, setOpenError] = useState<OfficialDestination | null>(null);
  const current = useRef<AccountStatus | null | undefined>(undefined),
    mounted = useRef(false),
    epoch = useRef(0);
  const accountBusy = useRef(false),
    catalogBusy = useRef(false),
    openBusy = useRef(false);
  const change = useRef(onSessionChange);
  change.current = onSessionChange;
  function apply(next: AccountStatus | null) {
    const previous = current.current;
    current.current = next;
    setStatus(next);
    if (!catalogAllowed(next)) {
      setCatalog(off);
      select("");
    }
    if ((next?.state === "signed-in") !== (previous?.state === "signed-in"))
      change.current();
  }
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (!enabled) return;
    mounted.current = true;
    const n = epoch.current;
    void productionAccount
      .action("status")
      .catch(() => null)
      .then((next) => {
        if (mounted.current && n === epoch.current) applyRef.current(next);
      });
    return () => {
      mounted.current = false;
      epoch.current++;
    };
  }, [enabled]);
  useEffect(() => {
    if (!enabled || busy || status?.state !== "awaiting-browser") return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const n = epoch.current;
    async function refresh() {
      const next = await productionAccount.action("status").catch(() => null);
      if (closed || !mounted.current || n !== epoch.current) return;
      applyRef.current(next);
      if (next?.state === "awaiting-browser")
        timer = setTimeout(() => void refresh(), 650);
    }
    timer = setTimeout(() => void refresh(), 650);
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [enabled, busy, status?.state]);
  useEffect(() => {
    if (!enabled || !catalogAllowed(status) || busy) return;
    let active = true;
    const n = epoch.current;
    catalogBusy.current = true;
    setCatalog({ state: "loading" });
    void productionAccount
      .catalog()
      .then(
        (value) => {
          if (
            active &&
            mounted.current &&
            n === epoch.current &&
            current.current?.state === "signed-in"
          ) {
            setCatalog({ state: "ready", value });
            select((old) =>
              value.models.some((x) => x.id === old) ? old : "",
            );
          }
        },
        () => {
          if (active && mounted.current && n === epoch.current) {
            setCatalog({ state: "unavailable" });
            select("");
          }
        },
      )
      .finally(() => {
        if (active && n === epoch.current) catalogBusy.current = false;
      });
    return () => {
      active = false;
      catalogBusy.current = false;
    };
  }, [enabled, busy, status?.state, status?.canReadCatalog]);
  function account(action: AccountAction) {
    const previous = current.current;
    if (!enabled || accountBusy.current || !mounted.current) return;
    if (action === "begin" && !canBegin(previous)) return;
    if (action === "cancel" && previous?.state !== "awaiting-browser") return;
    if (action === "logout" && previous?.state !== "signed-in") return;
    const n = ++epoch.current;
    accountBusy.current = true;
    setBusy(true);
    setAccountError(false);
    if (action === "logout") apply(null);
    void productionAccount
      .action(action)
      .then(
        (next) => {
          if (!mounted.current || n !== epoch.current) return;
          if (
            (action === "logout" || action === "cancel") &&
            (next?.state === "signed-in" || next?.state === "awaiting-browser")
          ) {
            setAccountError(true);
            apply(null);
          } else apply(next);
        },
        () => {
          if (mounted.current && n === epoch.current) {
            setAccountError(action !== "status" || !!previous);
            apply(action === "begin" ? (previous ?? null) : null);
          }
        },
      )
      .finally(() => {
        if (mounted.current && n === epoch.current) {
          accountBusy.current = false;
          setBusy(false);
        }
      });
  }
  function refreshCatalog() {
    if (
      !enabled ||
      catalogBusy.current ||
      accountBusy.current ||
      !mounted.current ||
      current.current?.state !== "signed-in"
    )
      return;
    const n = epoch.current;
    catalogBusy.current = true;
    setCatalog({ state: "loading" });
    void productionAccount
      .catalog()
      .then(
        (value) => {
          if (
            mounted.current &&
            n === epoch.current &&
            current.current?.state === "signed-in"
          ) {
            setCatalog({ state: "ready", value });
            select((old) =>
              value.models.some((x) => x.id === old) ? old : "",
            );
          }
        },
        () => {
          if (mounted.current && n === epoch.current) {
            setCatalog({ state: "unavailable" });
            select("");
          }
        },
      )
      .finally(() => {
        if (n === epoch.current) catalogBusy.current = false;
      });
  }
  // Base version IPC names the supported OS when the full native-account feature isn't installed.
  const canOpen = enabled && (status?.canOpenWeb ?? browserSupport);
  function open(destination: OfficialDestination) {
    if (!canOpen || openBusy.current || !mounted.current) return;
    openBusy.current = true;
    setOpening(destination);
    setOpenError(null);
    void productionAccount
      .open(destination)
      .catch(() => {
        if (mounted.current) setOpenError(destination);
      })
      .finally(() => {
        if (mounted.current) {
          openBusy.current = false;
          setOpening(null);
        }
      });
  }
  const model =
    catalog.state === "ready" && status?.state === "signed-in"
      ? catalog.value.models.find((x) => x.id === selection)
      : undefined;
  return {
    status,
    busy,
    accountError,
    account,
    catalog,
    selection,
    select,
    model,
    refreshCatalog,
    canOpen,
    open,
    opening,
    openError,
  };
}
