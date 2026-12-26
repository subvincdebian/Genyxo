import { CodeFailure, type CodeApi, type CodeProject } from "./code-api.ts";

export const guideFiles = ["AGENTS.md", "CLAUDE.md"] as const;
export type GuideFile = Readonly<{
  path: string;
  content: string;
  digest: string | null;
}>;
const MAX_GUIDE = 12_000;

export async function readGuides(
  api: Pick<CodeApi, "read">,
  project: string,
): Promise<readonly GuideFile[]> {
  const found = await Promise.all(
    guideFiles.map((path) =>
      api.read(project, path).then(
        (file): GuideFile => ({ path, ...file }),
        (error: unknown) => {
          if (error instanceof CodeFailure && error.code === "missing")
            return null;
          throw error;
        },
      ),
    ),
  );
  return found.filter((file) => file !== null);
}

export function joinGuides(
  files: readonly GuideFile[],
  limit = MAX_GUIDE,
): string {
  const [first, ...others] = files.filter((file) => file.content.trim());
  if (!first) return "";
  const text = [
    first,
    ...others.filter((file) => !file.content.includes(`@${first.path}`)),
  ]
    .map((file) => `[${file.path}]\n${file.content.trim()}`)
    .join("\n\n");
  return text.length > limit ? `${text.slice(0, limit)}\n[shortened]` : text;
}

export const loadGuide = (
  api: Pick<CodeApi, "read">,
  project: CodeProject,
  limit?: number,
) =>
  readGuides(api, project.id).then(
    (files) => joinGuides(files, limit),
    () => "",
  );
