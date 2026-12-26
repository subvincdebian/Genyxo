import type { Action } from "./code-agent.ts";
import type { CodeProject } from "./code-api.ts";

export type Place = Readonly<{ project: CodeProject; path: string }>;
export type NamedFolder = Readonly<{ name: string; project: CodeProject }>;

export function named(
  main: CodeProject,
  extra: readonly CodeProject[],
): readonly NamedFolder[] {
  const taken = new Set([main.name.toLowerCase()]);
  return extra.map((project) => {
    const base = project.name.replace(/[:/\\]/g, "-") || "folder";
    let name = base;
    for (let next = 2; taken.has(name.toLowerCase()); next += 1)
      name = `${base}-${next}`;
    taken.add(name.toLowerCase());
    return { name, project };
  });
}

export function locate(
  main: CodeProject,
  extra: readonly CodeProject[],
  path: string,
): Place {
  const mark = path.indexOf(":");
  const found =
    mark > 0
      ? named(main, extra).find(({ name }) => name === path.slice(0, mark))
      : undefined;
  return found
    ? { project: found.project, path: path.slice(mark + 1).replace(/^\/+/, "") }
    : { project: main, path };
}

export const targetOf = (
  main: CodeProject,
  extra: readonly CodeProject[],
  action: Action,
): CodeProject =>
  "path" in action
    ? locate(main, extra, action.path).project
    : action.tool === "run" && action.folder
      ? locate(main, extra, `${action.folder}:`).project
      : main;
