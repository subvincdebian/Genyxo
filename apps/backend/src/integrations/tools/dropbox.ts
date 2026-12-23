import {
  int,
  IntegrationTool,
  n,
  need,
  object,
  s,
  str,
  ToolContext,
  ToolInputError,
} from "./types";

const API = "https://api.dropboxapi.com/2";
const CONTENT = "https://content.dropboxapi.com/2";
const TEXT_LIMIT = 1024 * 1024;

const header = (value: unknown) =>
  JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
const path = (args: Record<string, any>, key: string) => {
  const value = need(args, key, 2000).trim();
  if (value === "/" || !value.startsWith("/") || value.endsWith("/"))
    throw new ToolInputError(
      `"${key}" must be a full path like /Reports/Q3.pdf`,
    );
  return value;
};
const entry = (item: any) => ({
  type: item[".tag"],
  name: item.name,
  path: item.path_display,
  size: item.size,
  modified: item.server_modified,
});

export const dropboxTools: IntegrationTool[] = [
  {
    name: "dropbox_search",
    pluginId: "dropbox",
    label: "Searching Dropbox",
    description: "Search files and folders by name or content.",
    parameters: object({ query: s("What to find"), limit: n("Up to 50") }, [
      "query",
    ]),
    run: async (ctx, args) => {
      const data = await ctx.fetch(`${API}/files/search_v2`, {
        json: {
          query: need(args, "query", 1000),
          options: { max_results: int(args, "limit", 20, 50) },
        },
      });
      return (data.matches || []).map((match: any) =>
        entry(match.metadata?.metadata || {}),
      );
    },
  },
  {
    name: "dropbox_list_folder",
    pluginId: "dropbox",
    label: "Listing files",
    description: "List one Dropbox folder; leave the path out for the root.",
    parameters: object({
      path: s("Folder path like /Reports"),
      cursor: s("Continue from an earlier result"),
      limit: n("Up to 200"),
    }),
    run: async (ctx, args) => {
      const cursor = str(args, "cursor", { max: 4000 });
      const folder = str(args, "path", { max: 2000 })?.replace(/\/+$/, "");
      const data = await ctx.fetch(
        `${API}/files/list_folder${cursor ? "/continue" : ""}`,
        {
          json: cursor
            ? { cursor }
            : { path: folder || "", limit: int(args, "limit", 100, 200) },
        },
      );
      return {
        items: data.entries.map(entry),
        cursor: data.has_more ? data.cursor : undefined,
      };
    },
  },
  {
    name: "dropbox_read_file",
    pluginId: "dropbox",
    label: "Reading a file",
    description:
      "Read a text file up to 1 MB. For PDFs, images and other files returns a temporary download link.",
    parameters: object({ path: s("File path like /Notes/plan.md") }, ["path"]),
    run: async (ctx, args) => {
      const file = path(args, "path");
      const info = await ctx.fetch(`${API}/files/get_metadata`, {
        json: { path: file },
      });
      if (info[".tag"] !== "file")
        throw new ToolInputError("This path is a folder");
      const readable =
        /\.(txt|md|csv|tsv|json|xml|html?|css|[jt]sx?|py|ya?ml|log|sql|ini)$/i.test(
          file,
        ) && info.size <= TEXT_LIMIT;
      if (!readable) {
        const link = await ctx.fetch(`${API}/files/get_temporary_link`, {
          json: { path: file },
        });
        return { ...entry(info), downloadUrl: link.link };
      }
      const text = await ctx.fetch<string>(`${CONTENT}/files/download`, {
        method: "POST",
        headers: { "Dropbox-API-Arg": header({ path: file }) },
        text: true,
      });
      return { ...entry(info), text };
    },
  },
  {
    name: "dropbox_save_text",
    pluginId: "dropbox",
    label: "Saving a file",
    description:
      "Create a text file in Dropbox. Never overwrites: a taken name gets a number.",
    write: true,
    risk: "low",
    parameters: object(
      { path: s("New file path like /Notes/plan.md"), text: s("Content") },
      ["path", "text"],
    ),
    preview: (args) => ({
      title: "Save a file to Dropbox",
      fields: [{ label: "Path", value: String(args.path || "") }],
      body: String(args.text || ""),
    }),
    run: async (ctx, args) =>
      entry(
        await ctx.fetch(`${CONTENT}/files/upload`, {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "Dropbox-API-Arg": header({
              path: path(args, "path"),
              mode: "add",
              autorename: true,
            }),
          },
          body: need(args, "text", TEXT_LIMIT),
        }),
      ),
  },
  {
    name: "dropbox_create_folder",
    pluginId: "dropbox",
    label: "Creating a folder",
    description: "Create a Dropbox folder.",
    write: true,
    risk: "low",
    parameters: object({ path: s("New folder path") }, ["path"]),
    preview: (args) => ({
      title: "Create a Dropbox folder",
      fields: [{ label: "Path", value: String(args.path || "") }],
    }),
    run: async (ctx, args) => {
      const data = await ctx.fetch(`${API}/files/create_folder_v2`, {
        json: { path: path(args, "path") },
      });
      return { path: data.metadata.path_display };
    },
  },
  {
    name: "dropbox_move",
    pluginId: "dropbox",
    label: "Moving a file",
    description: "Move or rename a Dropbox file or folder.",
    write: true,
    risk: "high",
    parameters: object({ from: s("Current path"), to: s("New full path") }, [
      "from",
      "to",
    ]),
    preview: (args) => ({
      title: "Move in Dropbox",
      fields: [
        { label: "From", value: String(args.from || "") },
        { label: "To", value: String(args.to || "") },
      ],
    }),
    run: async (ctx, args) => {
      const data = await ctx.fetch(`${API}/files/move_v2`, {
        json: { from_path: path(args, "from"), to_path: path(args, "to") },
      });
      return entry(data.metadata);
    },
  },
  {
    name: "dropbox_share_link",
    pluginId: "dropbox",
    label: "Creating a share link",
    description: "Create a share link for a Dropbox file or folder.",
    write: true,
    risk: "high",
    parameters: object({ path: s("File or folder path") }, ["path"]),
    preview: (args) => ({
      title: "Create a Dropbox share link",
      fields: [{ label: "Path", value: String(args.path || "") }],
    }),
    run: async (ctx, args) => {
      const target = path(args, "path");
      const existing = await ctx.fetch(`${API}/sharing/list_shared_links`, {
        json: { path: target, direct_only: true },
      });
      if (existing.links?.[0]) return { url: existing.links[0].url };
      const link = await ctx.fetch(
        `${API}/sharing/create_shared_link_with_settings`,
        { json: { path: target } },
      );
      return { url: link.url };
    },
  },
];

export async function dropboxAccount(ctx: ToolContext) {
  const user = await ctx.fetch(`${API}/users/get_current_account`, {
    method: "POST",
  });
  return { label: String(user.email), metadata: {} };
}
