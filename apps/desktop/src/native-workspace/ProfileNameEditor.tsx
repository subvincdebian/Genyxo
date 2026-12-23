import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Text } from "../p02/preferences";
import {
  normalizeDisplayName,
  type AccountProfile,
  type NameAccess,
  type NameWriteResult,
} from "./account-data";
import { nativeWorkspace } from "./bridge";

type Access = NameAccess | { state: "checking" | "unavailable" };
type Outcome = NameWriteResult["state"] | "none" | "saved" | "unchanged";

export function ProfileNameEditor({
  profile,
  t,
}: {
  profile: AccountProfile;
  t: Text;
}) {
  const [access, setAccess] = useState<Access>({ state: "checking" });
  const [current, setCurrent] = useState(profile.name);
  const [draft, setDraft] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>("none");
  const [busy, setBusy] = useState(false);
  const serial = useRef(0),
    operation = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null);
  function load() {
    if (operation.current) return;
    const id = ++serial.current;
    setAccess({ state: "checking" });
    void nativeWorkspace.nameState().then(
      (result) => {
        if (serial.current !== id) return;
        setAccess(result);
        if (result.state === "editable") {
          setCurrent(result.data.expectedName?.trim() || null);
          setOutcome("none");
        }
      },
      () => {
        if (serial.current === id) setAccess({ state: "unavailable" });
      },
    );
  }
  useEffect(() => {
    load();
    return () => {
      serial.current++;
    };
  }, []);

  const valid = draft === null ? null : normalizeDisplayName(draft);
  function closeEditor() {
    setDraft(null);
    requestAnimationFrame(() => editButton.current?.focus());
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      operation.current ||
      access.state !== "editable" ||
      !valid ||
      valid === access.data.expectedName ||
      outcome === "conflict" ||
      outcome === "uncertain" ||
      outcome === "consentRequired" ||
      outcome === "invalid"
    )
      return;
    const id = ++serial.current;
    operation.current = true;
    setBusy(true);
    try {
      const result = await nativeWorkspace.saveName(
        valid,
        access.data.expectedName,
      );
      if (serial.current !== id) return;
      if (result.state === "confirmed") {
        const { name, status } = result.data;
        setCurrent(name);
        setAccess({
          state: "editable",
          data: { version: 1, expectedName: name },
        });
        setOutcome(status);
        closeEditor();
      } else {
        setOutcome(result.state);
        if (result.state === "consentRequired")
          setAccess({ state: "consentRequired" });
      }
    } catch {
      if (serial.current === id) setOutcome("uncertain");
    } finally {
      if (serial.current === id) {
        operation.current = false;
        setBusy(false);
      }
    }
  }
  const readonly = access.state !== "editable";
  const failure = outcome === "conflict" || outcome === "uncertain";
  return (
    <>
      <dl className="native-account-data-dl">
        <div>
          <dt>{t("Display name", "Имя")}</dt>
          <dd dir="auto">{current ?? t("Not set", "Не указано")}</dd>
        </div>
        <div>
          <dt>{t("Email address", "Эл. почта")}</dt>
          <dd dir="auto">{profile.email ?? t("Not set", "Не указано")}</dd>
        </div>
      </dl>
      {draft === null && !readonly && (
        <button
          type="button"
          ref={editButton}
          className="native-secondary"
          onClick={() => {
            setDraft(current ?? "");
            setOutcome("none");
            requestAnimationFrame(() => input.current?.focus());
          }}
        >
          {t("Edit display name", "Изменить имя")}
        </button>
      )}
      {readonly && (
        <p className="muted" role="status">
          {access.state === "checking"
            ? t(
                "Checking display-name permission…",
                "Проверяем право на изменение имени…",
              )
            : access.state === "consentRequired"
              ? t(
                  "To edit your name, sign out, sign in again, and select permission to change your display name.",
                  "Чтобы изменить имя, выйдите и войдите снова, выбрав разрешение на изменение имени.",
                )
              : access.state === "notEditable"
                ? t(
                    "This display name cannot be edited in Desktop. The current profile is unchanged.",
                    "Это имя нельзя изменить в Desktop. Текущий профиль не изменён.",
                  )
                : t(
                    "Display-name editing is unavailable.",
                    "Изменение имени недоступно.",
                  )}
        </p>
      )}
      {draft !== null && (
        <form className="native-name-editor" onSubmit={save}>
          <label>
            {t("New display name", "Новое имя")}
            <input
              ref={input}
              autoComplete="off"
              dir="auto"
              maxLength={120}
              value={draft}
              onChange={(e) => {
                setDraft(e.currentTarget.value);
                if (outcome === "invalid") setOutcome("none");
              }}
              disabled={busy}
            />
          </label>
          {!valid && (
            <p className="muted">
              {t(
                "Enter 2 to 50 characters, without formatting or HTML brackets.",
                "Введите от 2 до 50 символов без управляющих знаков и угловых скобок.",
              )}
            </p>
          )}
          <div className="native-button-row">
            <button
              type="submit"
              className="native-primary"
              disabled={
                readonly ||
                busy ||
                !valid ||
                failure ||
                outcome === "invalid" ||
                (access.state === "editable" &&
                  access.data.expectedName === valid)
              }
            >
              {busy
                ? t("Saving…", "Сохраняем…")
                : t("Save display name", "Сохранить имя")}
            </button>
            <button
              type="button"
              className="native-secondary"
              disabled={busy}
              onClick={closeEditor}
            >
              {t("Cancel", "Отмена")}
            </button>
            {(failure || access.state === "unavailable") && (
              <button
                type="button"
                className="native-secondary"
                disabled={busy || access.state === "checking"}
                onClick={load}
              >
                {t("Reload current name", "Загрузить текущее имя")}
              </button>
            )}
          </div>
        </form>
      )}
      {outcome !== "none" && (
        <p role="status" className="muted">
          {outcome === "saved"
            ? t("Display name saved.", "Имя сохранено.")
            : outcome === "unchanged"
              ? t(
                  "The display name was already up to date.",
                  "Это имя уже было сохранено.",
                )
              : outcome === "conflict"
                ? t(
                    "Your account name changed elsewhere. Reload the current name and review your draft before saving.",
                    "Имя аккаунта изменилось в другом окне. Загрузите текущее имя и проверьте черновик перед сохранением.",
                  )
                : outcome === "uncertain"
                  ? t(
                      "The save wasn’t confirmed. Reload the current name; your draft was kept and nothing was retried.",
                      "Сохранение не подтверждено. Загрузите текущее имя: черновик сохранён в этом окне, повторной отправки не было.",
                    )
                  : outcome === "invalid"
                    ? t(
                        "This name was not accepted. Update the draft before saving.",
                        "Имя не принято. Исправьте черновик перед сохранением.",
                      )
                    : outcome === "consentRequired"
                      ? t(
                          "No changes were made without your permission.",
                          "Без разрешения имя не изменялось.",
                        )
                      : ""}
        </p>
      )}
    </>
  );
}
