"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { Select } from "@/shared/ui/Select";
import { Spinner } from "@/shared/ui/Spinner";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import {
  AGENT_MODELS,
  addAgentNote,
  decideAgentStep,
  followAgentRun,
  isActive,
  startAgentRun,
  type AgentNode,
  type AgentRun,
  type AgentStatus,
} from "../model/agent-run";
import "./workspace-pages.css";
import styles from "./agents-page.module.css";

const STATUS: Readonly<Record<AgentStatus, string>> = {
  queued: "Waiting",
  running: "Working",
  awaiting_approval: "Needs your answer",
  completed: "Done",
  budget_exceeded: "Stopped at the limit",
  rejected: "Declined",
  approval_timeout: "No answer in time",
  failed: "Failed",
  cancelled: "Cancelled",
};
const EXAMPLES = [
  ["compare", "Compare the prices of three project management services and make a table with sources."],
  ["research", "Collect the main changes in EU rules for online shops this year and write a one page summary."],
  ["check", "Open my landing page, list broken links and unclear texts, and suggest better wording."],
] as const;
const NOTE_KEY = /^[\p{L}\p{N} _.-]{1,80}$/u;

export function WorkspaceAgentsPage() {
  const { t } = useLanguage();
  const [run, setRun] = useState<AgentRun | null>(null);
  const [selected, setSelected] = useState("");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState<string>(AGENT_MODELS[0].id);
  const [helpers, setHelpers] = useState("3");
  const [browser, setBrowser] = useState(true);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => stop.current?.(), []);

  const statusText = (status: AgentStatus) => t(`agents.status_${status}`, STATUS[status]);
  const unavailable = t(
    "agents.unavailable",
    "The agents could not start. They may be turned off on this server. Nothing was done.",
  );
  const notSaved = t("agents.not_saved", "The change was not saved. Try again.");

  const start = async (event: FormEvent) => {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || starting) return;
    setStarting(true);
    setProblem("");
    try {
      const next = await startAgentRun({ prompt: text, model, helpers: Number(helpers), browser });
      stop.current?.();
      setRun(next);
      setSelected(next.rootNodeId);
      setPrompt("");
      stop.current = followAgentRun(next.runId, setRun, () =>
        setProblem(t("agents.lost", "The connection was lost. The agents keep working on the server.")),
      );
    } catch {
      setProblem(unavailable);
    } finally {
      setStarting(false);
    }
  };
  const decide = async (toolCallId: string, approved: boolean) => {
    if (!run) return;
    setProblem("");
    try {
      await decideAgentStep(run.runId, toolCallId, approved);
    } catch {
      setProblem(notSaved);
    }
  };
  const addNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const note = {
      key: String(data.get("key")).trim(),
      value: String(data.get("value")).trim(),
    };
    if (!run || !NOTE_KEY.test(note.key) || !note.value) return;
    setProblem("");
    try {
      await addAgentNote(run.runId, note);
      setRun((now) => now && { ...now, scratchpad: { ...now.scratchpad, [note.key]: note } });
      form.reset();
    } catch {
      setProblem(notSaved);
    }
  };

  const lead = run?.nodes.find((node) => node.id === run.rootNodeId) ?? run?.nodes[0];
  const team = run?.nodes.filter((node) => node.id !== lead?.id) ?? [];
  const current = run?.nodes.find((node) => node.id === selected) ?? lead;
  const results = run?.artifacts.filter(
    (item) => !current || current.id === lead?.id || item.producerNodeId === current.id,
  );
  const notes = Object.values(run?.scratchpad ?? {});

  const card = (node: AgentNode) => (
    <button
      type="button"
      className={styles.agent}
      aria-pressed={current?.id === node.id}
      onClick={() => setSelected(node.id)}
    >
      <span className={styles.status} data-status={node.status}>
        {statusText(node.status)}
      </span>
      <strong>{node.label}</strong>
      <span>{node.outputSummary || node.promptSummary}</span>
    </button>
  );

  return (
    <section className={`wp-page ${styles.page}`} aria-labelledby="agents-title">
      <header className={styles.head}>
        <h1 id="agents-title">{t("agents.title", "Agents")}</h1>
        <p>
          {t(
            "agents.lead",
            "Give one task to several agents. They split the work, search and open pages, and bring back one result.",
          )}
        </p>
      </header>

      <form className={styles.composer} onSubmit={(event) => void start(event)}>
        <label htmlFor="agents-task">{t("agents.task", "Task")}</label>
        <textarea
          ref={field}
          id="agents-task"
          rows={4}
          maxLength={16_000}
          value={prompt}
          placeholder={t("agents.placeholder", "What should be done, and what result do you need?")}
          onChange={(event) => setPrompt(event.target.value)}
        />
        <div className={styles.options}>
          <Select
            aria-label={t("agents.model", "Model")}
            value={model}
            onChange={(event) => setModel(event.target.value)}
          >
            {AGENT_MODELS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("agents.team", "Number of agents")}
            value={helpers}
            onChange={(event) => setHelpers(event.target.value)}
          >
            <option value="0">{t("agents.single", "One agent")}</option>
            {["2", "3", "4"].map((count) => (
              <option key={count} value={count}>
                {t("agents.several", "Agents working together: {count}").replace("{count}", count)}
              </option>
            ))}
          </Select>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={browser}
              onChange={(event) => setBrowser(event.target.checked)}
            />
            {t("agents.browser", "May open web pages")}
          </label>
          <button
            type="submit"
            className={styles.start}
            disabled={starting || !prompt.trim()}
            aria-busy={starting}
          >
            {starting && <Spinner size="sm" />}
            {starting ? t("agents.starting", "Starting") : t("agents.start", "Start")}
          </button>
        </div>
      </form>

      {problem && (
        <p className="wp-error" role="alert">
          {problem}
        </p>
      )}

      {!run && (
        <div className="wp-state">
          <span className="gx-state-icon">
            <WorkspaceIcon name="branch" size={28} />
          </span>
          <h2>{t("agents.empty", "No task yet")}</h2>
          <p>
            {t(
              "agents.empty_hint",
              "After you start a task, you will see here what each agent is doing and what it found. Try one of these.",
            )}
          </p>
          <ul className={styles.examples}>
            {EXAMPLES.map(([id, fallback]) => {
              const text = t(`agents.example_${id}`, fallback);
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => {
                      setPrompt(text);
                      field.current?.focus();
                    }}
                  >
                    {text}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {run && lead && (
        <div className={styles.run} aria-busy={isActive(run.status)}>
          <p role="status" className={styles.status} data-status={run.status}>
            {statusText(run.status)}
          </p>
          <div className={styles.team}>
            {card(lead)}
            {team.length > 0 && (
              <ul>
                {team.map((node) => (
                  <li key={node.id}>{card(node)}</li>
                ))}
              </ul>
            )}
          </div>
          {run.nodes.map(
            (node) =>
              node.status === "awaiting_approval" &&
              node.pendingApprovalToolCallId && (
                <div key={node.id} className={styles.ask}>
                  <p>
                    <strong>{node.label}</strong>
                    <span>{node.promptSummary}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => void decide(node.pendingApprovalToolCallId ?? "", false)}
                  >
                    {t("agents.decline", "Decline")}
                  </button>
                  <button
                    type="button"
                    className={styles.start}
                    onClick={() => void decide(node.pendingApprovalToolCallId ?? "", true)}
                  >
                    {t("agents.approve", "Allow")}
                  </button>
                </div>
              ),
          )}
          {current && (
            <section className={styles.block} aria-labelledby="agents-steps">
              <h2 id="agents-steps">{current.label}</h2>
              <p>{current.error || current.outputSummary || current.promptSummary}</p>
              {current.computerUseLog.length > 0 && (
                <ol>
                  {current.computerUseLog.map((step) => (
                    <li key={step.actionId}>
                      <strong>{step.title || step.url}</strong>
                      <span>{step.summary}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
          {results && results.length > 0 && (
            <section className={styles.block} aria-labelledby="agents-results">
              <h2 id="agents-results">{t("agents.results", "Results")}</h2>
              {results.map((item) => (
                <details key={item.id}>
                  <summary>
                    <strong>{item.name}</strong>
                    <span>{item.summary}</span>
                  </summary>
                  {item.content && <pre tabIndex={0}>{item.content}</pre>}
                </details>
              ))}
            </section>
          )}
          <section className={styles.block} aria-labelledby="agents-notes">
            <h2 id="agents-notes">{t("agents.notes", "Shared notes")}</h2>
            <p>{t("agents.notes_hint", "Every agent in this task can read them.")}</p>
            {notes.length > 0 && (
              <ul>
                {notes.map((note) => (
                  <li key={note.key}>
                    <strong>{note.key}</strong>
                    <span>{note.value}</span>
                  </li>
                ))}
              </ul>
            )}
            {isActive(run.status) && (
              <form className={styles.note} onSubmit={(event) => void addNote(event)}>
                <input
                  name="key"
                  required
                  maxLength={80}
                  aria-label={t("agents.note_name", "Note name")}
                  placeholder={t("agents.note_name", "Note name")}
                />
                <input
                  name="value"
                  required
                  maxLength={16_000}
                  aria-label={t("agents.note_text", "Note text")}
                  placeholder={t("agents.note_text", "Note text")}
                />
                <button type="submit">{t("agents.note_add", "Add")}</button>
              </form>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
