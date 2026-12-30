import { memo, useMemo, useSyncExternalStore } from "react";
import { BrowserSteps } from "../../../src/workspace/BrowserSteps";
import { readBrowserSteps } from "../../../src/workspace/browser-agent";
import { COMPACTING, type Message } from "../../../src/workspace/chat-state";
import { countSteps, type Turn } from "../../../src/workspace/chat-work";
import {
  copyProse,
  parseReply,
  PROTOCOL_FILE,
  RESULTS_FILE,
  visibleProse,
} from "../../../src/workspace/code-agent";
import { Markdown } from "../../../src/workspace/Markdown";
import {
  PlanMoved,
  PlanOffer,
  PlanSteps,
} from "../../../src/workspace/PlanOffer";
import { planOf, type PlanWork } from "../../../src/workspace/plan-steps";
import { signal } from "../../../src/workspace/signals";
import { usePreferences } from "../../../src/workspace/preferences-context";
import { richHtml } from "../../../src/workspace/rich-copy";
import { stepName } from "../../../src/workspace/step-names";
import { Button, CopyButton, Icon } from "../../../src/workspace/ui";
import { WorkLog } from "../../../src/workspace/WorkLog";
import { agent, chats } from "./desk";

const own = new Set([PROTOCOL_FILE, RESULTS_FILE]);

export const UserMessage = memo(function UserMessage({
  message,
}: {
  message: Message;
}) {
  const files = message.files.filter(({ name }) => !own.has(name));
  return (
    <article className="gx-message is-user">
      {files.length > 0 && (
        <ul className="gx-files">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              <Icon
                name={file.mimeType.startsWith("image/") ? "image" : "file"}
              />
              <span>{file.name}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="gx-bubble">{message.text}</div>
    </article>
  );
});

export const Answer = memo(function Answer({
  chatKey,
  turn,
  last,
  work,
  moved,
  onSuggestion,
}: {
  chatKey: string;
  turn: Extract<Turn, { kind: "answer" }>;
  last: boolean;
  work: PlanWork | undefined;
  moved: boolean;
  onSuggestion: (text: string) => void;
}) {
  const { t, explain } = usePreferences();
  const { message, earlier, asked, spent } = turn;
  const working =
    message.status === "waiting" || message.status === "streaming";
  const task = useSyncExternalStore(agent.subscribe, () =>
    last ? agent.get(chatKey) : undefined,
  );
  const prose = useMemo(
    () =>
      working ? visibleProse(message.text) : parseReply(message.text).prose,
    [message.text, working],
  );
  const browsing = useMemo(
    () => !working && readBrowserSteps(message.text).length > 0,
    [message.text, working],
  );
  const steps = useMemo(
    () => countSteps(earlier) + countSteps([message]),
    [earlier, message],
  );
  const inside = browsing && last && task !== undefined;
  const asking = task?.phase === "asking" || task?.phase === "hands";
  const thinking =
    message.step === COMPACTING
      ? t("Compacting the start of the chat", "Сжимаю начало чата")
      : message.step && message.step !== "Generating response"
        ? stepName(message.step, t)
        : t("Thinking", "Думаю");
  const status = asking
    ? t("Waiting for your decision", "Жду вашего решения")
    : working
      ? prose && !message.step
        ? t("Writing the answer", "Пишу ответ")
        : thinking
      : task
        ? t("Working", "Работаю")
        : null;
  return (
    <article className="gx-message is-answer" aria-busy={working}>
      {earlier.length > 0 || browsing || steps > 0 || message.thought ? (
        <WorkLog
          status={status}
          live={working || task !== undefined}
          asking={asking}
          since={working ? asked : null}
          spent={spent}
          steps={steps}
        >
          {earlier.map((item) => (
            <Part key={item.key} message={item} />
          ))}
          {message.thought && <Markdown source={message.thought} />}
          {inside && prose && <Markdown source={prose} />}
          {browsing && <BrowserSteps agent={agent} message={message} />}
        </WorkLog>
      ) : (
        working &&
        (message.status === "waiting" || message.step) && (
          <p className="gx-working">{thinking}</p>
        )
      )}
      {work && (
        <PlanSteps
          source={work.steps}
          done={work.done}
          live={working || task !== undefined}
        />
      )}
      {!inside && prose && (
        <PlanMoved value={moved}>
          <Markdown source={prose} live={working} />
        </PlanMoved>
      )}
      {last && message.status === "done" && planOf(prose).length > 0 && (
        <PlanOffer
          onStart={onSuggestion}
          onChange={(text) => signal("fill", text)}
        />
      )}
      {message.status === "stopped" && (
        <p className="gx-note">{t("Stopped", "Остановлено")}</p>
      )}
      {message.error && (
        <div className="gx-error" role="alert">
          <p>
            {explain({
              code: message.error.code,
              message: message.error.detail,
            })}
          </p>
          {last && (
            <Button icon="retry" onClick={() => chats.retry(chatKey)}>
              {t("Try again", "Повторить")}
            </Button>
          )}
        </div>
      )}
      {!working && !inside && prose && (
        <div className="gx-message-actions">
          <CopyButton
            tip
            value={() => copyProse(prose)}
            rich={() => richHtml(prose)}
          />
        </div>
      )}
      {last && message.status === "done" && message.suggestions.length > 0 && (
        <div className="gx-suggestions">
          {message.suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onSuggestion(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}
    </article>
  );
});

function Part({ message }: { message: Message }) {
  const prose = useMemo(() => parseReply(message.text).prose, [message.text]);
  return (
    <>
      {prose && <Markdown source={prose} />}
      <BrowserSteps agent={agent} message={message} />
    </>
  );
}
