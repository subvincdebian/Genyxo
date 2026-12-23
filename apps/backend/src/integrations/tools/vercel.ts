import {
  b,
  int,
  IntegrationTool,
  n,
  need,
  object,
  s,
  str,
  ToolContext,
} from "./types";

const VERCEL = "https://api.vercel.com";
const seg = encodeURIComponent;
const teamId = s("Team id from vercel_list_teams, for projects of a team");
const team = (args: Record<string, any>) => str(args, "teamId", { max: 100 });
const time = (value: unknown) =>
  typeof value === "number" ? new Date(value).toISOString() : undefined;
const deploymentId = (args: Record<string, any>) =>
  seg(
    need(args, "deployment", 300)
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, ""),
  );
const commit = (meta: any) =>
  (
    meta?.githubCommitMessage ||
    meta?.gitlabCommitMessage ||
    meta?.bitbucketCommitMessage
  )?.slice(0, 200);

export const vercelTools: IntegrationTool[] = [
  {
    name: "vercel_list_teams",
    pluginId: "vercel",
    label: "Listing teams",
    description: "List the Vercel teams this token can open.",
    parameters: object({ limit: n("Maximum teams, up to 100") }),
    run: async (ctx, args) => {
      const data = await ctx.fetch(`${VERCEL}/v2/teams`, {
        query: { limit: int(args, "limit", 20, 100) },
      });
      return (data.teams || []).map((item: any) => ({
        id: item.id,
        name: item.name,
        slug: item.slug,
      }));
    },
  },
  {
    name: "vercel_list_projects",
    pluginId: "vercel",
    label: "Listing projects",
    description:
      "List Vercel projects with their production domains. If a project is missing, try the user's teams.",
    parameters: object({
      search: s("Part of the project name"),
      teamId,
      limit: n("Maximum projects, up to 100"),
    }),
    run: async (ctx, args) => {
      const data = await ctx.fetch(`${VERCEL}/v10/projects`, {
        query: {
          search: str(args, "search", { max: 100 }),
          teamId: team(args),
          limit: int(args, "limit", 20, 100),
        },
      });
      return (data.projects || []).map((project: any) => ({
        id: project.id,
        name: project.name,
        framework: project.framework,
        domains: project.targets?.production?.alias,
        updated: time(project.updatedAt),
      }));
    },
  },
  {
    name: "vercel_list_deployments",
    pluginId: "vercel",
    label: "Listing deployments",
    description: "List recent Vercel deployments, newest first.",
    parameters: object({
      projectId: s("Project id from vercel_list_projects"),
      target: { type: "string", enum: ["production", "preview"] },
      state: {
        type: "string",
        enum: ["BUILDING", "ERROR", "QUEUED", "READY", "CANCELED"],
      },
      teamId,
      limit: n("Maximum deployments, up to 50"),
    }),
    run: async (ctx, args) => {
      const data = await ctx.fetch(`${VERCEL}/v7/deployments`, {
        query: {
          projectId: str(args, "projectId", { max: 100 }),
          target: str(args, "target", { max: 20 }),
          state: str(args, "state", { max: 20 }),
          teamId: team(args),
          limit: int(args, "limit", 10, 50),
        },
      });
      return (data.deployments || []).map((item: any) => ({
        id: item.uid || item.id,
        project: item.name,
        url: item.url,
        state: item.state || item.readyState,
        target: item.target || "preview",
        commit: commit(item.meta),
        created: time(item.createdAt ?? item.created),
      }));
    },
  },
  {
    name: "vercel_get_deployment",
    pluginId: "vercel",
    label: "Reading deployment status",
    description: "Read one Vercel deployment's status and error.",
    parameters: object({ deployment: s("Deployment id or URL"), teamId }, [
      "deployment",
    ]),
    run: async (ctx, args) => {
      const item = await ctx.fetch(
        `${VERCEL}/v13/deployments/${deploymentId(args)}`,
        { query: { teamId: team(args) } },
      );
      return {
        id: item.id,
        project: item.name,
        url: item.url,
        state: item.readyState,
        target: item.target || "preview",
        error: item.errorMessage || undefined,
        errorCode: item.errorCode || undefined,
        commit: commit(item.meta),
        created: time(item.createdAt),
        ready: time(item.ready),
      };
    },
  },
  {
    name: "vercel_read_build_logs",
    pluginId: "vercel",
    label: "Reading build logs",
    description:
      "Read the last build log lines of a Vercel deployment, to find why a build failed.",
    parameters: object(
      {
        deployment: s("Deployment id or URL"),
        errorsOnly: b("Only error output"),
        teamId,
        limit: n("Maximum lines, up to 200"),
      },
      ["deployment"],
    ),
    run: async (ctx, args) => {
      const events = await ctx.fetch<any>(
        `${VERCEL}/v3/deployments/${deploymentId(args)}/events`,
        {
          query: {
            builds: 1,
            direction: "backward",
            follow: 0,
            limit: 500,
            teamId: team(args),
          },
        },
      );
      const errors = args.errorsOnly === true || args.errorsOnly === "true";
      const lines = (Array.isArray(events) ? events : [])
        .filter((event) => !errors || /stderr|error|fatal/.test(event.type))
        .map((event) => ({
          at: Number(event.created ?? event.payload?.created ?? 0),
          text: String(event.text ?? event.payload?.text ?? "").slice(0, 500),
        }))
        .filter((line) => line.text.trim())
        .sort((left, right) => left.at - right.at);
      return {
        lines: lines
          .slice(-int(args, "limit", 80, 200))
          .map((line) => line.text),
      };
    },
  },
];

export async function vercelAccount(ctx: ToolContext) {
  const { user } = await ctx.fetch(`${VERCEL}/v2/user`);
  return {
    label: String(user?.email || user?.username || "Vercel"),
    metadata: {},
  };
}
