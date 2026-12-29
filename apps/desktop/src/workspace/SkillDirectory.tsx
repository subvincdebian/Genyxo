import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import {
  readFailure,
  skillBody,
  skillQuery,
  type CatalogSkill,
  type InstalledSkill,
  type SkillChoice,
  type SkillDetail,
  type SkillView,
} from "./contracts";
import { openExternal } from "./Markdown";
import { SectionTitle } from "./plugin-tools";
import { usePreferences } from "./preferences-context";
import { RemoteProblem } from "./RemoteProblem";
import {
  Button,
  Dialog,
  Empty,
  Icon,
  Loading,
  Menu,
  Problem,
  SearchField,
  Switch,
  useFeedback,
} from "./ui";
import type { usePins } from "./use-pins";
import { useRemote } from "./use-remote";

const SITE = "https://genyxo.com/plugins?tab=skills";
export type SkillTarget = Readonly<{ id: string; name: string }>;

function useSkillText() {
  const { t, explain, locale } = usePreferences();
  return {
    problem: (error: unknown) => {
      const { code, detail } = readFailure(error);
      return (code === "missing" || code === "conflict") && detail
        ? detail
        : explain(error);
    },
    installs: (value: number | null) =>
      value === null
        ? ""
        : `${new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value)} ${t("installs", "установок")}`,
  };
}

function SkillMark({ source }: { source: string }) {
  return (
    <span className="px-tile px-mark" aria-hidden="true">
      {(source.match(/[\p{L}\p{N}]/u)?.[0] ?? "#").toUpperCase()}
    </span>
  );
}

