"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import "./agents-page.css";

type SubAgentRole =
  | "orchestrator"
  | "researcher"
  | "browser"
  | "coder"
  | "analyst"
  | "reviewer"
  | "custom";

type AgentNodeStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "budget_exceeded"
  | "rejected"
  | "approval_timeout"
  | "failed"
  | "cancelled";

interface ComputerUseObservation {
  actionId: string;
  type: string;
  ok: boolean;
  url?: string;
  title?: string;
  summary: string;
  screenshotArtifactId?: string;
  x?: number;
  y?: number;
  durationMs: number;
  tokensSavedBySummary?: number;
  timestamp: string;
  error?: string;
}

interface ScratchpadEntry {
  key: string;
  value: string;
  summary?: string;
  authorNodeId: string;
  revision: number;
  contentHash: string;
  tokenCount: number;
  updatedAt: string;
}

interface ArtifactRecord {
  id: string;
  name: string;
  kind: "screenshot" | "code" | "document" | "data" | "dom_snapshot" | "log";
  mimeType: string;
  summary: string;
  content?: string;
  url?: string;
  producerNodeId: string;
  sizeBytes: number;
  tokenEstimate: number;
  createdAt: string;
}

interface ExecutionGraphNode {
  id: string;
  parentId: string | null;
  workflowId: string;
  role: SubAgentRole;
  label: string;
  status: AgentNodeStatus;
  model: string;
  promptSummary: string;
  stepsExecuted: number;
  tokensUsed: number;
  tokenBudget: number;
  tokensSaved: number;
  startedAt: string;
  completedAt?: string;
  pendingApprovalToolCallId?: string | null;
  computerUseLog: ComputerUseObservation[];
  artifactIds: string[];
  scratchpadKeysWritten: string[];
  outputSummary?: string;
  error?: string;
}

interface ExecutionGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: "spawn" | "data" | "artifact" | "merge";
  label?: string;
}

interface ExecutionGraphSnapshot {
  runId: string;
  status: AgentNodeStatus;
  rootNodeId: string;
  nodes: ExecutionGraphNode[];
  edges: ExecutionGraphEdge[];
  scratchpad: Record<string, ScratchpadEntry>;
  artifacts: ArtifactRecord[];
  totalTokensUsed: number;
  totalTokenBudget: number;
  tokensSaved: number;
  computerUseCount: number;
  updatedAt: string;
}

const MODEL_OPTIONS = [
  {
    id: "google/gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    tier: "Low",
    isNew: true,
    icon: "✦",
  },
  {
    id: "google/gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    tier: "Medium",
    isNew: false,
    icon: "✦",
  },
  {
    id: "anthropic/claude-sonnet-4",
    name: "Claude Sonnet",
    tier: "Medium",
    isNew: false,
    icon: "✳",
  },
] as const;

const PRESETS = [
  {
    label: "Live UI & Pricing Audit",
    prompt:
      "Open the live pricing page in Computer Use, extract tier limits, verify calculations in sandbox, and produce a compact comparison report.",
  },
  {
    label: "Full-Stack Sandbox Verify",
    prompt:
      "Fan out parallel coder, browser, and researcher sub-agents to audit API latency, run sandbox assertions, and merge findings into a JSON artifact.",
  },
  {
    label: "Deep Research + Synthesis",
    prompt:
      "Run 3 parallel sub-agents with shared scratchpad compaction to gather specs, cross-check constraints, and synthesize an executive brief.",
  },
];

