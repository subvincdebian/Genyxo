export interface WorkspaceFile {
  id?: number | string;
  name: string;
  mime_type?: string;
  size?: number;
  data?: string;
  extracted_text?: string;
}
export interface WorkspaceConversation {
  id: number;
  /** URL key (/c/<uuid>); the numeric id never appears in the address bar. */
  publicId?: string | null;
  title: string;
  projectId: number | null;
  pinnedAt?: string | null;
  archivedAt?: string | null;
  lastActivityAt?: string;
  createdAt: string;
  updatedAt: string;
  titleSource?: string;
  titleVersion?: number;
  titleStatus?: string;
  presetId?: number | null;
}
export interface WorkspaceProject {
  id: number;
  name: string;
  instructions?: string | null;
  /** Sidebar glyph and tint; null is the plain folder in the text colour. */
  icon?: string | null;
  color?: string | null;
  files?: WorkspaceFile[];
  pinnedAt?: string | null;
  archivedAt?: string | null;
  unread?: boolean;
  muted?: boolean;
  repository?: string | null;
  presetId?: number | null;
  createdAt?: string;
  updatedAt?: string;
}
export interface WorkspacePreferences {
  grouping: "projects" | "list";
  sort: "activity" | "name";
  showProjects: boolean;
  timezone: string;
  libraryView: "grid" | "list";
  timezoneInitialized?: boolean;
  sidebar?: { order: string[]; hidden: string[] };
  defaultModel?: string | null;
  customInstructions?: string;
}
export interface WorkspaceSnapshot {
  conversations: WorkspaceConversation[];
  projects: WorkspaceProject[];
  preferences: WorkspacePreferences;
  capabilities: Record<string, unknown>;
  hasMoreConversations?: boolean;
}

export const WORKSPACE_SIGN_IN_MESSAGE = "Sign in to use your workspace";
export const isWorkspaceSignInError = (message: string) => message === WORKSPACE_SIGN_IN_MESSAGE;

export async function workspaceRequest<T = unknown>(path = "", init: RequestInit = {}): Promise<T> {
  if (typeof window === "undefined") throw new Error(WORKSPACE_SIGN_IN_MESSAGE);
  let token: string | null = null;
  let storageRead = false;
  try { token = window.localStorage.getItem("authToken"); storageRead = true; }
  catch { /* A same-origin read can still have an active HttpOnly session. */ }
  const method = (init.method || "GET").toUpperCase();
  if (!token && (storageRead || (method !== "GET" && method !== "HEAD"))) {
    throw new Error(WORKSPACE_SIGN_IN_MESSAGE);
  }

  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) headers.set("Authorization", "Bearer " + token);
  const relativePath = path ? "/" + path.replace(/^\/+/, "") : "";
  const response = await fetch("/api/chat/workspace" + relativePath, {
    ...init,
    credentials: "same-origin",
    headers,
  });
  if (response.status === 401) throw new Error(WORKSPACE_SIGN_IN_MESSAGE);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message.join(". ") : data.message || "Request failed (" + response.status + ")");
  return data as T;
}
