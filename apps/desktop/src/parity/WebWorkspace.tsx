import { useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Icon } from "../p02/controls";
import type { Text } from "../p02/preferences";

type LaunchResult = "app-window" | "browser";
export const webDestinations = [
  "chat",
  "scheduled",
  "library",
  "plugins",
  "agents",
  "account",
] as const;
export type WebDestination = (typeof webDestinations)[number];
export function readLaunchResult(raw: unknown): LaunchResult | null {
  return raw === "app-window" || raw === "browser" ? raw : null;
}
export function useWebWorkspace(available: boolean) {
  const lock = useRef(false);
  const [state, display] = useState<
    "idle" | "opening" | "failed" | LaunchResult
  >("idle");
  function open(destination: WebDestination = "chat") {
    if (
      !available ||
      lock.current ||
      !isTauri() ||
      !webDestinations.includes(destination)
    )
      return;
    lock.current = true;
    display("opening");
    // Fixed native command. No URLs, user profile, login data or web cookies cross IPC.
    void invoke<unknown>(
      "desktop_open_web_workspace",
      destination === "chat" ? undefined : { destination },
    )
      .then(
        (raw) => display(readLaunchResult(raw) ?? "failed"),
        () => display("failed"),
      )
      .finally(() => {
        lock.current = false;
      });
  }
  return { available, state, open };
}
export type WebWorkspace = ReturnType<typeof useWebWorkspace>;
export function WebWorkspaceButton({
  workspace,
  t,
  label,
  primary = false,
}: {
  workspace: WebWorkspace;
  t: Text;
  label?: string;
  primary?: boolean;
}) {
  if (!workspace.available) return null;
  return (
    <button
      type="button"
      className={primary ? "web-entry web-entry-primary" : "web-entry"}
      onClick={() => workspace.open()}
      disabled={workspace.state === "opening"}
    >
      <Icon name="external" />
      <span>{label ?? t("Open Genyxo Web", "Открыть Genyxo Web")}</span>
    </button>
  );
}
export function WebWorkspaceStatus({
  workspace,
  t,
}: {
  workspace: WebWorkspace;
  t: Text;
}) {
  if (workspace.state === "idle") return null;
  const status = {
    opening: t("Opening your browser…", "Открываем браузер…"),
    "app-window": t(
      "Genyxo Web opened in a browser app window.",
      "Genyxo Web открыт в отдельном окне браузера.",
    ),
    browser: t(
      "Genyxo Web opened in your default browser.",
      "Genyxo Web открыт в основном браузере.",
    ),
    failed: t(
      "The web workspace didn’t open. Try again or open the chat in your browser.",
      "Не удалось открыть веб-пространство. Повторите или откройте чат в браузере.",
    ),
  }[workspace.state];
  return (
    <p
      className="web-open-status"
      role={workspace.state === "failed" ? "alert" : "status"}
    >
      {status}
    </p>
  );
}
