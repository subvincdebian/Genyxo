"use client";
import { useMemo, useState } from "react";
import { groupChatModels } from "@/entities/chat-model";
import type { ChatMessageItem } from "@/features/conversation/model/conversation-store";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceDialog } from "@/shared/ui/workspace";
import styles from "./ChatMessages.module.css";
import { describeModel, useChatModels } from "./ModelPicker";
import { StreamingMessageRenderer } from "./StreamingMessageRenderer";

export function AlternativeDialog({
  message,
  onClose,
  answerWith,
}: {
  message: ChatMessageItem;
  onClose: () => void;
  answerWith: (message: ChatMessageItem, model: string) => Promise<void>;
}) {
  const { t } = useLanguage();
  const models = useChatModels();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    return groupChatModels(
      models.filter(
        (model) =>
          model.mode === "chat" &&
          model.id !== "auto" &&
          model.id !== message.model &&
          (!term || `${model.label} ${model.provider}`.toLowerCase().includes(term)),
      ),
    );
  }, [models, message.model, query]);
  const choose = async (model: string) => {
    setBusy(model);
    setError("");
    try {
      await answerWith(message, model);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("chat.actions.failed", "That didn't work. Try again."));
      setBusy("");
    }
  };
  return (
    <WorkspaceDialog title={t("chat.answer_alternative", "Answer with another model")} onClose={onClose}>
      <p className={styles.note}>{t("chat.alternative.intro", "Ask another model the same question. Both answers stay in this chat.")}</p>
      <input
        className={styles.search}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("chat.models.search", "Search models")}
        aria-label={t("chat.models.search", "Search models")}
      />
      {error && (
        <p className={styles.problem} role="alert">
          {error}
        </p>
      )}
      <div className={styles.models} aria-busy={Boolean(busy)}>
        {groups.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <h3>{group.name}</h3>
            {group.models.map((model) => (
              <button key={model.id} type="button" disabled={Boolean(busy)} data-busy={busy === model.id || undefined} onClick={() => void choose(model.id)}>
                <img src={model.icon} alt="" width={20} height={20} />
                <span>{model.label}</span>
                {busy === model.id ? (
                  <small>{t("chat.alternative.working", "Answering…")}</small>
                ) : model.credits ? (
                  <small>{t("chat.models.price", "{n} cr").replace("{n}", String(model.credits))}</small>
                ) : null}
              </button>
            ))}
          </section>
        ))}
        {!groups.length && <p className={styles.note}>{t("chat.models.none", "No models found")}</p>}
      </div>
    </WorkspaceDialog>
  );
}

export function CompareDialog({ answers, onClose }: { answers: readonly ChatMessageItem[]; onClose: () => void }) {
  const { t } = useLanguage();
  const models = useChatModels();
  const [shown, setShown] = useState<readonly [number, number]>([0, 1]);
  const pick = (side: 0 | 1, value: number) => setShown(side ? [shown[0], value] : [value, shown[1]]);
  const sides = [t("chat.compare.left", "Left answer"), t("chat.compare.right", "Right answer")];
  return (
    <WorkspaceDialog title={t("chat.answer_compare", "Compare answers")} onClose={onClose} wide>
      <div className={styles.compare}>
        {([0, 1] as const).map((side) => (
          <section key={side}>
            <select aria-label={sides[side]} value={shown[side]} onChange={(event) => pick(side, Number(event.target.value))}>
              {answers.map((answer, index) => (
                <option key={answer.id} value={index}>
                  {`${index + 1}. ${answer.model ? describeModel(models, answer.model).label : t("chat.alternative_answer", "Alternative answer")}`}
                </option>
              ))}
            </select>
            <div className={styles.compared} tabIndex={0}>
              <StreamingMessageRenderer content={answers[shown[side]]?.content ?? ""} />
            </div>
          </section>
        ))}
      </div>
    </WorkspaceDialog>
  );
}
