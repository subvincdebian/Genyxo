"use client";
import { useState } from "react";
import { CHAT_MODELS } from "@/entities/chat-model";
import { useOwnModels } from "@/entities/own-keys";
import { copyText } from "@/shared/lib/clipboard";
import { Select } from "@/shared/ui/Select";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import type { SiteRule } from "../model/account";
import { fill } from "../model/files";
import { readHosts, siteHost } from "../model/site-list";
import { TextDialog, useFeedback } from "./AccountFeedback";
import { Action, Row, Section, State, useAccountText } from "./account-ui";
import { Cell, LinkRow, Toggle } from "./list-parts";
import { RecordList } from "./RecordList";
import { usePreferences } from "./use-preferences";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

const MAX_SITES = 200;
const TOOLS = [
  [
    "web",
    "Internet search",
    "Fresh news, prices and pages. A chat with Search always uses it.",
  ],
  [
    "browser",
    "Open pages and click",
    "The agent walks through sites in its own browser.",
  ],
  [
    "code",
    "Files, tables and charts",
    "Calculates, builds charts and prepares documents.",
  ],
  ["media", "Pictures and video", "Draws and edits by your request."],
  ["recall", "Search in past chats", "Finds what you discussed before."],
  ["live", "Live information", "Weather, exchange rates, places and time."],
  [
    "tasks",
    "Create scheduled tasks",
    "Reminders and repeated work right from a chat.",
  ],
] as const;

