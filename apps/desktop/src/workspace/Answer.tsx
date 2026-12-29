import { memo, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { ActionRow } from "./AgentSteps";
import { useWorkspace } from "./app-context";
import { useChatActions } from "./chat-actions";
import { COMPACTING, type Message } from "./chat-state";
import { workSteps } from "./chat-summary";
import { countSteps, sameMessages } from "./chat-work";
import { stepName } from "./step-names";
import {
  needsApproval,
  parseReply,
  PROTOCOL_FILE,
  RESULTS_FILE,
  copyProse,
  visibleProse,
} from "./code-agent";
import type { CodeProject } from "./code-api";
import { targetOf } from "./code-folders";
import { stepKey, type Step } from "./code-store";
import type { Rating } from "./contracts";
import { Markdown } from "./Markdown";
import { richHtml } from "./rich-copy";
import { Moment } from "./Moment";
import { useOwn } from "./own-settings";
import { usePreferences } from "./preferences-context";
import { onReading, readAloud, readingNow, stopReading } from "./read-aloud";
import { signal } from "./signals";
import { plain } from "./speech";
import { Button, CopyButton, Icon, IconButton, useFeedback } from "./ui";
import { WorkLog } from "./WorkLog";

export const UserMessage = memo(function UserMessage({
  message,
}: {
  message: Message;
}) {
  const files = message.files.filter(
    (file) => file.name !== RESULTS_FILE && file.name !== PROTOCOL_FILE,
  );
  return (
    <article className="gx-message is-user" data-message={message.id}>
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
      <div className="gx-message-actions">
        <CopyButton value={() => message.text} />
        {message.at && <Moment at={message.at} />}
      </div>
    </article>
  );
});

const chapterOf = (prose: string) => {
  const heading = /^#{1,4}\s+(.+)$/m.exec(prose)?.[1];
  const line = plain(heading ?? prose);
  const sentence = /^.*?[.!?…:](?=\s|$)/.exec(line)?.[0] ?? line;
  const short = sentence.replace(/[.:…]$/, "");
  return short.length > 60 ? `${short.slice(0, 59).trimEnd()}…` : short;
};

function AnswerActions({
  chatKey,
  message,
  prose,
  last,
  side,
  chapter,
  rating,
  onAgain,
}: {
  chatKey: string;
  message: Message;
  prose: string;
  last: boolean;
  side: boolean;
  chapter: boolean;
  rating: Rating | null;
  onAgain: () => void;
}) {
  const { t } = usePreferences();
  const { chats, conversations, markMessage, models } = useWorkspace();
  const { report } = useFeedback();
  const { fork } = useChatActions();
  const reading = useSyncExternalStore(onReading, readingNow);
  const mine = reading?.key === message.key ? reading.phase : null;
  const label = models?.items.find((item) => item.id === message.model)?.label;
  const { id } = message;
  const rate = (value: Rating) =>
    id && markMessage(chatKey, id, { rating: rating === value ? null : value });
  const forkLabel = t("Fork from here", "Новая ветка отсюда");
  const forkHint = t(
    "Starts a new chat from this point. This one stays as it is.",
    "Начнёт новый чат с этого места. Этот останется как есть.",
  );
  const readLabel = mine
    ? t("Stop reading", "Остановить чтение")
    : t("Read aloud", "Прочитать вслух");
  const pinLabel = chapter
    ? t("Unpin chapter", "Открепить главу")
    : t("Pin as a chapter", "Закрепить главу");
  const askLabel = t("Ask in side chat", "Спросить в боковом чате");
  const goodLabel = t("Good answer", "Хороший ответ");
  const badLabel = t("Bad answer", "Плохой ответ");
  const againLabel = t("Ask again", "Спросить ещё раз");
  return (
    <div className="gx-message-actions">
      {prose && (
        <>
          <CopyButton
            tip
            value={() => copyProse(prose)}
            rich={() => richHtml(prose)}
          />
          <IconButton
            icon="fork"
            label={forkLabel}
            tip={`${forkLabel}\n${forkHint}`}
            aria-description={forkHint}
            disabled={!id}
            onClick={() => {
              const chat = chats.get(chatKey);
              if (!id || !chat?.conversationId) return;
              void fork(
                {
                  id: chat.conversationId,
                  title:
                    conversations?.find(
                      (item) => item.id === chat.conversationId,
                    )?.title || chat.title,
                  projectId: chat.projectId,
                },
                id,
              );
            }}
          />
          {!side && (
            <IconButton
              icon="bookmark"
              label={pinLabel}
              tip={pinLabel}
              aria-pressed={chapter}
              disabled={!id}
              onClick={() =>
                id &&
                markMessage(chatKey, id, {
                  chapter: chapter
                    ? null
                    : chapterOf(prose) || t("Chapter", "Глава"),
                })
              }
            />
          )}
          <IconButton
            icon={mine ? "stop" : "sound"}
            label={readLabel}
            tip={readLabel}
            aria-pressed={mine !== null}
            data-loading={mine === "loading" || undefined}
            onClick={() =>
              mine ? stopReading() : void readAloud(message.key, prose, report)
            }
          />
          {!side && (
            <IconButton
              icon="aside"
              label={askLabel}
              tip={askLabel}
              onClick={() => signal("ask", prose)}
            />
          )}
          <IconButton
            icon="like"
            label={goodLabel}
            tip={goodLabel}
            aria-pressed={rating === "up"}
            disabled={!id}
            onClick={() => rate("up")}
          />
          <IconButton
            icon="dislike"
            label={badLabel}
            tip={badLabel}
            aria-pressed={rating === "down"}
            disabled={!id}
            onClick={() => rate("down")}
          />
        </>
      )}
      {last && !message.error && (
        <IconButton
          icon="retry"
          label={againLabel}
          tip={againLabel}
          onClick={onAgain}
        />
      )}
      {message.at && <Moment at={message.at} />}
      {label && <span>{label}</span>}
    </div>
  );
}

function Actions({
  chatKey,
  message,
  project,
  parts,
  steps,
  open,
}: {
  chatKey: string;
  message: Message;
  project: CodeProject | null;
  parts: readonly CodeProject[];
  steps: Readonly<Record<string, Step>>;
  open: boolean;
}) {
  const { actions } = useMemo(() => parseReply(message.text), [message.text]);
  if (!actions.length) return null;
  return (
    <div className="gx-steps">
      {actions.map((action, index) => {
        const id = stepKey(message, index);
        return (
          <ActionRow
            key={id}
            id={id}
            chatKey={chatKey}
            project={project}
            parts={parts}
            action={action}
            index={index}
            step={steps[id]}
            open={open}
          />
        );
      })}
    </div>
  );
}

function WorkPart({
  message,
  children,
}: {
  message: Message;
  children: ReactNode;
}) {
  const { prose } = useMemo(() => parseReply(message.text), [message.text]);
  return (
    <>
      <Thinking message={message} />
      {prose && <Markdown source={prose} />}
      {children}
    </>
  );
}

function Thinking({ message }: { message: Message }) {
  const { t } = usePreferences();
  const done = workSteps(message);
  return (
    <>
      {message.thought && (
        <div className="gx-thought">
          <Markdown
            source={message.thought}
            live={
              message.status === "waiting" || message.status === "streaming"
            }
          />
        </div>
      )}
      {done.length > 0 && (
        <ul className="gx-work-steps">
          {done.map((step) => (
            <li key={step}>
              <Icon name={step === message.step ? "clock" : "check"} />
              {stepName(step, t)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export const Answer = memo(
  function Answer({
    chatKey,
    message,
    earlier,
    asked,
    spent,
    last,
    side,
    project,
    parts,
    steps,
    chapter,
    rating,
    onRetry,
    onAgain,
    onSuggestion,
  }: {
    chatKey: string;
    message: Message;
    earlier: readonly Message[];
    asked: string | null;
    spent: number;
    last: boolean;
    side: boolean;
    project: CodeProject | null;
    parts: readonly CodeProject[];
    steps: Readonly<Record<string, Step>>;
    chapter: boolean;
    rating: Rating | null;
    onRetry: () => void;
    onAgain: () => void;
    onSuggestion: (text: string) => void;
  }) {
    const { t, explain } = usePreferences();
    const { suggest } = useOwn();
    const working =
      message.status === "waiting" || message.status === "streaming";
    const reply = useMemo(() => parseReply(message.text), [message.text]);
    const count = useMemo(
      () => countSteps(earlier) + countSteps([message]),
      [earlier, message],
    );
    const prose = working ? visibleProse(message.text) : reply.prose;
    const acting =
      working && /`{3}genyxo-action(?!\n\{"id":)/.test(message.text);
    const acts = !working && reply.actions.length > 0;
    const open = last && message.status === "done";
    const states = acts
      ? reply.actions.map((_, index) => steps[stepKey(message, index)]?.state)
      : [];
    const waiting =
      open && acts
        ? reply.actions.filter(
            (action, index) =>
              (states[index] ?? "waiting") === "waiting" &&
              needsApproval(
                action,
                project ? targetOf(project, parts, action).mode : "ask",
              ),
          ).length > 0
        : false;
    const running = reply.actions.find(
      (_, index) => states[index] === "running",
    );
    const live = working || (open && acts);
    const inside = acts && last;
    const current =
      message.step === COMPACTING
        ? t("Compacting the start of the chat", "Сжимаю начало чата")
        : message.step && message.step !== "Generating response"
          ? stepName(message.step, t)
          : t("Thinking", "Думаю");
    const status = waiting
      ? t("Waiting for your decision", "Жду вашего решения")
      : acting
        ? t("Preparing an action", "Готовлю действие")
        : working
          ? message.status === "waiting" || message.step || !prose
            ? current
            : t("Writing the answer", "Пишу ответ")
          : running
            ? t("Working", "Работаю")
            : null;
    const hasLog =
      earlier.length > 0 || acts || count > 0 || message.thought !== "";
    return (
      <article
        className="gx-message is-answer"
        aria-busy={working}
        data-message={message.id}
      >
        {earlier.map((item) => (
          <i key={item.key} className="gx-anchor" data-message={item.id} />
        ))}
        {hasLog ? (
          <WorkLog
            status={status}
            live={live}
            asking={waiting}
            since={working ? asked : null}
            spent={spent}
            steps={count}
          >
            {earlier.map((item) => (
              <WorkPart key={item.key} message={item}>
                <Actions
                  chatKey={chatKey}
                  message={item}
                  project={project}
                  parts={parts}
                  steps={steps}
                  open={false}
                />
              </WorkPart>
            ))}
            <Thinking message={message} />
            {inside && prose && <Markdown source={prose} />}
            {acts && (
              <Actions
                chatKey={chatKey}
                message={message}
                project={project}
                parts={parts}
                steps={steps}
                open={open}
              />
            )}
          </WorkLog>
        ) : (
          working &&
          (message.status === "waiting" || message.step) && (
            <p className="gx-working">{current}</p>
          )
        )}
        {!inside && prose && <Markdown source={prose} live={working} />}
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
              <Button icon="retry" onClick={onRetry}>
                {t("Try again", "Повторить")}
              </Button>
            )}
          </div>
        )}
        {!working && !inside && (prose || message.status === "stopped") && (
          <AnswerActions
            chatKey={chatKey}
            message={message}
            prose={prose}
            last={last}
            side={side}
            chapter={chapter}
            rating={rating}
            onAgain={onAgain}
          />
        )}
        {last &&
          message.status === "done" &&
          suggest &&
          message.suggestions.length > 0 && (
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
  },
  ({ earlier: before, ...left }, { earlier: after, ...right }) =>
    sameMessages(before, after) &&
    (Object.keys(right) as (keyof typeof right)[]).every((key) =>
      Object.is(left[key], right[key]),
    ),
);
