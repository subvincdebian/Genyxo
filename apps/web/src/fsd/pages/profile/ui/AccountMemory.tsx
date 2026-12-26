"use client";
import { useState } from "react";
import { copyText } from "@/shared/lib/clipboard";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { useAccountResource, type InstructionSet } from "../model/account";
import { runAll, send, type Items } from "../model/account-data";
import { TextDialog, useFeedback } from "./AccountFeedback";
import { Action, Section, State, useAccountText } from "./account-ui";
import { useMoments } from "./list-parts";
import { RecordList } from "./RecordList";
import styles from "./RecordList.module.css";

type Fact = Readonly<{
  id: number;
  content: string;
  enabled: boolean;
  projectId: number | null;
  createdAt: string;
}>;
type Project = Readonly<{ id: number; name: string }>;
const PATH = "chat/workspace/memory";
const MAX_SETS = 20;

export function InstructionSets({
  sets,
  current,
  onSave,
  onUse,
}: {
  sets: readonly InstructionSet[];
  current: string;
  onSave: (sets: InstructionSet[]) => Promise<boolean>;
  onUse: (text: string) => void;
}) {
  const { text } = useAccountText();
  const { notify } = useFeedback();
  const [naming, setNaming] = useState<InstructionSet | "new" | null>(null);
  const [editing, setEditing] = useState<InstructionSet | null>(null);
  const name = text("set_name", "Set name");
  const inUse = text("set_in_use", "In use");
  const change = (item: InstructionSet, patch: Partial<InstructionSet>) =>
    void onSave(
      sets.map((row) => (row.id === item.id ? { ...row, ...patch } : row)),
    );
  const remove = (items: readonly InstructionSet[]) => {
    const gone = new Set(items.map(({ id }) => id));
    void onSave(sets.filter(({ id }) => !gone.has(id))).then((saved) => {
      if (saved)
        notify(text("deleted", "Deleted"), {
          label: text("undo", "Undo"),
          run: () => void onSave([...sets]),
        });
    });
  };
  const add = (
    <Action
      disabled={!current.trim() || sets.length >= MAX_SETS}
      onClick={() => setNaming("new")}
    >
      <WorkspaceIcon name="plus" size={16} />
      {text("set_save", "Save as a set")}
    </Action>
  );
  return (
    <Section
      title={text("instruction_sets", "Instruction sets")}
      description={text(
        "instruction_sets_help",
        "Pick a set and its text becomes the instructions for all chats.",
      )}
    >
      <RecordList
        id="instruction-sets"
        label={text("instruction_sets", "Instruction sets")}
        items={sets}
        keyOf={(item) => item.id}
        nameOf={(item) => item.name}
        textOf={(item) => `${item.name} ${item.text}`}
        columns={[
          {
            id: "name",
            label: name,
            value: (item) => item.name,
            show: (item) => (
              <span className={styles.cell}>
                <span>{item.name}</span>
                {item.text === current.trim() && <small>{inUse}</small>}
              </span>
            ),
            fixed: true,
          },
          {
            id: "text",
            label: text("instructions", "Custom instructions"),
            value: (item) => item.text,
            width: "minmax(5rem, 1.4fr)",
          },
        ]}
        tools={add}
        onOpen={(item) => onUse(item.text)}
        menu={(item) => [
          {
            label: text("set_use", "Use this set"),
            icon: "check",
            run: () => onUse(item.text),
          },
          {
            label: text("rename", "Rename"),
            icon: "edit",
            run: () => setNaming(item),
          },
          {
            label: text("set_edit", "Edit the text"),
            icon: "file",
            run: () => setEditing(item),
          },
          {
            label: text("duplicate", "Duplicate"),
            icon: "copy",
            run: () => {
              if (sets.length < MAX_SETS)
                void onSave([
                  ...sets,
                  {
                    ...item,
                    id: crypto.randomUUID(),
                    name: `${item.name} 2`.slice(0, 60),
                  },
                ]);
            },
          },
          {
            label: text("delete", "Delete"),
            icon: "trash",
            danger: true,
            run: () => remove([item]),
          },
        ]}
        bulk={[
          {
            label: text("delete", "Delete"),
            icon: "trash",
            danger: true,
            run: remove,
          },
        ]}
        empty={
          <>
            <p>
              {text(
                "sets_empty",
                "Write the instructions above and save them, for example one set for work and one for study.",
              )}
            </p>
            {add}
          </>
        }
      />
      {naming && (
        <TextDialog
          title={name}
          label={name}
          maxLength={60}
          value={naming === "new" ? "" : naming.name}
          onSave={(value) =>
            naming === "new"
              ? void onSave([
                  ...sets,
                  {
                    id: crypto.randomUUID(),
                    name: value,
                    text: current.trim(),
                  },
                ])
              : change(naming, { name: value })
          }
          onClose={() => setNaming(null)}
        />
      )}
      {editing && (
        <TextDialog
          title={editing.name}
          label={text("instructions", "Custom instructions")}
          rows={8}
          maxLength={1500}
          value={editing.text}
          onSave={(value) => {
            change(editing, { text: value });
            if (editing.text === current.trim()) onUse(value);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

export function MemoryFacts() {
  const { text } = useAccountText();
  const { moment } = useMoments();
  const { notify, report } = useFeedback();
  const list = useAccountResource<Items<Fact>>(PATH);
  const projects = useAccountResource<Items<Project> | readonly Project[]>(
    "chat/workspace/projects",
  );
  const [editing, setEditing] = useState<Fact | "new" | null>(null);
  const known: readonly Project[] = projects.data
    ? "items" in projects.data
      ? projects.data.items
      : projects.data
    : [];
  const everywhere = text("fact_everywhere", "All chats");
  const on = text("fact_on", "In use");
  const off = text("fact_off", "Paused");
  const projectOf = (item: Fact) =>
    item.projectId === null
      ? everywhere
      : (known.find(({ id }) => id === item.projectId)?.name ?? "—");
  const failed = (error: unknown) => {
    report(error);
    list.reload();
  };
  const save = (item: Fact | "new", content: string) =>
    void (
      item === "new"
        ? send(PATH, "POST", { content })
        : send(`${PATH}/${item.id}`, "PATCH", { content })
    ).then(list.reload, failed);
  const pause = (items: readonly Fact[], enabled: boolean) =>
    void runAll(items, ({ id }) =>
      send(`${PATH}/${id}`, "PATCH", { enabled }),
    ).then(list.reload, failed);
  const remove = (items: readonly Fact[]) => {
    const gone = new Set(items.map(({ id }) => id));
    list.change((data) => ({
      items: data.items.filter(({ id }) => !gone.has(id)),
    }));
    void runAll(items, ({ id }) => send(`${PATH}/${id}`, "DELETE")).then(
      () =>
        notify(text("fact_forgotten", "Forgotten"), {
          label: text("undo", "Undo"),
          run: () =>
            void runAll(items, ({ content, enabled, projectId }) =>
              send(PATH, "POST", {
                content,
                enabled,
                ...(projectId === null ? {} : { projectId }),
              }),
            ).then(list.reload, failed),
        }),
      failed,
    );
  };
  const add = (
    <Action onClick={() => setEditing("new")}>
      <WorkspaceIcon name="plus" size={16} />
      {text("add", "Add")}
    </Action>
  );
  return (
    <State loading={list.loading} error={list.error} retry={list.refresh}>
      {list.data && (
        <RecordList
          id="facts"
          label={text("facts", "Facts")}
          items={list.data.items}
          keyOf={(item) => String(item.id)}
          nameOf={(item) => item.content}
          columns={[
            {
              id: "fact",
              label: text("fact", "Fact"),
              value: (item) => item.content,
              show: (item) => <span title={item.content}>{item.content}</span>,
              fixed: true,
            },
            {
              id: "project",
              label: text("list_project", "Project"),
              value: projectOf,
              width: "minmax(5rem, 0.4fr)",
            },
            {
              id: "state",
              label: text("list_state", "State"),
              value: (item) => (item.enabled ? on : off),
            },
            {
              id: "date",
              label: text("list_added", "Added"),
              value: (item) => item.createdAt,
              show: (item) => moment(item.createdAt),
            },
          ]}
          filters={[
            {
              id: "project",
              label: text("list_project", "Project"),
              options: [
                {
                  id: "none",
                  label: everywhere,
                  match: (item) => item.projectId === null,
                },
                ...known.map(({ id, name }) => ({
                  id: String(id),
                  label: name,
                  match: (item: Fact) => item.projectId === id,
                })),
              ],
            },
            {
              id: "state",
              label: text("list_state", "State"),
              options: [
                { id: "on", label: on, match: (item) => item.enabled },
                { id: "off", label: off, match: (item) => !item.enabled },
              ],
            },
          ]}
          initial={{ sort: "date", down: true, hidden: ["state"] }}
          exportName="genyxo-memory"
          tools={add}
          onOpen={setEditing}
          menu={(item) => [
            {
              label: text("edit", "Edit"),
              icon: "edit",
              run: () => setEditing(item),
            },
            {
              label: text("copy", "Copy"),
              icon: "copy",
              run: () => void copyText(item.content).catch(report),
            },
            {
              label: item.enabled
                ? text("fact_pause", "Pause")
                : text("fact_resume", "Use again"),
              icon: item.enabled ? "pause" : "play",
              run: () => pause([item], !item.enabled),
            },
            {
              label: text("fact_forget", "Forget"),
              icon: "trash",
              danger: true,
              run: () => remove([item]),
            },
          ]}
          bulk={[
            {
              label: text("fact_pause", "Pause"),
              icon: "pause",
              allow: (item) => item.enabled,
              run: (items) => pause(items, false),
            },
            {
              label: text("fact_resume", "Use again"),
              icon: "play",
              allow: (item) => !item.enabled,
              run: (items) => pause(items, true),
            },
            {
              label: text("fact_forget", "Forget"),
              icon: "trash",
              danger: true,
              run: remove,
            },
          ]}
          empty={
            <>
              <p>
                {text(
                  "facts_empty",
                  "No facts yet. Genyxo adds them from chats, or add one yourself.",
                )}
              </p>
              {add}
            </>
          }
        />
      )}
      {editing && (
        <TextDialog
          title={
            editing === "new"
              ? text("fact_add", "Remember a fact")
              : text("fact_edit", "Edit the fact")
          }
          label={text("fact", "Fact")}
          rows={4}
          maxLength={2000}
          value={editing === "new" ? "" : editing.content}
          onSave={(content) => save(editing, content)}
          onClose={() => setEditing(null)}
        />
      )}
    </State>
  );
}
