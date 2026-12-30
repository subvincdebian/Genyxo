import { useState, type FormEvent, type ReactNode } from "react";
import { useWorkspace } from "./app-context";
import { api } from "./api";
import type { Plugin } from "./contracts";
import { openExternal } from "./Markdown";
import { usePreferences } from "./preferences-context";
import { BackButton, Button, Dialog, Icon, useFeedback } from "./ui";

export const isInstalled = (plugin: Plugin) => plugin.connected;

export function usePluginActions(reload: () => Promise<void>) {
  const { t } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const { navigate, prepareChat } = useWorkspace();
  const [busy, setBusy] = useState("");

  async function act(
    plugin: Plugin,
    work: () => Promise<unknown>,
    done: string,
  ) {
    setBusy(plugin.id);
    try {
      await work();
      notify(done);
      await reload();
    } catch (error) {
      report(error, () => void act(plugin, work, done));
    } finally {
      setBusy("");
    }
  }

  function connect(plugin: Plugin) {
    if (!plugin.configured || plugin.token) {
      navigate({ page: "plugins", plugin: plugin.id });
      return;
    }
    if (plugin.open) {
      void act(
        plugin,
        () => api.enablePlugin(plugin.id),
        t(`${plugin.name} is connected`, `Плагин ${plugin.name} подключён`),
      );
      return;
    }
    openExternal(`https://genyxo.com/plugins/${encodeURIComponent(plugin.id)}`);
    notify(
      t(
        "Finish connecting in the browser, then come back here.",
        "Завершите подключение в браузере и вернитесь сюда.",
      ),
    );
  }

  return {
    busy,
    act,
    connect,
    tryNow: (plugin: Plugin, prompt = plugin.prompts[0]) =>
      prepareChat({ text: prompt }),
    disconnect: (plugin: Plugin) =>
      confirm({
        title: t("Disconnect plugin?", "Отключить плагин?"),
        text: t(
          `Chats will no longer be able to use ${plugin.name}.`,
          `Чаты больше не смогут использовать ${plugin.name}.`,
        ),
        action: t("Disconnect", "Отключить"),
        onConfirm: () =>
          void act(
            plugin,
            () => api.disconnectPlugin(plugin.id),
            t(
              `${plugin.name} is disconnected`,
              `Плагин ${plugin.name} отключён`,
            ),
          ),
      }),
  };
}

export function EditorDialog({
  title,
  ready,
  save,
  onClose,
  onSaved,
  children,
}: {
  title: string;
  ready: boolean;
  save: () => Promise<unknown>;
  onClose: () => void;
  onSaved: () => Promise<void>;
  children: ReactNode;
}) {
  const { t, explain } = usePreferences();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent, close: () => void) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await save();
      close();
      await onSaved();
    } catch (failure) {
      setError(explain(failure));
      setSaving(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      {(close) => (
        <form onSubmit={(event) => void submit(event, close)}>
          {children}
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
              busy={saving}
              disabled={!ready}
            >
              {t("Save", "Сохранить")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly Readonly<{ id: T; label: string }>[];
  onChange: (value: T) => void;
  className: string;
}) {
  return (
    <div
      className={className}
      role="tablist"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const index = options.findIndex((option) => option.id === value);
        const step = event.key === "ArrowRight" ? 1 : -1;
        const next = (index + step + options.length) % options.length;
        onChange(options[next].id);
        event.currentTarget
          .querySelectorAll<HTMLElement>('[role="tab"]')
          [next]?.focus();
      }}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={option.id === value}
          tabIndex={option.id === value ? 0 : -1}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function CatalogHead({
  tab,
  children,
}: {
  tab: "all" | "connectors" | "skills";
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const { navigate } = useWorkspace();
  return (
    <header className="px-head">
      <Tabs
        className="px-tabs"
        label={t("Catalog", "Каталог")}
        value={tab}
        options={[
          { id: "all", label: t("All", "Все") },
          { id: "connectors", label: t("Connectors", "Коннекторы") },
          { id: "skills", label: t("Skills", "Навыки") },
        ]}
        onChange={(next) =>
          navigate(
            next === "all"
              ? { page: "plugins" }
              : { page: "plugins", tab: next },
          )
        }
      />
      <div className="px-head-actions">{children}</div>
    </header>
  );
}

export function SectionTitle({
  children,
  onOpen,
}: {
  children: string;
  onOpen?: () => void;
}) {
  return (
    <h2 className="px-title">
      {onOpen ? (
        <button type="button" onClick={onOpen}>
          {children}
          <Icon name="right" />
        </button>
      ) : (
        children
      )}
    </h2>
  );
}

export function Crumbs({ plugin }: { plugin?: string }) {
  const { t } = usePreferences();
  const { back, navigate } = useWorkspace();
  return (
    <BackButton
      label={t("Back", "Назад")}
      onClick={() => (back ? back() : navigate({ page: "plugins", plugin }))}
    />
  );
}