function createInitialPreviewGraph(): ExecutionGraphSnapshot {
  const now = new Date().toISOString();
  return {
    runId: "preview-ready",
    status: "completed",
    rootNodeId: "root-orchestrator",
    nodes: [
      {
        id: "root-orchestrator",
        parentId: null,
        workflowId: "agent-run-preview-ready",
        role: "orchestrator",
        label: "Orchestrator",
        status: "completed",
        model: "google/gemini-2.5-flash",
        promptSummary:
          "Audit live pricing viewport, verify tier math in sandbox, and synthesize report.",
        stepsExecuted: 2,
        tokensUsed: 520,
        tokenBudget: 32_000,
        tokensSaved: 1240,
        startedAt: now,
        completedAt: now,
        computerUseLog: [],
        artifactIds: [],
        scratchpadKeysWritten: ["mission"],
        outputSummary:
          "Synthesized 3 parallel child workflows with 3 artifacts and 5,180 tokens saved.",
      },
      {
        id: "sub-browser",
        parentId: "root-orchestrator",
        workflowId: "agent-run-preview-ready-sub-browser",
        role: "browser",
        label: "Browser Computer-Use",
        status: "completed",
        model: "google/gemini-2.5-flash",
        promptSummary: "Navigate to pricing page, click Pro tab, extract compact DOM.",
        stepsExecuted: 2,
        tokensUsed: 490,
        tokenBudget: 10_000,
        tokensSaved: 1960,
        startedAt: now,
        completedAt: now,
        computerUseLog: [
          {
            actionId: "cu-1",
            type: "navigate",
            ok: true,
            url: "https://genyxo.ai/pricing",
            title: "Pricing — Genyxo",
            summary:
              "Loaded pricing page; compacted 18kB DOM into 14 interactive nodes.",
            x: 540,
            y: 260,
            durationMs: 310,
            tokensSavedBySummary: 1180,
            timestamp: now,
          },
          {
            actionId: "cu-2",
            type: "click",
            ok: true,
            url: "https://genyxo.ai/pricing#annual",
            title: "Pricing — Annual Toggle",
            summary: "Clicked Annual billing toggle at (540, 260); captured 3 tiers.",
            x: 680,
            y: 210,
            durationMs: 145,
            tokensSavedBySummary: 780,
            timestamp: now,
          },
        ],
        artifactIds: ["art-dom-1"],
        scratchpadKeysWritten: ["browser_findings"],
        outputSummary: "Extracted 3 pricing tiers and saved viewport DOM snapshot.",
      },
      {
        id: "sub-researcher",
        parentId: "root-orchestrator",
        workflowId: "agent-run-preview-ready-sub-researcher",
        role: "researcher",
        label: "Context Researcher",
        status: "completed",
        model: "google/gemini-2.5-flash",
        promptSummary: "Cross-check credit limits and workspace policies.",
        stepsExecuted: 2,
        tokensUsed: 380,
        tokenBudget: 10_000,
        tokensSaved: 920,
        startedAt: now,
        completedAt: now,
        computerUseLog: [],
        artifactIds: ["art-brief-1"],
        scratchpadKeysWritten: ["researcher_findings"],
        outputSummary: "Verified policy constraints with deduplicated scratchpad slice.",
      },
      {
        id: "sub-coder",
        parentId: "root-orchestrator",
        workflowId: "agent-run-preview-ready-sub-coder",
        role: "coder",
        label: "Sandbox Verifier",
        status: "completed",
        model: "google/gemini-2.5-flash",
        promptSummary: "Run Python sandbox assertions on tier discounts.",
        stepsExecuted: 2,
        tokensUsed: 410,
        tokenBudget: 10_000,
        tokensSaved: 1060,
        startedAt: now,
        completedAt: now,
        computerUseLog: [
          {
            actionId: "cu-3",
            type: "eval_sandbox",
            ok: true,
            url: "sandbox://python-3.13/verify.py",
            title: "Sandbox Execution",
            summary: "Executed 6/6 pricing assertions cleanly (0 errors).",
            x: 420,
            y: 310,
            durationMs: 220,
            tokensSavedBySummary: 1060,
            timestamp: now,
          },
        ],
        artifactIds: ["art-json-1"],
        scratchpadKeysWritten: ["coder_findings"],
        outputSummary: "Generated verified comparison JSON artifact.",
      },
    ],
    edges: [
      { id: "e1", from: "root-orchestrator", to: "sub-browser", kind: "spawn", label: "browser" },
      { id: "e2", from: "root-orchestrator", to: "sub-researcher", kind: "spawn", label: "researcher" },
      { id: "e3", from: "root-orchestrator", to: "sub-coder", kind: "spawn", label: "coder" },
      { id: "e4", from: "sub-browser", to: "root-orchestrator", kind: "artifact", label: "1 artifact" },
      { id: "e5", from: "sub-researcher", to: "root-orchestrator", kind: "artifact", label: "1 artifact" },
      { id: "e6", from: "sub-coder", to: "root-orchestrator", kind: "artifact", label: "1 artifact" },
    ],
    scratchpad: {
      mission: {
        key: "mission",
        value: "Audit live pricing viewport, verify tier math in sandbox, and synthesize report.",
        summary: "Audit pricing viewport + sandbox verify + synthesize.",
        authorNodeId: "root-orchestrator",
        revision: 1,
        contentHash: "a19f4c02",
        tokenCount: 18,
        updatedAt: now,
      },
      browser_findings: {
        key: "browser_findings",
        value: "Starter $0, Pro $20/mo ($16 annual), Team $45/mo ($36 annual).",
        summary: "3 tiers extracted via compact accessibility tree.",
        authorNodeId: "sub-browser",
        revision: 1,
        contentHash: "b73e91aa",
        tokenCount: 16,
        updatedAt: now,
      },
      coder_findings: {
        key: "coder_findings",
        value: "Annual discount verified at exactly 20.0% across Pro and Team tiers.",
        summary: "20% annual discount verified in Python sandbox.",
        authorNodeId: "sub-coder",
        revision: 1,
        contentHash: "c08d22ef",
        tokenCount: 15,
        updatedAt: now,
      },
    },
    artifacts: [
      {
        id: "art-dom-1",
        name: "pricing-dom-snapshot.json",
        kind: "dom_snapshot",
        mimeType: "application/json",
        summary: "Compact accessibility tree (14 nodes) passed by reference.",
        content: JSON.stringify(
          { url: "https://genyxo.ai/pricing", tiers: ["Starter", "Pro", "Team"], discount: "20%" },
          null,
          2,
        ),
        producerNodeId: "sub-browser",
        sizeBytes: 412,
        tokenEstimate: 1450,
        createdAt: now,
      },
      {
        id: "art-json-1",
        name: "verification-report.json",
        kind: "data",
        mimeType: "application/json",
        summary: "Sandbox math verification output (6/6 passed).",
        content: JSON.stringify(
          { assertions: 6, passed: 6, annualDiscountPct: 20, verified: true },
          null,
          2,
        ),
        producerNodeId: "sub-coder",
        sizeBytes: 248,
        tokenEstimate: 980,
        createdAt: now,
      },
      {
        id: "art-brief-1",
        name: "research-brief.md",
        kind: "document",
        mimeType: "text/markdown",
        summary: "Executive synthesis brief with policy references.",
        content: "# Pricing & Policy Audit\n\n- All 3 tiers verified against live viewport.\n- 20% annual discount confirmed in sandbox.\n- 74% token reduction via scratchpad compaction.",
        producerNodeId: "sub-researcher",
        sizeBytes: 310,
        tokenEstimate: 840,
        createdAt: now,
      },
    ],
    totalTokensUsed: 1800,
    totalTokenBudget: 32_000,
    tokensSaved: 5180,
    computerUseCount: 3,
    updatedAt: now,
  };
}

