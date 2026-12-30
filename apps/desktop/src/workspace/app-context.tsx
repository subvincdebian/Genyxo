import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AccountProfile } from "../native-workspace/account-data";
import { api } from "./api";
import { ArtifactStore } from "./artifact-store";
import type { ArtifactKind } from "./artifact-types";
import { ChatStore, HELPER, type Draft } from "./chat-store";
import { helpersOf } from "./helper-chats";
import type { Chat } from "./chat-state";
import type {
  ChatSection,
  Conversation,
  Models,
  OwnModel,
  Project,
  Rating,
  SkillView,
} from "./contracts";
import type { Usage } from "../native-workspace/account-data";
import { useDeleted } from "./restore";
import { linkFolder } from "./local-marks";
import { announce } from "./notices";
import { fileTab, joinSides, sides } from "./side-instance";
import { usePreferences } from "./preferences-context";
import { welcomeKey } from "./welcome-answers";
import { isOwnModel } from "./own-keys";
import { useFeedback } from "./ui";
import { meeting } from "./meeting-recorder";
import { forgetKept } from "./use-kept";
import { keepLayout } from "./local-marks";
import { change, firstVisit, visit, type Going } from "./visits";

export type SkillScope = SkillView | "personal";
export type PluginsLocation = Readonly<{
  page: "plugins";
  tab?: "connectors" | "skills";
  personal?: boolean;
  create?: boolean;
  scope?: SkillScope;
  list?: string;
  plugin?: string;
  settings?: boolean;
}>;
export type View =
  | Readonly<{ page: "chat"; key: string }>
  | Readonly<{ page: "project"; id: number }>
  | Readonly<{ page: "projects" }>
  | Readonly<{ page: "library" | "scheduled"; find?: string }>
  | PluginsLocation
  | Readonly<{ page: "code"; task?: string }>;
export type ProjectPatch = Partial<
  Pick<Project, "pinned" | "archived" | "unread" | "muted" | "repository">
>;
export type SettingsSpot = Readonly<{ id: string; sub?: string }>;
export type SettingsTab =
  | "general"
  | "appearance"
  | "pets"
  | "personalization"
  | "notifications"
  | "voice"
  | "keyboard"
  | "desktop"
  | "browser"
  | "code"
  | "capabilities"
  | "keys"
  | "data"
  | "wellbeing"
  | "account"
  | "security"
  | "archive"
  | "billing"
  | "usage"
  | "referrals"
  | "about";

export const chats = new ChatStore(api);
export const artifacts = new ArtifactStore(api);
joinSides(chats, artifacts);
const modelKey = "genyxo.desktop.model.v1";
const noOwnModels: readonly OwnModel[] = [];

type Workspace = Readonly<{
  chats: ChatStore;
  view: View;
  code: boolean;
  navigate: (view: View, going?: Going) => void;
  back: (() => void) | null;
  forward: (() => void) | null;
  newChat: (projectId?: number | null) => void;
  createFile: (kind: ArtifactKind) => void;
  prepareChat: (
    input: Readonly<{
      text?: string;
      skill?: Draft["skill"];
      projectId?: number | null;
    }>,
  ) => void;
  openConversation: (
    conversation: Pick<Conversation, "id" | "title" | "projectId">,
  ) => void;
  conversations: readonly Conversation[] | null;
  conversationsFailed: boolean;
  hasMoreConversations: boolean;
  loadMoreConversations: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  changeConversation: (
    id: number,
    patch: Partial<
      Pick<
        Conversation,
        "title" | "pinned" | "archived" | "projectId" | "unread" | "section"
      >
    >,
  ) => Promise<void>;
  deleteConversation: (
    conversation: Pick<Conversation, "id" | "title">,
  ) => void;
  sections: readonly ChatSection[];
  saveSections: (sections: readonly ChatSection[]) => Promise<void>;
  markMessage: (
    key: string,
    messageId: number,
    patch: Readonly<{ chapter?: string | null; rating?: Rating | null }>,
  ) => void;
  projects: readonly Project[] | null;
  projectsFailed: boolean;
  refreshProjects: () => Promise<void>;
  changeProject: (project: Project, patch: ProjectPatch) => Promise<void>;
  deleteProject: (project: Project) => void;
  deleteProjects: (projects: readonly Project[]) => void;
  models: Models | null;
  ownModels: readonly OwnModel[];
  setOwnModels: (models: readonly OwnModel[]) => void;
  model: string;
  setModel: (id: string) => void;
  setDefaultModel: (id: string | null) => void;
  profile: AccountProfile | null;
  profileFailed: boolean;
  refreshProfile: () => Promise<void>;
  credits: number | null;
  refreshCredits: () => Promise<Usage | null>;
  settings: SettingsTab | null;
  settingsSpot: SettingsSpot | null;
  openSettings: (tab: SettingsTab | null, spot?: SettingsSpot) => void;
  signOut: () => Promise<void>;
}>;
const WorkspaceContext = createContext<Workspace | null>(null);

