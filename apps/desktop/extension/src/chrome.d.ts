declare const __BUILD__: string;

declare namespace chrome {
  export type Listen<T extends readonly unknown[]> = Readonly<{
    addListener: (listener: (...values: T) => void) => void;
    removeListener: (listener: (...values: T) => void) => void;
  }>;

  export namespace runtime {
    type Port = Readonly<{
      name: string;
      onMessage: Listen<[message: unknown]>;
      onDisconnect: Listen<[port: Port]>;
      postMessage: (message: unknown) => void;
      disconnect: () => void;
    }>;
    const lastError: Readonly<{ message?: string }> | undefined;
    const onConnect: Listen<[port: Port]>;
    const onInstalled: Listen<[]>;
    const onStartup: Listen<[]>;
    function connect(input: Readonly<{ name: string }>): Port;
    function connectNative(host: string): Port;
    function getURL(path: string): string;
    function reload(): void;
  }

  export namespace tabs {
    type Tab = Readonly<{
      id?: number;
      windowId: number;
      groupId: number;
      active: boolean;
      url?: string;
      pendingUrl?: string;
      title?: string;
      favIconUrl?: string;
      status?: "unloaded" | "loading" | "complete";
      openerTabId?: number;
      width?: number;
    }>;
    type Change = Partial<Pick<Tab, "status" | "url" | "title" | "groupId">>;
    const onActivated: Listen<
      [active: Readonly<{ tabId: number; windowId: number }>]
    >;
    const onCreated: Listen<[tab: Tab]>;
    const onRemoved: Listen<[tabId: number]>;
    const onReplaced: Listen<[added: number, removed: number]>;
    const onUpdated: Listen<[tabId: number, change: Change, tab: Tab]>;
    function create(
      input: Readonly<{ url?: string; active?: boolean; windowId?: number }>,
    ): Promise<Tab>;
    function get(tabId: number): Promise<Tab>;
    function goBack(tabId: number): Promise<void>;
    function goForward(tabId: number): Promise<void>;
    function group(
      input: Readonly<{ tabIds: number | [number]; groupId?: number }>,
    ): Promise<number>;
    function query(
      input: Readonly<{
        active?: boolean;
        windowId?: number;
        groupId?: number;
      }>,
    ): Promise<Tab[]>;
    function reload(tabId: number): Promise<void>;
    function remove(tabId: number): Promise<void>;
    function ungroup(tabId: number): Promise<void>;
    function update(
      tabId: number,
      input: Readonly<{ url?: string; active?: boolean }>,
    ): Promise<Tab | undefined>;
  }

  export namespace tabGroups {
    type Group = Readonly<{ id: number; windowId: number }>;
    const onRemoved: Listen<[group: Group]>;
    function get(groupId: number): Promise<Group>;
    function update(
      groupId: number,
      input: Readonly<{ title: string; color: "cyan"; collapsed: boolean }>,
    ): Promise<Group | undefined>;
  }

  export namespace windows {
    type Window = Readonly<{ id?: number; focused: boolean; type?: string }>;
    function get(windowId: number): Promise<Window>;
    function getCurrent(): Promise<Window>;
    function getLastFocused(
      input?: Readonly<{ windowTypes: ["normal"] }>,
    ): Promise<Window>;
    function update(
      windowId: number,
      input: Readonly<{ focused: boolean }>,
    ): Promise<Window>;
  }

  export namespace scripting {
    function executeScript<A extends readonly unknown[], R>(
      input: Readonly<{
        target: Readonly<{ tabId: number }>;
        func: (...values: A) => R;
        args: A;
      }>,
    ): Promise<readonly Readonly<{ result?: Awaited<R> }>[]>;
    function executeScript(
      input: Readonly<{
        target: Readonly<{ tabId: number }>;
        files: readonly string[];
      }>,
    ): Promise<unknown>;
  }

  namespace attached {
    type Target = Readonly<{ tabId?: number }>;
    const onDetach: Listen<[target: Target, reason: string]>;
    function attach(target: Target, version: string): Promise<void>;
    function detach(target: Target): Promise<void>;
    function sendCommand(
      target: Target,
      method: string,
      input?: unknown,
    ): Promise<unknown>;
  }

  export namespace storage {
    type Area = Readonly<{
      get: (keys: string | readonly string[]) => Promise<Record<string, unknown>>;
      set: (values: Record<string, unknown>) => Promise<void>;
    }>;
    type Changes = Readonly<
      Record<string, Readonly<{ newValue?: unknown }> | undefined>
    >;
    const local: Area;
    const session: Area;
    const onChanged: Listen<[changes: Changes, area: string]>;
  }

  export namespace sidePanel {
    function setPanelBehavior(
      input: Readonly<{ openPanelOnActionClick: boolean }>,
    ): Promise<void>;
  }

  export namespace commands {
    type Command = Readonly<{ name?: string; shortcut?: string }>;
    const onCommand: Listen<[command: string]>;
    function getAll(): Promise<Command[]>;
  }

  export namespace notifications {
    const onClicked: Listen<[id: string]>;
    function create(
      id: string,
      input: Readonly<{
        type: "basic";
        iconUrl: string;
        title: string;
        message: string;
      }>,
    ): Promise<string>;
    function clear(id: string): Promise<boolean>;
  }

  export { attached as debugger };
}