function formatTokens(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

const agentCopy = {
  en: ["Agents", "Describe your goal. Assign tasks to agents and review their results here.", "Example task", "Run details", "What should the agents do?"],
  uk: ["Агенти", "Опишіть мету, доручіть завдання агентам і перевірте результати.", "Приклад завдання", "Деталі запуску", "Що мають зробити агенти?"],
  es: ["Agentes", "Describe tu objetivo, asigna tareas y revisa los resultados.", "Tarea de ejemplo", "Detalles de ejecución", "¿Qué deben hacer los agentes?"],
  de: ["Agenten", "Beschreibe dein Ziel, verteile Aufgaben und prüfe die Ergebnisse.", "Beispielaufgabe", "Ausführungsdetails", "Was sollen die Agenten tun?"],
  fr: ["Agents", "Décrivez votre objectif, confiez des tâches aux agents et consultez les résultats.", "Exemple de tâche", "Détails de l’exécution", "Que doivent faire les agents ?"],
};
export function WorkspaceAgentsPage() {
  const { lang } = useLanguage();
  const copy = agentCopy[lang as keyof typeof agentCopy] ?? agentCopy.en;
  const [graph, setGraph] = useState<ExecutionGraphSnapshot>(createInitialPreviewGraph);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("sub-browser");
  const [inspectorTab, setInspectorTab] = useState<"computer" | "scratchpad" | "artifacts">(
    "computer",
  );
  const [prompt, setPrompt] = useState("");
  const [launching, setLaunching] = useState(false);
  const [modeLabel, setModeLabel] = useState<"temporal" | "local" | "preview">("preview");
  const [selectedModel, setSelectedModel] = useState<string>(MODEL_OPTIONS[0].id);
  const [orchestrationEnabled, setOrchestrationEnabled] = useState<boolean>(true);
  const [subAgentsEnabled, setSubAgentsEnabled] = useState<boolean>(true);
  const [subAgentCount, setSubAgentCount] = useState<number>(3);
  const [computerUseEnabled, setComputerUseEnabled] = useState<boolean>(true);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [orchSubmenuOpen, setOrchSubmenuOpen] = useState<boolean>(false);
  const [padKey, setPadKey] = useState("");
  const [padValue, setPadValue] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setOrchSubmenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setOrchSubmenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const activeModelObj = useMemo(
    () => MODEL_OPTIONS.find((m) => m.id === selectedModel) ?? MODEL_OPTIONS[0],
    [selectedModel],
  );

  const estimatedTokenMultiplier = useMemo(() => {
    if (!orchestrationEnabled || !subAgentsEnabled) return "1.0x";
    if (subAgentCount <= 2) return "~1.6x";
    if (subAgentCount === 3) return "~2.1x";
    return "~2.6x";
  }, [orchestrationEnabled, subAgentsEnabled, subAgentCount]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? graph.nodes[0],
    [graph.nodes, selectedNodeId],
  );

  // Layered DAG layout calculation
  const layout = useMemo(() => {
    const root = graph.nodes.find((n) => n.id === graph.rootNodeId) ?? graph.nodes[0];
    const children = graph.nodes.filter((n) => n.id !== root?.id);
    const nodeWidth = 228;
    const nodeHeight = 128;
    const colGap = 28;
    const totalChildWidth =
      children.length * nodeWidth + Math.max(0, children.length - 1) * colGap;
    const canvasWidth = Math.max(760, totalChildWidth + 64);

    const positions = new Map<string, { x: number; y: number }>();
    if (root) {
      positions.set(root.id, {
        x: Math.round((canvasWidth - nodeWidth) / 2),
        y: 22,
      });
    }

    const startX = Math.round((canvasWidth - totalChildWidth) / 2);
    children.forEach((child, idx) => {
      positions.set(child.id, {
        x: startX + idx * (nodeWidth + colGap),
        y: 230,
      });
    });

    return { positions, canvasWidth, nodeWidth, nodeHeight };
  }, [graph.nodes, graph.rootNodeId]);

  const tokenEfficiencyPct = useMemo(() => {
    const gross = graph.totalTokensUsed + graph.tokensSaved;
    if (gross <= 0) return 0;
    return Math.round((graph.tokensSaved / gross) * 100);
  }, [graph.totalTokensUsed, graph.tokensSaved]);

  const activeSubAgents = useMemo(
    () =>
      graph.nodes.filter(
        (n) => n.id !== graph.rootNodeId && n.status === "running",
      ).length,
    [graph.nodes, graph.rootNodeId],
  );

  const launchRun = useCallback(
    async (missionPrompt: string) => {
      const trimmed = missionPrompt.trim();
      if (!trimmed || launching) return;
      setLaunching(true);
      eventSourceRef.current?.close();

      try {
        const res = await fetch("/api/agents/runs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            prompt: trimmed,
            model: selectedModel,
            maxSteps: 10,
            maxTokens: 32_000,
            orchestrationEnabled,
            subAgentsEnabled: orchestrationEnabled && subAgentsEnabled,
            maxParallelSubAgents: subAgentCount,
            computerUseEnabled,
          }),
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = (await res.json()) as {
          runId: string;
          mode: "temporal" | "local";
          snapshot: ExecutionGraphSnapshot;
        };
        setModeLabel(data.mode);
        setGraph(data.snapshot);
        setSelectedNodeId(data.snapshot.rootNodeId);
        setPrompt("");

        const es = new EventSource(`/api/agents/runs/${data.runId}/stream`, {
          withCredentials: true,
        });
        eventSourceRef.current = es;
        es.onmessage = (evt) => {
          try {
            const next = JSON.parse(evt.data) as ExecutionGraphSnapshot;
            setGraph(next);
            if (
              next.status === "completed" ||
              next.status === "failed" ||
              next.status === "rejected" ||
              next.status === "budget_exceeded"
            ) {
              es.close();
            }
          } catch {
            // ignore malformed event
          }
        };
        es.onerror = () => {
          es.close();
        };
      } catch {
        // Offline / unauthenticated preview fallback: run local animated multi-agent or single-agent demo
        setModeLabel("preview");
        const base = createInitialPreviewGraph();
        base.runId = `sim-${Date.now().toString(36).slice(-5)}`;
        base.status = "running";
        base.nodes[0].promptSummary = trimmed;
        base.nodes[0].model = selectedModel;
        base.nodes[0].status = "running";
        if (!orchestrationEnabled || !subAgentsEnabled) {
          base.nodes = [base.nodes[0]];
          base.nodes[0].label = "Single Agent";
          base.edges = [];
          base.artifacts = base.artifacts.slice(0, 1);
          base.totalTokensUsed = 470;
          base.tokensSaved = 1180;
        } else {
          const allowedChildren = base.nodes.slice(1, 1 + subAgentCount);
          base.nodes = [base.nodes[0], ...allowedChildren];
          const allowedIds = new Set(base.nodes.map((n) => n.id));
          base.edges = base.edges.filter(
            (e) => allowedIds.has(e.from) && allowedIds.has(e.to),
          );
          base.nodes.slice(1).forEach((n) => {
            n.status = "running";
            n.model = selectedModel;
            n.tokensUsed = 120;
          });
        }
        base.scratchpad.mission.value = trimmed;
        setGraph({ ...base });
        setSelectedNodeId(base.nodes[base.nodes.length - 1]?.id || base.rootNodeId);
        setPrompt("");

        setTimeout(() => {
          setGraph((prev) => ({
            ...prev,
            status: "completed",
            nodes: prev.nodes.map((n) => ({
              ...n,
              status: "completed",
              tokensUsed: n.id === prev.rootNodeId ? 470 : 410,
            })),
          }));
        }, 1100);
      } finally {
        setLaunching(false);
      }
    },
    [
      launching,
      selectedModel,
      orchestrationEnabled,
      subAgentsEnabled,
      subAgentCount,
      computerUseEnabled,
    ],
  );

  const handleDecision = async (toolCallId: string, approved: boolean) => {
    try {
      await fetch(`/api/agents/runs/${graph.runId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ toolCallId, approved }),
      });
    } catch {
      // ignore in preview mode
    }
  };

  const handleScratchpadInject = async (e: React.FormEvent) => {
    e.preventDefault();
    const k = padKey.trim();
    const v = padValue.trim();
    if (!k || !v) return;

    const now = new Date().toISOString();
    const localEntry: ScratchpadEntry = {
      key: k,
      value: v,
      summary: v.slice(0, 140),
      authorNodeId: "human",
      revision: (graph.scratchpad[k]?.revision ?? 0) + 1,
      contentHash: Math.abs(v.length * 2654435761).toString(16).slice(0, 8),
      tokenCount: Math.max(1, Math.ceil(v.length / 4)),
      updatedAt: now,
    };

    setGraph((prev) => ({
      ...prev,
      scratchpad: { ...prev.scratchpad, [k]: localEntry },
      updatedAt: now,
    }));
    setPadKey("");
    setPadValue("");

    if (modeLabel !== "preview") {
      await fetch(`/api/agents/runs/${graph.runId}/scratchpad`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ key: k, value: v }),
      }).catch(() => undefined);
    }
  };

  const copyArtifact = (art: ArtifactRecord) => {
    if (!art.content) return;
    navigator.clipboard?.writeText(art.content).catch(() => undefined);
    setCopiedId(art.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const latestObservation = useMemo(() => {
    if (selectedNode?.computerUseLog?.length) {
      return selectedNode.computerUseLog[selectedNode.computerUseLog.length - 1];
    }
    for (const n of graph.nodes) {
      if (n.computerUseLog.length) {
        return n.computerUseLog[n.computerUseLog.length - 1];
      }
    }
    return null;
  }, [selectedNode, graph.nodes]);

  const allComputerUseLogs = useMemo(() => {
    if (selectedNode?.computerUseLog?.length) {
      return selectedNode.computerUseLog;
    }
    return graph.nodes.flatMap((n) => n.computerUseLog);
  }, [selectedNode, graph.nodes]);

  return (
    <div className="ag-page">
      {/* Header */}
      <header className="ag-header">
        <div className="ag-title-group">
          <h1 className="ag-title">{copy[0]}</h1>
          <p className="ag-subtitle">{copy[1]}</p>
        </div>
        <span className="ag-mode-badge">
          {modeLabel === "temporal"
            ? "Temporal Live"
            : modeLabel === "local"
              ? "Local Parallel Engine"
              : copy[2]}
        </span>
      </header>

      {/* Token & AI Optimization Telemetry Strip */}
      <details className="ag-details" key={modeLabel} open={modeLabel !== "preview"}>
        <summary>{copy[3]}</summary>
        {modeLabel !== "preview" && <code>{graph.runId}</code>}
      <section className="ag-telemetry" aria-label="Orchestration telemetry">
        <div className="ag-kpi">
          <span className="ag-kpi-label">Workflow Status</span>
          <span className="ag-kpi-value">
            <span className={`ag-status-dot ${graph.status}`} />
            {graph.status.replace("_", " ")}
          </span>
        </div>
        <div className="ag-kpi">
          <span className="ag-kpi-label">Parallel Sub-Agents</span>
          <span className="ag-kpi-value">
            {Math.max(0, graph.nodes.length - 1)}
            <span className="ag-kpi-sub">
              {activeSubAgents > 0 ? `${activeSubAgents} active` : "synced"}
            </span>
          </span>
        </div>
        <div className="ag-kpi">
          <span className="ag-kpi-label">Tokens Used</span>
          <span className="ag-kpi-value">
            {formatTokens(graph.totalTokensUsed)}
            <span className="ag-kpi-sub">
              / {formatTokens(graph.totalTokenBudget)}
            </span>
          </span>
        </div>
        <div className="ag-kpi is-highlight">
          <span className="ag-kpi-label">Tokens Saved (AI Opt)</span>
          <span className="ag-kpi-value">
            {formatTokens(graph.tokensSaved)}
            <span className="ag-kpi-sub">{tokenEfficiencyPct}% saved</span>
          </span>
        </div>
        <div className="ag-kpi">
          <span className="ag-kpi-label">Computer Use Actions</span>
          <span className="ag-kpi-value">
            {graph.computerUseCount}
            <span className="ag-kpi-sub">{graph.artifacts.length} artifacts</span>
          </span>
        </div>
      </section>

      </details>

      {/* Mission Composer */}
      <form
        className="ag-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void launchRun(prompt);
        }}
      >
        <div className="ag-composer-row">
          {/* Cascading Model & Orchestrator Selector */}
          <div className="ag-picker" ref={pickerRef}>
            <button
              type="button"
              className="ag-picker-trigger"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <span className="ag-picker-spark">{activeModelObj.icon}</span>
              <span>
                {orchestrationEnabled && subAgentsEnabled
                  ? `Orchestrator · ${activeModelObj.name} (${subAgentCount}x)`
                  : `${activeModelObj.name} · Single`}
              </span>
              <span
                className={`ag-picker-cost${
                  orchestrationEnabled && subAgentsEnabled ? " is-multi" : ""
                }`}
              >
                {estimatedTokenMultiplier} tok
              </span>
            </button>

            {menuOpen && (
              <div className="ag-menu" role="menu">
                <div className="ag-menu-section-label">Model (Single Agent · 1x tokens)</div>
                {MODEL_OPTIONS.map((m) => {
                  const isDirectSelected =
                    (!orchestrationEnabled || !subAgentsEnabled) &&
                    selectedModel === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="menuitem"
                      className={`ag-menu-row${isDirectSelected ? " is-active" : ""}`}
                      onMouseEnter={() => setOrchSubmenuOpen(false)}
                      onClick={() => {
                        setSelectedModel(m.id);
                        setOrchestrationEnabled(false);
                        setSubAgentsEnabled(false);
                        setMenuOpen(false);
                        setOrchSubmenuOpen(false);
                      }}
                    >
                      <span className="ag-menu-row-main">
                        <span className="ag-picker-spark">{m.icon}</span>
                        <span>{m.name}</span>
                        <span className="ag-menu-tier">{m.tier}</span>
                        {m.isNew && <span className="ag-menu-new">New</span>}
                      </span>
                      {isDirectSelected ? (
                        <span className="ag-menu-check">✓</span>
                      ) : (
                        <span className="ag-menu-tier">1x</span>
                      )}
                    </button>
                  );
                })}

                <div className="ag-menu-divider" />

                {/* Orchestrator Row with Cascading Submenu */}
                <div
                  style={{ position: "relative" }}
                  onMouseEnter={() => setOrchSubmenuOpen(true)}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className={`ag-menu-row${
                      orchestrationEnabled && subAgentsEnabled ? " is-active" : ""
                    }`}
                    onClick={() => {
                      setOrchestrationEnabled(true);
                      setSubAgentsEnabled(true);
                      setOrchSubmenuOpen((o) => !o);
                    }}
                  >
                    <span className="ag-menu-row-main">
                      <span>Orchestrator</span>
                      <span className="ag-menu-tier">
                        {activeModelObj.name}
                      </span>
                      <span className="ag-menu-new">New</span>
                    </span>
                    <span className="ag-menu-chevron">›</span>
                  </button>

                  {orchSubmenuOpen && (
                    <div className="ag-submenu" role="menu">
                      <div className="ag-menu-section-label">Lead Model</div>
                      {MODEL_OPTIONS.map((m) => (
                        <button
                          key={`orch-${m.id}`}
                          type="button"
                          role="menuitem"
                          className={`ag-menu-row${
                            selectedModel === m.id && orchestrationEnabled
                              ? " is-active"
                              : ""
                          }`}
                          onClick={() => {
                            setSelectedModel(m.id);
                            setOrchestrationEnabled(true);
                            setSubAgentsEnabled(true);
                          }}
                        >
                          <span className="ag-menu-row-main">
                            <span className="ag-picker-spark">{m.icon}</span>
                            <span>{m.name}</span>
                            <span className="ag-menu-tier">{m.tier}</span>
                          </span>
                          {selectedModel === m.id && orchestrationEnabled && (
                            <span className="ag-menu-check">✓</span>
                          )}
                        </button>
                      ))}

                      <div className="ag-menu-divider" />
                      <div className="ag-menu-section-label">
                        Parallel Sub-Agents (Token Spend)
                      </div>
                      <div className="ag-sub-count-grid">
                        {[
                          { count: 0, label: "Off" },
                          { count: 2, label: "2x" },
                          { count: 3, label: "3x" },
                          { count: 4, label: "4x" },
                        ].map((opt) => {
                          const isSelected =
                            opt.count === 0
                              ? !subAgentsEnabled || !orchestrationEnabled
                              : orchestrationEnabled &&
                                subAgentsEnabled &&
                                subAgentCount === opt.count;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              className={`ag-sub-pill${
                                isSelected ? " is-selected" : ""
                              }`}
                              onClick={() => {
                                if (opt.count === 0) {
                                  setSubAgentsEnabled(false);
                                  setOrchestrationEnabled(false);
                                } else {
                                  setOrchestrationEnabled(true);
                                  setSubAgentsEnabled(true);
                                  setSubAgentCount(opt.count);
                                }
                              }}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <div
                        className="ag-toggle-row"
                        role="switch"
                        aria-checked={computerUseEnabled}
                        tabIndex={0}
                        onClick={() => setComputerUseEnabled((v) => !v)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setComputerUseEnabled((v) => !v);
                          }
                        }}
                      >
                        <span>Computer Use (Browser/Sandbox)</span>
                        <span
                          className={`ag-switch${computerUseEnabled ? " is-on" : ""}`}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="ag-menu-divider" />
                <div className="ag-menu-footer">
                  <span>
                    Estimated cost:{" "}
                    <strong>{estimatedTokenMultiplier} tokens</strong>
                  </span>
                  <span>
                    {orchestrationEnabled && subAgentsEnabled
                      ? `${subAgentCount} child workflows`
                      : "Economical"}
                  </span>
                </div>
              </div>
            )}
          </div>

          <input
            className="ag-input"
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={copy[4]}
            aria-label={copy[4]}
          />
          <button
            className="ag-btn-primary"
            type="submit"
            disabled={launching || !prompt.trim()}
          >
            {launching
              ? "Dispatching..."
              : orchestrationEnabled && subAgentsEnabled
                ? `Run ${subAgentCount} Sub-Agents`
                : "Run Single Agent"}
          </button>
        </div>
        <div className="ag-presets">
          <div className="ag-presets-left">
            <span className="ag-preset-label">Quick missions:</span>
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="ag-btn-ghost"
                onClick={() => void launchRun(preset.prompt)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </form>

      {/* Main Split Workspace */}
      <div className="ag-workspace">
        {/* Left: Visual Execution Graph (DAG) */}
        <section className="ag-graph-card" aria-label="Visual execution graph">
          <div className="ag-card-header">
            <span className="ag-card-title">Execution Graph (Temporal DAG)</span>
            <span className="ag-item-meta">
              Click any node to inspect viewport, scratchpad &amp; artifacts
            </span>
          </div>
          <div className="ag-graph-stage">
            <div
              className="ag-dag-canvas"
              style={{ width: `${layout.canvasWidth}px` }}
            >
              <svg className="ag-dag-svg" aria-hidden="true">
                {graph.edges.map((edge) => {
                  const fromPos = layout.positions.get(edge.from);
                  const toPos = layout.positions.get(edge.to);
                  if (!fromPos || !toPos) return null;

                  const isReturn = edge.kind === "merge" || edge.kind === "artifact";
                  const x1 = fromPos.x + layout.nodeWidth / 2 + (isReturn ? 24 : -12);
                  const y1 = isReturn ? fromPos.y : fromPos.y + layout.nodeHeight;
                  const x2 = toPos.x + layout.nodeWidth / 2 + (isReturn ? 24 : -12);
                  const y2 = isReturn ? toPos.y + layout.nodeHeight : toPos.y;
                  const midY = (y1 + y2) / 2;
                  const d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;

                  const targetNode = graph.nodes.find((n) => n.id === edge.to);
                  const isActive =
                    targetNode?.status === "running" || graph.status === "running";

                  return (
                    <path
                      key={edge.id}
                      d={d}
                      className={`ag-edge-path is-${edge.kind}${isActive ? " is-active" : ""}`}
                    />
                  );
                })}
              </svg>

              {graph.nodes.map((node) => {
                const pos = layout.positions.get(node.id) ?? { x: 24, y: 24 };
                const pct = Math.min(
                  100,
                  Math.round((node.tokensUsed / Math.max(1, node.tokenBudget)) * 100),
                );
                const isSelected = selectedNode?.id === node.id;

                return (
                  <div
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedNodeId(node.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedNodeId(node.id);
                      }
                    }}
                    className={`ag-node${isSelected ? " is-selected" : ""}${
                      node.status === "running" ? " is-running" : ""
                    }${node.status === "awaiting_approval" ? " is-awaiting" : ""}`}
                    style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
                  >
                    <div className="ag-node-top">
                      <span className="ag-role-pill">{node.role}</span>
                      <span
                        className={`ag-status-dot ${node.status}`}
                        title={node.status}
                      />
                    </div>
                    <h3 className="ag-node-title">{node.label}</h3>
                    <p className="ag-node-summary">
                      {node.outputSummary || node.promptSummary}
                    </p>
                    <div className="ag-node-metrics">
                      <span>{formatTokens(node.tokensUsed)} tok</span>
                      {node.tokensSaved > 0 && (
                        <span className="ag-saved-chip">
                          -{formatTokens(node.tokensSaved)} saved
                        </span>
                      )}
                    </div>
                    <div className="ag-token-bar">
                      <div
                        className="ag-token-bar-fill"
                        style={{ width: `${Math.max(6, pct)}%` }}
                      />
                    </div>
                    {node.status === "awaiting_approval" &&
                      node.pendingApprovalToolCallId && (
                        <div className="ag-approval-actions">
                          <button
                            type="button"
                            className="ag-approval-btn approve"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDecision(
                                node.pendingApprovalToolCallId!,
                                true,
                              );
                            }}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="ag-approval-btn reject"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDecision(
                                node.pendingApprovalToolCallId!,
                                false,
                              );
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Inspector (Computer Use | Shared Scratchpad | Artifacts) */}
        <aside className="ag-inspector" aria-label="Node inspector">
          <div className="ag-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "computer"}
              className={`ag-tab${inspectorTab === "computer" ? " is-active" : ""}`}
              onClick={() => setInspectorTab("computer")}
            >
              Computer Use
              <span className="ag-tab-count">{allComputerUseLogs.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "scratchpad"}
              className={`ag-tab${inspectorTab === "scratchpad" ? " is-active" : ""}`}
              onClick={() => setInspectorTab("scratchpad")}
            >
              Scratchpad
              <span className="ag-tab-count">
                {Object.keys(graph.scratchpad).length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "artifacts"}
              className={`ag-tab${inspectorTab === "artifacts" ? " is-active" : ""}`}
              onClick={() => setInspectorTab("artifacts")}
            >
              Artifacts
              <span className="ag-tab-count">{graph.artifacts.length}</span>
            </button>
          </div>

          <div className="ag-inspector-body">
            {inspectorTab === "computer" && (
              <>
                <div className="ag-viewport">
                  <div className="ag-viewport-chrome">
                    <div className="ag-chrome-dots">
                      <span />
                      <span />
                      <span />
                    </div>
                    <span className="ag-viewport-url">
                      {latestObservation?.url || "No active Computer Use viewport"}
                    </span>
                  </div>
                  <div className="ag-viewport-screen">
                    {latestObservation?.x != null && latestObservation?.y != null && (
                      <div
                        className="ag-crosshair"
                        style={{
                          left: `${Math.min(88, Math.max(12, (latestObservation.x / 1280) * 100))}%`,
                          top: `${Math.min(82, Math.max(16, (latestObservation.y / 720) * 100))}%`,
                        }}
                      />
                    )}
                    <div className="ag-viewport-caption">
                      <strong>{latestObservation?.type || "idle"}</strong>
                      {": "}
                      {latestObservation?.summary ||
                        "Launch a mission to watch live Computer Use actions."}
                    </div>
                  </div>
                </div>

                <div className="ag-list">
                  {allComputerUseLogs.map((obs) => (
                    <div key={obs.actionId} className="ag-item">
                      <div className="ag-item-head">
                        <span>
                          {obs.type} · {obs.title || "Viewport"}
                        </span>
                        <span className="ag-saved-chip">
                          -{formatTokens(obs.tokensSavedBySummary || 0)} tok
                        </span>
                      </div>
                      <div className="ag-item-body">{obs.summary}</div>
                      <div className="ag-item-meta">
                        {obs.durationMs}ms
                        {obs.x != null && obs.y != null
                          ? ` · (${obs.x}, ${obs.y})`
                          : ""}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {inspectorTab === "scratchpad" && (
              <>
                <div className="ag-list">
                  {Object.values(graph.scratchpad).map((entry) => (
                    <div key={entry.key} className="ag-item">
                      <div className="ag-item-head">
                        <span>{entry.key}</span>
                        <span className="ag-item-meta">
                          v{entry.revision} · {entry.authorNodeId} ·{" "}
                          {entry.tokenCount} tok
                        </span>
                      </div>
                      <div className="ag-item-body">{entry.value}</div>
                    </div>
                  ))}
                </div>

                <form className="ag-pad-form" onSubmit={handleScratchpadInject}>
                  <span className="ag-item-meta">
                    Inject / update shared scratchpad key (live signal)
                  </span>
                  <input
                    className="ag-pad-input"
                    type="text"
                    placeholder="Key (e.g. target_budget)"
                    value={padKey}
                    onChange={(e) => setPadKey(e.target.value)}
                  />
                  <input
                    className="ag-pad-input"
                    type="text"
                    placeholder="Value to share across all sub-agents..."
                    value={padValue}
                    onChange={(e) => setPadValue(e.target.value)}
                  />
                  <button type="submit" className="ag-btn-ghost">
                    Write to Shared Scratchpad
                  </button>
                </form>
              </>
            )}

            {inspectorTab === "artifacts" && (
              <div className="ag-list">
                {graph.artifacts.map((art) => (
                  <div key={art.id} className="ag-item">
                    <div className="ag-item-head">
                      <span>{art.name}</span>
                      <span className="ag-saved-chip">
                        ref · -{formatTokens(art.tokenEstimate)} tok
                      </span>
                    </div>
                    <div className="ag-item-meta">
                      {art.kind} · {art.producerNodeId} · {art.sizeBytes} B
                    </div>
                    <div className="ag-item-body">{art.summary}</div>
                    {art.content && (
                      <pre className="ag-code-preview">{art.content}</pre>
                    )}
                    {art.content && (
                      <button
                        type="button"
                        className="ag-btn-ghost"
                        onClick={() => copyArtifact(art)}
                      >
                        {copiedId === art.id ? "Copied" : "Copy Artifact"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