export function SkillDirectory({
  view,
  query,
  added,
  onOpen,
}: {
  view: SkillView;
  query: string;
  added: ReadonlySet<string>;
  onOpen: (skill: SkillTarget) => void;
}) {
  const { t } = usePreferences();
  const { problem, installs } = useSkillText();
  const [items, setItems] = useState<readonly CatalogSkill[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const page = useRef(0);
  const version = useRef(0);

  const load = useCallback(
    async (next: number) => {
      version.current += 1;
      const current = version.current;
      page.current = next;
      setLoading(true);
      setError(null);
      try {
        const found = await api.skillCatalog(
          query ? { query: skillQuery(query) } : { view, page: next },
        );
        if (version.current !== current) return;
        setItems((shown) => {
          const known = new Set(shown.map((skill) => skill.id));
          return next
            ? [...shown, ...found.items.filter((skill) => !known.has(skill.id))]
            : found.items;
        });
        setHasMore(found.hasMore);
      } catch (failure) {
        if (version.current === current) setError(failure);
      } finally {
        if (version.current === current) setLoading(false);
      }
    },
    [view, query],
  );
  useEffect(() => {
    void load(0);
    return () => {
      version.current += 1;
    };
  }, [load]);

  if (!items.length && loading) return <Loading rows={10} shape="plugins" />;
  if (!items.length && error !== null)
    return readFailure(error).detail === "The skill directory is not enabled" ? (
      <Empty
        title={t(
          "The skill catalog is not connected yet",
          "Каталог навыков пока не подключён",
        )}
        text={t(
          "You can still add a skill from GitHub or create your own.",
          "Навык можно добавить с GitHub или создать свой.",
        )}
      />
    ) : (
      <RemoteProblem
        title={t("Skills did not load", "Навыки не загрузились")}
        error={error}
        site={SITE}
        onRetry={() => load(0)}
      />
    );
  if (!items.length)
    return (
      <Empty
        title={t("Nothing found", "Ничего не найдено")}
        text={t(
          "Try another word, or add a skill from GitHub.",
          "Попробуйте другое слово или добавьте навык с GitHub.",
        )}
      />
    );
  return (
    <>
      <ul className="px-list" aria-busy={loading}>
        {items.map((skill) => {
          const mine = added.has(skill.id);
          return (
            <li key={skill.id} className="px-row">
              <button
                type="button"
                className="px-row-main"
                onClick={() => onOpen(skill)}
              >
                <SkillMark source={skill.source} />
                <span className="px-copy">
                  <strong>
                    <span>{skill.name}</span>
                  </strong>
                  <small>
                    {[skill.source, installs(skill.installs)]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <span
                  className="px-skill-state"
                  data-added={mine || undefined}
                  title={mine ? t("Added", "Добавлен") : undefined}
                >
                  <Icon name={mine ? "check" : "plus"} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {error !== null && (
        <Problem
          text={problem(error)}
          onRetry={() => void load(page.current)}
        />
      )}
      {hasMore && error === null && (
        <Button
          className="px-more"
          busy={loading}
          onClick={() => void load(page.current + 1)}
        >
          {t("Show more", "Показать ещё")}
        </Button>
      )}
    </>
  );
}

const loadOfficial = () => api.skillCatalog({ view: "official", page: 0 });
export function RecommendedSkills({
  added,
  onOpen,
  onMore,
}: {
  added: ReadonlySet<string>;
  onOpen: (skill: SkillTarget) => void;
  onMore?: () => void;
}) {
  const { t } = usePreferences();
  const { installs } = useSkillText();
  const { data } = useRemote(loadOfficial);
  const shown = data?.items.filter((skill) => !added.has(skill.id)).slice(0, 4);
  if (!shown?.length) return null;
  return (
    <section className="px-section">
      <SectionTitle onOpen={onMore}>
        {t("Recommended skills", "Рекомендуемые навыки")}
      </SectionTitle>
      <ul className="px-list">
        {shown.map((skill) => (
          <li key={skill.id} className="px-row">
            <button
              type="button"
              className="px-row-main"
              onClick={() => onOpen(skill)}
            >
              <SkillMark source={skill.source} />
              <span className="px-copy">
                <strong>
                  <span>{skill.name}</span>
                </strong>
                <small>
                  {[skill.source, installs(skill.installs)]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <span className="px-skill-state">
                <Icon name="plus" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function InstalledSkills({
  skills,
  pins,
  onOpen,
  onToggle,
}: {
  skills: readonly InstalledSkill[];
  pins: ReturnType<typeof usePins>;
  onOpen: (skill: SkillTarget) => void;
  onToggle: (id: string, enabled: boolean) => void;
}) {
  const { t } = usePreferences();
  return (
    <ul className="px-list">
      {skills.map((skill) => (
        <li key={skill.id} className="px-row">
          <button
            type="button"
            className="px-row-main"
            onClick={() => onOpen(skill)}
          >
            <SkillMark source={skill.source} />
            <span className="px-copy">
              <strong>
                <span>{skill.name}</span>
                {pins.has(skill.id) && <Icon name="pin" />}
              </strong>
              <small>{skill.description || skill.source}</small>
            </span>
          </button>
          <Menu
            className="gx-icon-button"
            label={t(
              `Actions for ${skill.name}`,
              `Действия с навыком ${skill.name}`,
            )}
            trigger={<Icon name="more" />}
            items={[
              {
                label: pins.has(skill.id)
                  ? t("Unpin", "Открепить")
                  : t("Pin", "Закрепить"),
                icon: "pin",
                onSelect: () => pins.toggle(skill.id, !pins.has(skill.id)),
              },
              {
                label: t("Details", "Подробнее"),
                icon: "info",
                onSelect: () => onOpen(skill),
              },
            ]}
          />
          <Switch
            label={`${t("Use in chats", "Использовать в чатах")}: ${skill.name}`}
            checked={skill.enabled}
            onChange={(enabled) => onToggle(skill.id, enabled)}
          />
        </li>
      ))}
    </ul>
  );
}

function Safety({ skill }: { skill: SkillDetail }) {
  const { t } = usePreferences();
  const remarks = skill.audits.filter((audit) => audit.status !== "pass");
  const text = {
    safe: t("Passed the security checks", "Проверки безопасности пройдены"),
    caution: t(
      "The security checks have remarks. Read the text before you add it.",
      "У проверок безопасности есть замечания. Прочитайте текст, прежде чем добавлять.",
    ),
    danger: t(
      "The security checks found this skill dangerous, so it cannot be added.",
      "Проверки безопасности признали навык опасным, поэтому добавить его нельзя.",
    ),
    unchecked: t(
      "Nobody has checked this skill yet. Add it only if you trust the author.",
      "Этот навык ещё никто не проверял. Добавляйте, только если доверяете автору.",
    ),
  }[skill.safety];
  return (
    <div className="px-skill-safety" data-safety={skill.safety}>
      <Icon name={skill.safety === "safe" ? "check" : "info"} />
      <div>
        <p>{text}</p>
        {skill.safety === "safe" ? (
          <small>{skill.audits.map((audit) => audit.provider).join(", ")}</small>
        ) : (
          remarks.map((audit) => (
            <small key={audit.provider}>
              {audit.provider}
              {audit.summary && `: ${audit.summary}`}
            </small>
          ))
        )}
      </div>
    </div>
  );
}

export function SkillDialog({
  target,
  onClose,
  onChanged,
  onToggle,
}: {
  target: SkillTarget;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onToggle: (id: string, enabled: boolean) => Promise<boolean>;
}) {
  const { t } = usePreferences();
  const { problem, installs } = useSkillText();
  const { notify } = useFeedback();
  const { prepareChat } = useWorkspace();
  const read = useCallback(() => api.skillDetail(target.id), [target.id]);
  const { data: skill, error, reload } = useRemote(read);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const on = enabled ?? skill?.enabled ?? false;

  async function run(
    work: () => Promise<unknown>,
    done: string,
    close: () => void,
  ) {
    setBusy(true);
    setFailed(null);
    try {
      await work();
      notify(done);
      close();
      await onChanged();
    } catch (failure) {
      setFailed(problem(failure));
      setBusy(false);
    }
  }
  const install = (item: SkillDetail, close: () => void) =>
    void run(
      () => api.installSkill(item.id, item.hash, item.safety !== "safe"),
      item.installed
        ? t(`${item.name} is updated`, `Навык ${item.name} обновлён`)
        : t(
            `${item.name} is added. Genyxo will use it when it fits.`,
            `Навык ${item.name} добавлен. Genyxo применит его, когда он подойдёт.`,
          ),
      close,
    );
  async function toggle(item: SkillDetail, next: boolean) {
    setEnabled(next);
    if (!(await onToggle(item.id, next))) setEnabled(!next);
  }

  return (
    <Dialog
      title={skill?.name || target.name}
      className="is-skill"
      onClose={onClose}
    >
      {(close) =>
        !skill ? (
          error === null ? (
            <Loading rows={6} shape="document" />
          ) : (
            <Problem text={problem(error)} onRetry={() => void reload()} />
          )
        ) : (
          <>
            <p className="px-skill-meta">
              <button type="button" onClick={() => openExternal(skill.url)}>
                {skill.source}
                <Icon name="external" />
              </button>
              <span>{installs(skill.installs)}</span>
            </p>
            {skill.description && (
              <p className="px-skill-about">{skill.description}</p>
            )}
            <Safety skill={skill} />
            {skill.partial && (
              <p className="gx-note">
                {t(
                  "Works partially: Genyxo follows its instructions but does not run its scripts.",
                  "Работает частично: Genyxo следует инструкциям, но не запускает скрипты.",
                )}
              </p>
            )}
            {skill.updateAvailable && (
              <p className="gx-note" role="status">
                {t(
                  "The author changed this skill. Read the new text below before you update.",
                  "Автор изменил навык. Прочитайте новый текст ниже, прежде чем обновлять.",
                )}
              </p>
            )}
            <div
              className="px-skill-text"
              tabIndex={0}
              role="region"
              aria-label={t("Instructions", "Инструкции")}
            >
              {skillBody(skill.text)}
            </div>
            {skill.files.length > 1 && (
              <details className="px-skill-files">
                <summary>
                  {t("Other files", "Другие файлы")} · {skill.files.length - 1}
                </summary>
                <ul>
                  {skill.files.slice(1).map((path) => (
                    <li key={path}>{path}</li>
                  ))}
                </ul>
              </details>
            )}
            {failed && (
              <p className="gx-field-error" role="alert">
                {failed}
              </p>
            )}
            <footer className="gx-dialog-actions px-skill-actions">
              {skill.installed ? (
                <>
                  <Switch
                    label={t("Use in chats", "Использовать в чатах")}
                    checked={on}
                    onChange={(next) => void toggle(skill, next)}
                  />
                  <span aria-hidden="true">
                    {t("Use in chats", "Использовать в чатах")}
                  </span>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api.removeSkill(skill.id),
                        t(
                          `${skill.name} is removed`,
                          `Навык ${skill.name} удалён`,
                        ),
                        close,
                      )
                    }
                  >
                    {t("Remove", "Удалить")}
                  </Button>
                  {skill.updateAvailable && skill.safety !== "danger" ? (
                    <Button
                      tone="primary"
                      busy={busy}
                      onClick={() => install(skill, close)}
                    >
                      {t("Update", "Обновить")}
                    </Button>
                  ) : (
                    <Button
                      tone="primary"
                      disabled={!on}
                      onClick={() => {
                        close();
                        prepareChat({
                          text: t(
                            `Use the “${skill.name}” skill: `,
                            `Используй навык «${skill.name}»: `,
                          ),
                        });
                      }}
                    >
                      {t("Try in chat", "Попробовать в чате")}
                    </Button>
                  )}
                </>
              ) : skill.safety === "danger" ? (
                <Button onClick={close}>{t("Close", "Закрыть")}</Button>
              ) : (
                <Button
                  tone="primary"
                  busy={busy}
                  onClick={() => install(skill, close)}
                >
                  {skill.safety === "safe"
                    ? t("Add", "Добавить")
                    : t("I trust it, add", "Доверяю, добавить")}
                </Button>
              )}
            </footer>
          </>
        )
      }
    </Dialog>
  );
}

export function GithubSkillDialog({
  onClose,
  onFound,
}: {
  onClose: () => void;
  onFound: (skill: SkillTarget) => void;
}) {
  const { t } = usePreferences();
  const { problem } = useSkillText();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<readonly SkillChoice[] | null>(null);
  const [filter, setFilter] = useState("");
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function find(event: FormEvent) {
    event.preventDefault();
    if (!link.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const found = await api.findSkill(link.trim());
      if (!open.current) return;
      if ("choices" in found) setChoices(found.choices);
      else onFound(found);
    } catch (failure) {
      if (open.current) setError(problem(failure));
    }
    if (open.current) setBusy(false);
  }
  return (
    <Dialog
      title={
        choices
          ? t("Choose a skill", "Выберите навык")
          : t("Add from GitHub", "Добавить с GitHub")
      }
      onClose={onClose}
    >
      {(close) =>
        choices ? (
          <>
            {choices.length > 8 && (
              <SearchField
                value={filter}
                label={t("Search skills", "Поиск навыков")}
                onChange={setFilter}
              />
            )}
            <div className="px-targets">
              {choices
                .filter((choice) =>
                  choice.id.toLowerCase().includes(filter.trim().toLowerCase()),
                )
                .map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    className="gx-item"
                    onClick={() => onFound(choice)}
                  >
                    <Icon name="spark" />
                    <span className="gx-item-label">{choice.name}</span>
                  </button>
                ))}
            </div>
          </>
        ) : (
          <form onSubmit={(event) => void find(event)}>
            <label className="gx-field">
              <span>
                {t(
                  "Link to a public repository or skill folder",
                  "Ссылка на публичный репозиторий или папку навыка",
                )}
              </span>
              <input
                className="gx-input"
                data-autofocus
                value={link}
                maxLength={600}
                placeholder="https://github.com/anthropics/skills"
                onChange={(event) => setLink(event.target.value)}
              />
            </label>
            {error && (
              <p className="gx-field-error" role="alert">
                {error}
              </p>
            )}
            <footer className="gx-dialog-actions">
              <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
              <Button
                tone="primary"
                type="submit"
                busy={busy}
                disabled={!link.trim()}
              >
                {t("Find", "Найти")}
              </Button>
            </footer>
          </form>
        )
      }
    </Dialog>
  );
}
