"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_INTERACTIONS,
  SHORTCUTS,
  bindingProblem,
  formatBinding,
  getInteractions,
  getServerInteractions,
  shortcutBinding,
  shortcutConflict,
  subscribeInteractions,
  updateInteractions,
  type Shortcut,
} from "@/shared/lib/interaction-settings";
import { Keys } from "@/shared/ui/Keys";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Spinner } from "@/shared/ui/Spinner";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { saveFile } from "../model/files";
import {
  isUsual,
  keysOf,
  MAX_KEYS,
  packKeys,
  RECOMMENDED,
  toShortcut,
  unpackKeys,
  type Keymap,
} from "../model/shortcut-file";
import { useFeedback } from "./AccountFeedback";
import { Action, Row, Section, useAccountText } from "./account-ui";
import { FileButton, Toggle } from "./list-parts";
import page from "./ProfilePage.module.css";
import extra from "./AccountExtensions.module.css";
import styles from "./RecordList.module.css";

type Show = "all" | "main" | "changed" | "off";
const FIND = "find";
const USUAL: Keymap = Object.fromEntries(
  Object.entries(DEFAULT_INTERACTIONS.shortcuts).map(([id, item]) => [
    id,
    { ...item, more: [] },
  ]),
);

export function AccountKeyboard() {
  const { text } = useAccountText();
  const { notify, report } = useFeedback();
  const { settings, saving, error } = useSyncExternalStore(
    subscribeInteractions,
    getInteractions,
    getServerInteractions,
  );
  const { shortcuts } = settings;
  const [recording, setRecording] = useState<{
    id: string;
    index: number;
  } | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(
    null,
  );
  const [query, setQuery] = useState("");
  const [pressed, setPressed] = useState("");
  const [show, setShow] = useState<Show>("all");
  const nameOf = (id: string) =>
    text(
      `shortcut_${id}`,
      SHORTCUTS.find((item) => item.id === id)?.title ?? id,
    );
  const save = (id: string, value: Shortcut) =>
    void updateInteractions({ shortcuts: { [id]: value } });
  const usedBy = (id: string, map: Keymap = shortcuts) => {
    for (const key of keysOf(map[id])) {
      const found = shortcutConflict(shortcuts, id, key);
      if (found) return found;
    }
    return null;
  };
  const busy = (id: string, other: string) =>
    setProblem({
      id,
      text: `${text("shortcut_used", "Already used by")} “${nameOf(other)}”.`,
    });
  const apply = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    apply.current = (event) => {
      if (!recording) return;
      const { id, index } = recording;
      const binding = shortcutBinding(event);
      if (id === FIND) {
        setPressed(binding);
        setQuery("");
        setRecording(null);
        return;
      }
      const invalid = bindingProblem(id, binding, event);
      if (invalid) {
        setProblem({
          id,
          text:
            invalid === "modifier"
              ? text("shortcut_modifier", "Use Ctrl, Alt or Shift with a key.")
              : text(
                  "shortcut_reserved",
                  "This combination belongs to your browser. Choose another.",
                ),
        });
        return;
      }
      const conflict = shortcutConflict(shortcuts, id, binding);
      if (conflict) {
        busy(id, conflict.id);
        return;
      }
      const keys = [...keysOf(shortcuts[id])];
      keys[index] = binding;
      save(id, toShortcut(id, keys, true));
      setRecording(null);
      setProblem(null);
    };
  });
  const active = recording !== null;
  useEffect(() => {
    if (!active) return;
    document.documentElement.dataset.gxShortcutRecording = "true";
    const keydown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (
        event.code === "Escape" &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey
      ) {
        setRecording(null);
        return;
      }
      if (
        ["Control", "Meta", "Shift", "Alt"].includes(event.key) ||
        event.isComposing ||
        event.repeat
      )
        return;
      apply.current(event);
    };
    window.addEventListener("keydown", keydown, true);
    return () => {
      delete document.documentElement.dataset.gxShortcutRecording;
      window.removeEventListener("keydown", keydown, true);
    };
  }, [active]);
  const enable = (id: string, enabled: boolean) => {
    const other = enabled ? usedBy(id) : null;
    if (other) return busy(id, other.id);
    setProblem(null);
    save(id, { ...shortcuts[id], enabled });
  };
  const reset = (id: string) => {
    const other = usedBy(id, USUAL);
    if (other) return busy(id, other.id);
    setProblem(null);
    save(id, USUAL[id]);
  };
  const replace = (next: Keymap, message: string) => {
    const before: Keymap = Object.fromEntries(
      Object.entries(shortcuts).map(([id, item]) => [
        id,
        { ...item, more: item.more ?? [] },
      ]),
    );
    setProblem(null);
    void updateInteractions({ shortcuts: next });
    notify(message, {
      label: text("undo", "Undo"),
      run: () => void updateInteractions({ shortcuts: before }),
    });
  };
  const open = async (file: File) => {
    try {
      if (file.size > 200_000) throw new Error();
      replace(
        { ...USUAL, ...unpackKeys(await file.text()) },
        text("shortcuts_replaced", "Shortcuts are replaced"),
      );
    } catch {
      report(
        new Error(
          text("shortcuts_wrong_file", "This is not a Genyxo shortcuts file."),
        ),
      );
    }
  };
  const changed = SHORTCUTS.filter(({ id }) => !isUsual(id, shortcuts[id]));
  const fits: Readonly<Record<Show, (id: string) => boolean>> = {
    all: () => true,
    main: (id) => RECOMMENDED.includes(id),
    changed: (id) => !isUsual(id, shortcuts[id]),
    off: (id) => !shortcuts[id].enabled,
  };
  const words = query.trim().toLowerCase();
  const found = SHORTCUTS.filter(({ id }) => {
    const keys = keysOf(shortcuts[id]);
    if (!fits[show](id)) return false;
    if (pressed) return keys.includes(pressed);
    return `${nameOf(id)} ${keys.map(formatBinding).join(" ")}`
      .toLowerCase()
      .includes(words);
  });
  const groups = [...new Set(found.map((item) => item.group))];
  const find = text("shortcut_find", "Find a shortcut");
  const byKeys = text("shortcut_find_keys", "Find by pressing keys");
  const press = text("press_keys", "Press keys…");
  const filter = text("list_view", "Filter and sort");
  return (
    <>
      <div className={styles.stack}>
        <div className={styles.tools}>
          <label className={styles.search}>
            <WorkspaceIcon name="search" size={16} />
            <input
              type="search"
              value={query}
              aria-label={find}
              placeholder={find}
              onChange={(event) => {
                setQuery(event.target.value);
                setPressed("");
              }}
            />
          </label>
          <button
            type="button"
            className={page.button}
            aria-label={byKeys}
            aria-pressed={recording?.id === FIND}
            onClick={() => {
              setPressed("");
              setRecording(pressed ? null : { id: FIND, index: 0 });
            }}
            onBlur={() => setRecording(null)}
          >
            {recording?.id === FIND ? (
              press
            ) : pressed ? (
              <>
                <Keys binding={pressed} />
                <WorkspaceIcon name="close" size={14} />
              </>
            ) : (
              <>
                <WorkspaceIcon name="keyboard" size={16} />
                {byKeys}
              </>
            )}
          </button>
        </div>
        <SegmentedControl
          label={filter}
          value={show}
          onChange={(value) => setShow(value as Show)}
          options={[
            { value: "all", label: text("list_all", "All") },
            { value: "main", label: text("shortcut_main", "Main ones") },
            {
              value: "changed",
              label: `${text("shortcut_changed", "Changed")}${changed.length ? `: ${changed.length}` : ""}`,
            },
            { value: "off", label: text("shortcut_off", "Turned off") },
          ]}
        />
        <p className={styles.note}>
          {text(
            "keyboard_help",
            "Select a key combination, then press the new keys. Press Esc to cancel. Ctrl also works as Command on macOS.",
          )}
        </p>
      </div>
      {groups.map((group) => (
        <Section
          key={group}
          title={text(
            `shortcut_group_${group.toLowerCase().replaceAll(" ", "_")}`,
            group,
          )}
        >
          <div className={page.group}>
            {found
              .filter((item) => item.group === group)
              .map(({ id }) => {
                const title = nameOf(id);
                const shortcut = shortcuts[id];
                const keys = keysOf(shortcut);
                const adding =
                  recording?.id === id && recording.index === keys.length;
                return (
                  <Row key={id} title={title}>
                    <div className={styles.keyList}>
                      {!isUsual(id, shortcut) && (
                        <button
                          type="button"
                          className={styles.tool}
                          aria-label={`${text("shortcut_reset", "Restore")}: ${title}`}
                          onClick={() => reset(id)}
                        >
                          <WorkspaceIcon name="restore" size={16} />
                        </button>
                      )}
                      {keys.map((key, index) => {
                        const now =
                          recording?.id === id && recording.index === index;
                        return (
                          <span key={key} className={styles.keyOne}>
                            <button
                              type="button"
                              className={extra.shortcut}
                              aria-label={`${text("change_shortcut", "Change shortcut for")} ${title}`}
                              data-recording={now}
                              onClick={() => {
                                setRecording({ id, index });
                                setProblem(null);
                              }}
                              onBlur={() => setRecording(null)}
                            >
                              {now ? press : <Keys binding={key} />}
                            </button>
                            {keys.length > 1 && (
                              <button
                                type="button"
                                className={styles.keyDrop}
                                aria-label={`${text("remove", "Remove")}: ${formatBinding(key)}`}
                                onClick={() =>
                                  save(
                                    id,
                                    toShortcut(
                                      id,
                                      keys.filter((item) => item !== key),
                                      shortcut.enabled,
                                    ),
                                  )
                                }
                              >
                                <WorkspaceIcon name="close" size={12} />
                              </button>
                            )}
                          </span>
                        );
                      })}
                      {keys.length < MAX_KEYS && (
                        <button
                          type="button"
                          className={adding ? extra.shortcut : styles.tool}
                          data-recording={adding}
                          aria-label={`${text("shortcut_add", "Add a shortcut for")} ${title}`}
                          onClick={() => {
                            setRecording({ id, index: keys.length });
                            setProblem(null);
                          }}
                          onBlur={() => setRecording(null)}
                        >
                          {adding ? (
                            press
                          ) : (
                            <WorkspaceIcon name="plus" size={16} />
                          )}
                        </button>
                      )}
                      <Toggle
                        label={`${text("enable", "Enable")} ${title}`}
                        checked={shortcut.enabled}
                        onChange={(on) => enable(id, on)}
                      />
                    </div>
                    {problem?.id === id && (
                      <p className={page.error} role="alert">
                        {problem.text}
                      </p>
                    )}
                  </Row>
                );
              })}
          </div>
        </Section>
      ))}
      {!found.length && (
        <div className={styles.empty}>
          <p>{text("list_nothing", "Nothing found")}</p>
          <Action
            onClick={() => {
              setQuery("");
              setPressed("");
              setShow("all");
            }}
          >
            {text("list_reset_filters", "Reset search and filters")}
          </Action>
        </div>
      )}
      <div className={page.group}>
        <Row
          title={text("shortcuts_file", "Shortcuts file")}
          description={text(
            "shortcuts_file_help",
            "Keep a copy or move your shortcuts to another account.",
          )}
        >
          <span className={styles.buttons}>
            <FileButton
              label={text("open_file", "Open a file")}
              accept="application/json,.json"
              onFile={(file) => void open(file)}
            />
            <Action
              onClick={() =>
                saveFile(
                  packKeys(shortcuts),
                  "genyxo-keys.json",
                  "application/json",
                )
              }
            >
              {text("save", "Save")}
            </Action>
          </span>
        </Row>
      </div>
      <div className={`${styles.buttons} ${styles.below}`}>
        <span className={styles.note} role="status">
          {saving ? (
            <Spinner size="xs" />
          ) : (
            error || text("saved_automatically", "Changes save automatically.")
          )}
        </span>
        {error && (
          <Action onClick={() => void updateInteractions({ shortcuts })}>
            {text("try_again", "Try again")}
          </Action>
        )}
        <Action
          disabled={!changed.length || saving}
          onClick={() =>
            replace(USUAL, text("shortcuts_usual", "Usual shortcuts are back"))
          }
        >
          {text("restore_defaults", "Restore default settings")}
        </Action>
      </div>
    </>
  );
}