export function AccountAbilities({ open }: { open: (view: string) => void }) {
  const { text } = useAccountText();
  const { source, save } = usePreferences();
  const model = text("default_model", "Model for new chats");
  const ownModels = useOwnModels();
  const data = source.data;
  const tools = data?.tools ?? {};
  const changed =
    Boolean(data?.defaultModel) || TOOLS.some(([id]) => tools[id] === false);
  return (
    <State loading={source.loading} error={source.error} retry={source.refresh}>
      {data && (
        <div className={styles.stack}>
          <div className={page.group}>
            <Row
              title={model}
              description={text(
                "default_model_help",
                "Every new chat starts with it.",
              )}
            >
              <Select
                aria-label={model}
                value={data.defaultModel ?? ""}
                onChange={(event) =>
                  void save({ defaultModel: event.target.value || null })
                }
              >
                <option value="">
                  {text("default_model_last", "The last chosen")}
                </option>
                {CHAT_MODELS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
                {ownModels.map((item) => (
                  <option key={item.id} value={item.id}>
                    {`${item.label} · ${text("own_key_badge", "your key")}`}
                  </option>
                ))}
              </Select>
            </Row>
          </div>
          <Section title={text("tools_title", "What Genyxo may use")}>
            <div className={page.group}>
              {TOOLS.map(([id, title, help]) => {
                const label = text(`tool_${id}`, title);
                return (
                  <Row
                    key={id}
                    title={label}
                    description={text(`tool_${id}_help`, help)}
                  >
                    <Toggle
                      label={label}
                      checked={tools[id] !== false}
                      onChange={(on) =>
                        void save({ tools: { ...tools, [id]: on } })
                      }
                    />
                  </Row>
                );
              })}
              <LinkRow
                title={text("sites", "Sites for the agent")}
                description={
                  data.sites?.only
                    ? text("sites_only", "Only allowed ones.")
                    : text("sites_help", "Which ones it may open.")
                }
                value={data.sites?.list.length || undefined}
                onClick={() => open("sites")}
              />
            </div>
          </Section>
          {changed && (
            <div className={styles.buttons}>
              <Action
                onClick={() =>
                  void save({
                    defaultModel: null,
                    tools: Object.fromEntries(TOOLS.map(([id]) => [id, true])),
                  })
                }
              >
                {text("restore_defaults", "Restore default settings")}
              </Action>
            </div>
          )}
        </div>
      )}
    </State>
  );
}

export function AgentSites() {
  const { text } = useAccountText();
  const { notify, report } = useFeedback();
  const { source, save } = usePreferences();
  const [dialog, setDialog] = useState<"add" | "import" | SiteRule | null>(
    null,
  );
  const only = source.data?.sites?.only ?? false;
  const list = source.data?.sites?.list ?? [];
  const put = (next: SiteRule[]) => save({ sites: { only, list: next } });
  const allowed = text("site_allowed", "Allowed");
  const blocked = text("site_blocked", "Blocked");
  const allow = text("site_allow", "Allow");
  const block = text("site_block", "Block");
  const removeLabel = text("remove", "Remove");
  const mode = text("sites_other", "Other sites");
  const setAccess = (items: readonly SiteRule[], on: boolean) => {
    const picked = new Set(items.map(({ host }) => host));
    void put(
      list.map((item) =>
        picked.has(item.host) ? { ...item, allow: on } : item,
      ),
    );
  };
  const remove = (items: readonly SiteRule[]) => {
    const gone = new Set(items.map(({ host }) => host));
    void put(list.filter(({ host }) => !gone.has(host))).then((saved) => {
      if (saved)
        notify(text("removed", "Removed"), {
          label: text("undo", "Undo"),
          run: () => void put(list),
        });
    });
  };
  const add = (hosts: readonly string[]) => {
    const known = new Map(list.map((item) => [item.host, item.allow]));
    const before = known.size;
    for (const host of hosts)
      if (known.has(host) || known.size < MAX_SITES) known.set(host, only);
    void put([...known].map(([host, on]) => ({ host, allow: on }))).then(
      (saved) => {
        if (saved && hosts.length > 1)
          notify(
            fill(text("sites_added", "Sites added: {count}"), {
              count: known.size - before,
            }),
          );
      },
    );
  };
  const buttons = (
    <>
      <Action onClick={() => setDialog("add")}>{text("add", "Add")}</Action>
      <Action onClick={() => setDialog("import")}>
        {text("add_list", "Add a list")}
      </Action>
    </>
  );
  return (
    <State loading={source.loading} error={source.error} retry={source.refresh}>
      <div className={styles.stack}>
        <div className={page.group}>
          <Row
            title={mode}
            description={text(
              "sites_rule_help",
              "A rule covers the site and everything inside it. The closest rule wins.",
            )}
          >
            <SegmentedControl
              label={mode}
              value={only ? "deny" : "allow"}
              onChange={(value) =>
                void save({ sites: { only: value === "deny", list } })
              }
              options={[
                { value: "allow", label: allowed },
                { value: "deny", label: blocked },
              ]}
            />
          </Row>
        </div>
        <RecordList
          id="sites"
          label={text("sites", "Sites for the agent")}
          items={list}
          keyOf={(item) => item.host}
          nameOf={(item) => item.host}
          columns={[
            {
              id: "host",
              label: text("list_site", "Site"),
              value: (item) => item.host,
              fixed: true,
            },
            {
              id: "access",
              label: text("list_access", "Access"),
              value: (item) => (item.allow ? allowed : blocked),
              show: (item) => (
                <Cell icon={item.allow ? "check" : "lock"}>
                  {item.allow ? allowed : blocked}
                </Cell>
              ),
            },
          ]}
          filters={[
            {
              id: "access",
              label: text("list_access", "Access"),
              options: [
                { id: "allow", label: allowed, match: (item) => item.allow },
                { id: "deny", label: blocked, match: (item) => !item.allow },
              ],
            },
          ]}
          exportName="genyxo-sites"
          tools={buttons}
          onOpen={setDialog}
          menu={(item) => [
            {
              label: item.allow ? block : allow,
              icon: item.allow ? "lock" : "check",
              run: () => setAccess([item], !item.allow),
            },
            {
              label: text("edit", "Edit"),
              icon: "edit",
              run: () => setDialog(item),
            },
            {
              label: text("copy", "Copy"),
              icon: "copy",
              run: () => void copyText(item.host).catch(report),
            },
            {
              label: removeLabel,
              icon: "trash",
              danger: true,
              run: () => remove([item]),
            },
          ]}
          bulk={[
            {
              label: allow,
              icon: "check",
              run: (items) => setAccess(items, true),
            },
            {
              label: block,
              icon: "lock",
              run: (items) => setAccess(items, false),
            },
            { label: removeLabel, icon: "trash", danger: true, run: remove },
          ]}
          empty={
            <>
              <p>
                {text(
                  "sites_empty",
                  "No rules yet. Add a site to allow or block it.",
                )}
              </p>
              <span className={styles.buttons}>{buttons}</span>
            </>
          }
        />
      </div>
      {dialog !== null && (
        <TextDialog
          title={
            typeof dialog === "object"
              ? text("site_edit", "Edit the site")
              : only
                ? text("site_allow_title", "Allow sites")
                : text("site_block_title", "Block sites")
          }
          label={text("site_address", "Site address")}
          placeholder={
            dialog === "import" ? "github.com\nwikipedia.org" : "github.com"
          }
          value={typeof dialog === "object" ? dialog.host : ""}
          rows={dialog === "import" ? 8 : undefined}
          maxLength={dialog === "import" ? 20_000 : 300}
          action={typeof dialog === "object" ? undefined : only ? allow : block}
          check={(value) =>
            (dialog === "import" ? readHosts(value).length : siteHost(value))
              ? null
              : text("site_invalid", "Enter an address like github.com.")
          }
          onSave={(value) => {
            const hosts =
              dialog === "import" ? readHosts(value) : [siteHost(value) ?? ""];
            if (typeof dialog !== "object") add(hosts);
            else
              void put([
                ...list.filter(
                  ({ host }) => host !== dialog.host && host !== hosts[0],
                ),
                { host: hosts[0], allow: dialog.allow },
              ]);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </State>
  );
}