const byActivity = (left: Conversation, right: Conversation) =>
  Number(right.pinned) - Number(left.pinned) ||
  right.lastActivityAt.localeCompare(left.lastActivityAt);

export function WorkspaceProvider({
  children,
  onSignedOut,
}: {
  children: ReactNode;
  onSignedOut: () => void;
}) {
  const { t } = usePreferences();
  const { notify, report } = useFeedback();
  const [history, setHistory] = useState(() =>
    firstVisit(
      isTauri() && getCurrentWindow().label === "code-window"
        ? { page: "code" }
        : { page: "chat", key: chats.create() },
    ),
  );
  const [conversations, setConversations] = useState<
    readonly Conversation[] | null
  >(null);
  const [conversationsFailed, setConversationsFailed] = useState(false);
  const [hasMoreConversations, setHasMore] = useState(false);
  const [projects, setProjects] = useState<readonly Project[] | null>(null);
  const [projectsFailed, setProjectsFailed] = useState(false);
  const [sections, setSections] = useState<readonly ChatSection[]>([]);
  const [models, setModels] = useState<Models | null>(null);
  const [ownModels, setOwnModels] = useState<readonly OwnModel[] | null>(null);
  const [model, chooseModel] = useState(
    () => localStorage.getItem(modelKey) ?? "auto",
  );
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [settingsSpot, setSettingsSpot] = useState<SettingsSpot | null>(null);
  const openSettings = useCallback(
    (tab: SettingsTab | null, spot?: SettingsSpot) => {
      setSettings(tab);
      if (spot || !tab) setSettingsSpot(spot ?? null);
    },
    [],
  );
  const loaded = useRef(0);
  const shareChange = useRef<() => void>(() => {});
  const usual = useRef<string | null>(null);

  const navigate = useCallback((view: View, going?: Going) => {
    setHistory((current) => visit(current, view, going));
  }, []);

  const refreshConversations = useCallback(async (nameId?: number | null) => {
    try {
      const page = await api.conversations({});
      if (nameId) {
        const chat = chats.find(nameId);
        const title = chat && chats.get(chat)?.title;
        if (
          title &&
          page.items.some((item) => item.id === nameId && !item.title)
        )
          void api.updateConversation(nameId, { title }).catch(() => {});
      }
      loaded.current = page.items.length;
      setConversations(page.items);
      setHasMore(page.hasMore);
      setConversationsFailed(false);
      for (const item of page.items)
        if (item.title) chats.rename(item.id, { title: item.title });
    } catch {
      setConversationsFailed(true);
    }
  }, []);

  const loadMoreConversations = useCallback(async () => {
    const page = await api.conversations({ offset: loaded.current });
    loaded.current += page.items.length;
    setHasMore(page.hasMore);
    setConversations((current) => {
      const known = new Set(current?.map((item) => item.id));
      return [
        ...(current ?? []),
        ...page.items.filter((item) => !known.has(item.id)),
      ];
    });
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      setProjects((await api.projects()).items);
      setProjectsFailed(false);
    } catch (error) {
      setProjectsFailed(true);
      throw error;
    }
  }, []);

  const changeProject = useCallback<Workspace["changeProject"]>(
    async (project, patch) => {
      const apply = (values: ProjectPatch) =>
        setProjects(
          (current) =>
            current?.map((item) =>
              item.id === project.id ? { ...item, ...values } : item,
            ) ?? null,
        );
      apply(patch);
      try {
        await api.saveProject({ id: project.id, ...patch });
      } catch (error) {
        apply({
          pinned: project.pinned,
          archived: project.archived,
          unread: project.unread,
          muted: project.muted,
          repository: project.repository,
        });
        report(error, () => void changeProject(project, patch));
        return;
      }
      if (patch.archived)
        notify(t("Project archived", "Проект в архиве"), {
          action: {
            label: t("Undo", "Отменить"),
            run: () => void changeProject(project, { archived: false }),
          },
        });
    },
    [notify, report, t],
  );

  const deleted = useDeleted();
  const deleteProjects = useCallback<Workspace["deleteProjects"]>(
    (list) => {
      void Promise.allSettled(list.map(({ id }) => api.deleteProject(id))).then(
        (results) => {
          const gone = list
            .filter((_, index) => results[index].status === "fulfilled")
            .map(({ id }) => id);
          for (const id of gone) linkFolder(id, null);
          setProjects(
            (current) =>
              current?.filter((item) => !gone.includes(item.id)) ?? null,
          );
          setHistory((current) =>
            change(
              current,
              (view) =>
                view.page === "project" && gone.includes(view.id)
                  ? { page: "projects" }
                  : view,
              () => ({ page: "projects" }),
            ),
          );
          void refreshConversations();
          const failure = results.find((item) => item.status === "rejected");
          if (failure)
            report(failure.reason, () =>
              deleteProjects(list.filter(({ id }) => !gone.includes(id))),
            );
          else
            deleted(
              "project",
              gone,
              gone.length === 1
                ? t("Project deleted", "Проект удалён")
                : t(
                    `Projects deleted: ${gone.length}`,
                    `Удалено проектов: ${gone.length}`,
                  ),
              () => {
                void refreshProjects().catch(() => {});
                void refreshConversations();
              },
            );
        },
      );
    },
    [deleted, refreshConversations, refreshProjects, report, t],
  );
  const deleteProject = useCallback<Workspace["deleteProject"]>(
    (project) => deleteProjects([project]),
    [deleteProjects],
  );

  const replied = useRef<(chat: Chat) => void>(() => {});
  useEffect(() => {
    replied.current = (chat) => {
      if (chat.key.startsWith(HELPER)) return;
      const project = projects?.find((item) => item.id === chat.projectId);
      if (project?.muted || document.hasFocus()) return;
      const title =
        conversations?.find((item) => item.id === chat.conversationId)?.title ||
        chat.title;
      void Promise.all([
        import("./code-instance"),
        import("./browser-instance"),
      ])
        .then(([{ asksFor, codeStore }, { browserAgent }]) => {
          if (browserAgent.holds(chat.key)) return;
          if (asksFor(chat.key))
            return announce(
              "asks",
              project?.name ?? "Genyxo",
              title
                ? t(`Waiting for you: ${title}`, `Ждёт вас: ${title}`)
                : t("Waiting for your answer", "Ждёт вашего ответа"),
            );
          if (codeStore.pending(chat.key)) return;
          return announce(
            "responses",
            project?.name ?? "Genyxo",
            title
              ? t(`Reply ready: ${title}`, `Ответ готов: ${title}`)
              : t("Reply ready", "Ответ готов"),
          );
        })
        .catch(() => {});
      if (project && !project.unread)
        void changeProject(project, { unread: true });
    };
  }, [changeProject, conversations, projects, t]);

  const refreshCredits = useCallback(async () => {
    const usage = await api.usage(7);
    if (usage) setCredits(usage.creditsBalance);
    return usage;
  }, []);
  const refreshProfile = useCallback(async () => {
    try {
      const next = await api.profile();
      if (next) setProfile(next);
      setProfileFailed(!next);
    } catch (error) {
      setProfileFailed(true);
      throw error;
    }
  }, []);
  useEffect(() => {
    if (!profileFailed) return;
    const again = () => void refreshProfile().catch(() => {});
    const timer = setInterval(again, 30_000);
    window.addEventListener("online", again);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", again);
    };
  }, [profileFailed, refreshProfile]);

  useEffect(() => {
    const titleTimers = new Set<ReturnType<typeof setTimeout>>();
    let dispose: (() => void) | undefined;
    let disposed = false;
    chats.onBalance = setCredits;
    chats.onReply = (chat) => replied.current(chat);
    chats.onFile = artifacts.receive;
    chats.onSettled = (id, isNew) => {
      void refreshConversations();
      shareChange.current();
      if (!isNew) return;
      const timer = setTimeout(() => {
        titleTimers.delete(timer);
        void refreshConversations(id);
      }, 8_000);
      titleTimers.add(timer);
    };
    void api.listen(chats.receive).then((stop) => {
      if (disposed) stop();
      else dispose = stop;
    });
    void refreshConversations();
    void refreshProjects().catch(() => {});
    void refreshProfile().catch(() => {});
    void api.models().then(setModels, () => {});
    void api.ownKeys().then(
      (keys) => setOwnModels(keys.models),
      () => {},
    );
    const loadSections = () =>
      void api.preferences().then(
        (value) => {
          usual.current = value.defaultModel;
          if (value.defaultModel && !localStorage.getItem(modelKey))
            chooseModel(value.defaultModel);
          setSections(value.sections);
          if (value.sidebar.order.length) keepLayout(value.sidebar);
        },
        () => {},
      );
    loadSections();
    void refreshCredits().catch(() => {});
    const online = () => void refreshConversations();
    const windows = new BroadcastChannel("genyxo.desktop.conversations");
    windows.onmessage = () => {
      online();
      loadSections();
    };
    shareChange.current = () => windows.postMessage(null);
    window.addEventListener("online", online);
    return () => {
      disposed = true;
      dispose?.();
      titleTimers.forEach(clearTimeout);
      window.removeEventListener("online", online);
      windows.close();
      shareChange.current = () => {};
    };
  }, [refreshConversations, refreshCredits, refreshProfile, refreshProjects]);

  const saveSections = useCallback<Workspace["saveSections"]>(
    async (next) => {
      let before: readonly ChatSection[] = [];
      setSections((current) => {
        before = current;
        return next;
      });
      try {
        await api.savePreferences({ sections: next });
        shareChange.current();
      } catch (error) {
        setSections(before);
        report(error, () => void saveSections(next));
        throw error;
      }
    },
    [report],
  );

  const markMessage = useCallback<Workspace["markMessage"]>(
    (key, messageId, patch) => {
      const chat = chats.get(key);
      if (!chat?.conversationId) return;
      const before = chat.marks;
      const { chapter, rating } = patch;
      chats.mark(key, (marks) => {
        const ratings = { ...marks.ratings };
        if (rating) ratings[messageId] = rating;
        else if (rating === null) delete ratings[messageId];
        const others = marks.chapters.filter(
          (item) => item.messageId !== messageId,
        );
        return {
          ...marks,
          ratings,
          chapters:
            chapter === undefined
              ? marks.chapters
              : chapter === null
                ? others
                : [...others, { messageId, title: chapter }].sort(
                    (left, right) => left.messageId - right.messageId,
                  ),
        };
      });
      void api.markMessage(chat.conversationId, messageId, patch).then(
        (marks) => chats.mark(key, () => marks),
        (error: unknown) => {
          chats.mark(key, () => before);
          report(error, () => markMessage(key, messageId, patch));
        },
      );
    },
    [report],
  );

  const newChat = useCallback(
    (projectId: number | null = null) => {
      if (usual.current) chooseModel(usual.current);
      navigate({ page: "chat", key: chats.create(projectId) });
    },
    [navigate],
  );
  const createFile = useCallback(
    (kind: ArtifactKind) => {
      if (usual.current) chooseModel(usual.current);
      const key = chats.create(null);
      const file = artifacts.create(kind, key);
      navigate({ page: "chat", key });
      sides.reveal(key, fileTab(file));
    },
    [navigate],
  );
  const prepareChat = useCallback<Workspace["prepareChat"]>(
    ({ text, skill, projectId = null }) => {
      const key = chats.create(projectId);
      const draft = chats.draft(key);
      chats.saveDraft(key, {
        ...draft,
        text: text
          ? [draft.text.trim(), text].filter(Boolean).join("\n\n")
          : draft.text,
        skill: skill ?? draft.skill,
      });
      navigate({ page: "chat", key });
    },
    [navigate],
  );

  const unread = useRef<ReadonlySet<number>>(new Set());
  useEffect(() => {
    unread.current = new Set(
      conversations?.flatMap((item) => (item.unread ? item.id : [])),
    );
  }, [conversations]);

  const changeConversation = useCallback<Workspace["changeConversation"]>(
    async (id, patch) => {
      let before: Conversation | undefined;
      setConversations((current) => {
        before = current?.find((item) => item.id === id) ?? before;
        return (
          current
            ?.map((item) => (item.id === id ? { ...item, ...patch } : item))
            .filter((item) => !item.archived)
            .sort(byActivity) ?? null
        );
      });
      const { title, projectId } = patch;
      if (title !== undefined) chats.rename(id, { title });
      if (projectId !== undefined) chats.rename(id, { projectId });
      try {
        await api.updateConversation(id, patch);
        shareChange.current();
        if (patch.archived === false) await refreshConversations();
      } catch (error) {
        const old = before;
        if (old) {
          setConversations((current) =>
            [...(current ?? []).filter((item) => item.id !== id), old].sort(
              byActivity,
            ),
          );
          chats.rename(id, { title: old.title, projectId: old.projectId });
        }
        report(error, () => void changeConversation(id, patch));
        return;
      }
      if (patch.archived)
        notify(t("Chat archived", "Чат в архиве"), {
          action: {
            label: t("Undo", "Отменить"),
            run: () => void changeConversation(id, { archived: false }),
          },
        });
    },
    [notify, refreshConversations, report, t],
  );

  const openConversation = useCallback<Workspace["openConversation"]>(
    (conversation) => {
      navigate({ page: "chat", key: chats.open(conversation) });
      if (unread.current.has(conversation.id))
        void changeConversation(conversation.id, { unread: false });
    },
    [changeConversation, navigate],
  );

  const deleteConversation = useCallback<Workspace["deleteConversation"]>(
    (conversation) => {
      remove();
      function remove() {
        const helpers = helpersOf(conversation.id);
        void api.deleteConversation(conversation.id).then(
          () => {
            for (const id of helpers)
              void api.deleteConversation(id).catch(() => {});
            shareChange.current();
            setConversations(
              (current) =>
                current?.filter((item) => item.id !== conversation.id) ?? null,
            );
            deleted(
              "chat",
              [conversation.id, ...helpers],
              t("Chat deleted", "Чат удалён"),
              () => void refreshConversations(),
            );
            for (const id of [conversation.id, ...helpers]) sides.forget(id);
            const opened = chats.find(conversation.id);
            if (!opened) return;
            chats.remove(conversation.id);
            const fresh = chats.create();
            setHistory((current) =>
              change(
                current,
                (view) =>
                  (view.page === "chat" && view.key === opened) ||
                  (view.page === "code" && view.task === opened)
                    ? null
                    : view,
                () =>
                  current.list[current.index].code
                    ? { page: "code" }
                    : { page: "chat", key: fresh },
              ),
            );
          },
          (error: unknown) => report(error, remove),
        );
      }
    },
    [deleted, refreshConversations, report, t],
  );

  const signOut = useCallback(async () => {
    await api.account("logout");
    forgetKept();
    meeting.clear();
    keepLayout(null);
    localStorage.removeItem(welcomeKey);
    onSignedOut();
  }, [onSignedOut]);

  const setDefaultModel = useCallback((id: string | null) => {
    usual.current = id;
  }, []);
  const setModel = useCallback((id: string) => {
    chooseModel(id);
    localStorage.setItem(modelKey, id);
  }, []);

  const current =
    models &&
    model !== models.auto &&
    !(isOwnModel(model)
      ? !ownModels || ownModels.some((m) => m.id === model)
      : models.items.some((m) => m.id === model))
      ? models.auto
      : model;
  const value = useMemo<Workspace>(
    () => ({
      chats,
      ...history.list[history.index],
      navigate,
      back:
        history.index > 0
          ? () => setHistory((now) => ({ ...now, index: now.index - 1 }))
          : null,
      forward:
        history.index < history.list.length - 1
          ? () => setHistory((now) => ({ ...now, index: now.index + 1 }))
          : null,
      newChat,
      createFile,
      prepareChat,
      openConversation,
      conversations,
      conversationsFailed,
      hasMoreConversations,
      loadMoreConversations,
      refreshConversations,
      changeConversation,
      deleteConversation,
      sections,
      saveSections,
      markMessage,
      projects,
      projectsFailed,
      refreshProjects,
      changeProject,
      deleteProject,
      deleteProjects,
      models,
      ownModels: ownModels ?? noOwnModels,
      setOwnModels,
      model: current,
      setModel,
      setDefaultModel,
      profile,
      profileFailed,
      refreshProfile,
      credits,
      refreshCredits,
      settings,
      settingsSpot,
      openSettings,
      signOut,
    }),
    [
      changeConversation,
      changeProject,
      deleteProject,
      deleteProjects,
      conversations,
      conversationsFailed,
      credits,
      current,
      deleteConversation,
      hasMoreConversations,
      history,
      loadMoreConversations,
      markMessage,
      models,
      ownModels,
      navigate,
      newChat,
      createFile,
      prepareChat,
      openConversation,
      profile,
      profileFailed,
      projects,
      projectsFailed,
      refreshConversations,
      refreshCredits,
      refreshProfile,
      refreshProjects,
      saveSections,
      sections,
      setModel,
      setDefaultModel,
      settings,
      settingsSpot,
      openSettings,
      signOut,
    ],
  );
  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("WorkspaceProvider is missing");
  return value;
}

export function useChat(key: string): Chat | undefined {
  return useSyncExternalStore(chats.subscribe, () => chats.get(key));
}

export function useRunning(): ReadonlySet<number> {
  return useSyncExternalStore(chats.subscribe, chats.runningConversations);
}
