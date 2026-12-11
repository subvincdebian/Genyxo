"use client";
import { memo, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { useLanguage } from "@/shared/i18n";
import { messageList, type MessageRow } from "../model/message-list";
import { AssistantMessage } from "./AssistantMessage";
import { UserMessage } from "./UserMessage";

const EMPTY = { rows: [] as readonly MessageRow[], history: "start" as const, latestKey: null, epoch: -1 };

/**
 * A row whose content the chat controller still builds (task runs). React owns the element and its place in the list; it renders
 * no children, so it never touches what the controller puts inside.
 */
const ControllerMessage = memo(function ControllerMessage({ rowKey }: { rowKey: string }) {
  return (
    <div
      ref={(element) => {
        if (!element) return;
        messageList.register(rowKey, element);
        return () => messageList.unregister(rowKey, element);
      }}
    />
  );
});

/**
 * The open chat's messages, rendered straight into #chatBox. The first child
 * marks the top of the loaded history; the controller watches it to fetch
 * older pages and React shows its loading state.
 */
export function MessageList() {
  const { t } = useLanguage();
  const { rows, history, latestKey, epoch } = useSyncExternalStore(messageList.subscribe, messageList.getSnapshot, () => EMPTY);
  // Tells the controller which state is on screen (see messageList.committable).
  useLayoutEffect(() => messageList.committed(epoch), [epoch]);
  // Answers sharing an original (the original and its alternatives) can be compared.
  const groups = useMemo(() => {
    const sizes = new Map<string, number>();
    for (const row of rows)
      if (row.kind === "assistant") {
        const group = row.alternativeTo || row.messageId;
        if (group) sizes.set(group, (sizes.get(group) || 0) + 1);
      }
    return sizes;
  }, [rows]);
  return (
    <>
      <div className="gx-history-more" role="status" aria-live="polite" data-state={history}>
        {history === "loading" ? t("chat.loading_earlier", "Loading earlier messages…") : null}
      </div>
      {rows.map((row) => {
        if (row.kind === "user") return <UserMessage key={row.key} row={row} />;
        if (row.kind === "assistant") {
          const group = row.alternativeTo || row.messageId;
          return <AssistantMessage key={row.key} row={row} latest={row.key === latestKey} canCompare={Boolean(group) && (groups.get(group!) || 0) > 1} />;
        }
        return <ControllerMessage key={row.key} rowKey={row.key} />;
      })}
    </>
  );
}
