"use client";
import { memo, useSyncExternalStore } from "react";
import { useLanguage } from "@/shared/i18n";
import { messageList, type MessageRow } from "../model/message-list";
import { UserMessage } from "./UserMessage";

const EMPTY = { rows: [] as readonly MessageRow[], history: "start" as const };

/**
 * A row whose content the chat controller still builds (assistant answers,
 * task runs). React owns the element and its place in the list; it renders
 * no children, so it never touches what the controller puts inside.
 */
const ControllerMessage = memo(function ControllerMessage({ rowKey }: { rowKey: string }) {
  return (
    <div
      ref={(element) => {
        messageList.register(rowKey, element);
        return () => messageList.register(rowKey, null);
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
  const { rows, history } = useSyncExternalStore(messageList.subscribe, messageList.getSnapshot, () => EMPTY);
  return (
    <>
      <div className="gx-history-more" role="status" aria-live="polite" data-state={history}>
        {history === "loading" ? t("chat.loading_earlier", "Loading earlier messages…") : null}
      </div>
      {rows.map((row) =>
        row.kind === "user" ? <UserMessage key={row.key} row={row} /> : <ControllerMessage key={row.key} rowKey={row.key} />,
      )}
    </>
  );
}
