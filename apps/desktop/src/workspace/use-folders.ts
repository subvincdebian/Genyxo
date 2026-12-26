import { useCallback } from "react";
import { codeApi, type CodeProject } from "./code-api";
import { codeStore } from "./code-instance";
import { keepParts, pinFolder } from "./local-marks";
import { useSignal } from "./signals";
import { useFeedback } from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

export function useFolders() {
  const { notify } = useFeedback();
  const explain = useExplain();
  const { data, error, reload, change } = useRemote(codeApi.projects);
  const failed = (reason: unknown) =>
    notify(explain(reason), { tone: "error" });
  const put = useCallback(
    (next: CodeProject) =>
      change((items) =>
        items.some((item) => item.id === next.id)
          ? items.map((item) => (item.id === next.id ? next : item))
          : [next, ...items],
      ),
    [change],
  );
  useSignal("trusted", (id) =>
    change((items) =>
      items.map((item) => (item.id === id ? { ...item, trusted: true } : item)),
    ),
  );

  async function pick(use: (project: CodeProject) => void) {
    try {
      const next = await codeApi.open();
      if (!next) return;
      put(next);
      use(next);
    } catch (reason) {
      failed(reason);
    }
  }

  async function forget(gone: CodeProject, leave: () => void) {
    try {
      await codeApi.forget(gone.id);
      pinFolder(gone.id, false);
      keepParts(gone.id, []);
      codeStore.forgetProject(gone.id);
      leave();
      await reload();
    } catch (reason) {
      failed(reason);
    }
  }

  function join(folders: readonly CodeProject[]) {
    const [main, ...others] = folders;
    for (const folder of [...folders].reverse()) put(folder);
    keepParts(
      main.id,
      others.map((folder) => folder.id),
    );
    return main;
  }

  return { folders: data, error, reload, put, pick, forget, join };
}
