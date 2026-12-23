import {
  int,
  IntegrationTool,
  list,
  n,
  need,
  object,
  s,
  str,
  ToolContext,
  ToolInputError,
} from "./types";

const API = "https://api.figma.com/v1";
const figma = <T = any>(
  ctx: ToolContext,
  path: string,
  init: Parameters<ToolContext["fetch"]>[1] = {},
) =>
  ctx.fetch<T>(`${API}${path}`, {
    ...init,
    noAuth: true,
    headers: { "X-Figma-Token": ctx.token },
  });

export function figmaTarget(value: string) {
  const text = value.trim();
  if (/^[a-zA-Z0-9]{10,64}$/.test(text)) return { key: text, node: undefined };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ToolInputError("file must be a Figma link or file key");
  }
  const match = url.pathname.match(
    /^\/(?:file|design|board|slides|proto)\/([a-zA-Z0-9]{10,64})(?:\/branch\/([a-zA-Z0-9]{10,64}))?/,
  );
  if (!/(^|\.)figma\.com$/.test(url.hostname) || !match)
    throw new ToolInputError("file must be a Figma link or file key");
  return {
    key: match[2] || match[1],
    node: url.searchParams.get("node-id")?.replace(/-/g, ":") || undefined,
  };
}

const color = (paint: any) => {
  if (!paint?.color) return paint?.type;
  const hex = [paint.color.r, paint.color.g, paint.color.b]
    .map((part: number) =>
      Math.round(part * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
  const alpha = (paint.opacity ?? 1) * (paint.color.a ?? 1);
  return `#${hex}${alpha < 1 ? ` ${Math.round(alpha * 100)}%` : ""}`;
};
const paints = (value: any) => {
  const visible = (Array.isArray(value) ? value : [])
    .filter((paint) => paint.visible !== false)
    .map(color);
  return visible.length ? visible : undefined;
};

function outline(node: any, budget: { left: number }): unknown {
  budget.left -= 1;
  const box = node.absoluteBoundingBox;
  const children: unknown[] = [];
  for (const child of node.children || []) {
    if (budget.left <= 0) break;
    if (child.visible !== false) children.push(outline(child, budget));
  }
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    size: box
      ? `${Math.round(box.width)}x${Math.round(box.height)}`
      : undefined,
    text: node.characters?.slice(0, 500),
    font: node.style
      ? `${node.style.fontFamily} ${node.style.fontWeight} ${node.style.fontSize}px`
      : undefined,
    fill: paints(node.fills),
    stroke: paints(node.strokes),
    radius: node.cornerRadius,
    layout:
      node.layoutMode && node.layoutMode !== "NONE"
        ? {
            direction: node.layoutMode.toLowerCase(),
            gap: node.itemSpacing,
            padding: [
              node.paddingTop || 0,
              node.paddingRight || 0,
              node.paddingBottom || 0,
              node.paddingLeft || 0,
            ],
          }
        : undefined,
    children: children.length ? children : undefined,
  };
}

const file = s("Figma file link or file key");

export const figmaTools: IntegrationTool[] = [
  {
    name: "figma_read_design",
    pluginId: "figma",
    label: "Reading the design",
    description:
      "Read a Figma file or frame: layers, sizes, text, colors, fonts and auto layout. A link with node-id reads that frame; without it, pages and top-level frames.",
    parameters: object(
      {
        file,
        nodeId: s("Layer id such as 12:34, when the link has none"),
        depth: n("How many levels to read, up to 8"),
      },
      ["file"],
    ),
    run: async (ctx, args) => {
      const target = figmaTarget(need(args, "file", 2000));
      const node =
        str(args, "nodeId", { max: 100 })?.replace(/-/g, ":") || target.node;
      const budget = { left: 120 };
      if (!node) {
        const data = await figma(ctx, `/files/${target.key}`, {
          query: { depth: int(args, "depth", 2, 3) },
        });
        return {
          name: data.name,
          updated: data.lastModified,
          pages: (data.document?.children || []).map((page: any) =>
            outline(page, budget),
          ),
        };
      }
      const data = await figma(ctx, `/files/${target.key}/nodes`, {
        query: { ids: node, depth: int(args, "depth", 5, 8) },
      });
      const found = data.nodes?.[node]?.document;
      if (!found) throw new ToolInputError("This layer was not found");
      return { file: data.name, frame: outline(found, budget) };
    },
  },
  {
    name: "figma_export_images",
    pluginId: "figma",
    label: "Exporting images",
    description:
      "Get temporary image links for up to 10 Figma layers as PNG, JPG, SVG or PDF.",
    parameters: object(
      {
        file,
        nodeIds: s("Comma-separated layer ids; optional if the link has one"),
        format: { type: "string", enum: ["png", "jpg", "svg", "pdf"] },
      },
      ["file"],
    ),
    run: async (ctx, args) => {
      const target = figmaTarget(need(args, "file", 2000));
      const ids = list(args.nodeIds)
        .map((id) => id.trim().replace(/-/g, ":"))
        .slice(0, 10);
      if (!ids.length && target.node) ids.push(target.node);
      if (!ids.length) throw new ToolInputError('"nodeIds" is required');
      const data = await figma(ctx, `/images/${target.key}`, {
        query: {
          ids: ids.join(","),
          format: str(args, "format", { max: 3 }) || "png",
        },
      });
      return { images: data.images };
    },
  },
  {
    name: "figma_list_comments",
    pluginId: "figma",
    label: "Reading comments",
    description: "List the latest comments in a Figma file.",
    parameters: object({ file, limit: n("Up to 100") }, ["file"]),
    run: async (ctx, args) => {
      const target = figmaTarget(need(args, "file", 2000));
      const data = await figma(ctx, `/files/${target.key}/comments`);
      return (data.comments || [])
        .slice(0, int(args, "limit", 30, 100))
        .map((comment: any) => ({
          id: comment.id,
          author: comment.user?.handle,
          message: comment.message,
          created: comment.created_at,
          resolved: Boolean(comment.resolved_at),
        }));
    },
  },
  {
    name: "figma_add_comment",
    pluginId: "figma",
    label: "Adding a comment",
    description: "Comment on a Figma file or reply to a comment.",
    write: true,
    risk: "high",
    parameters: object(
      { file, message: s("Comment text"), replyTo: s("Comment id") },
      ["file", "message"],
    ),
    preview: (args) => ({
      title: "Comment in Figma",
      fields: [{ label: "File", value: String(args.file || "") }],
      body: String(args.message || ""),
    }),
    run: async (ctx, args) => {
      const target = figmaTarget(need(args, "file", 2000));
      const comment = await figma(ctx, `/files/${target.key}/comments`, {
        json: {
          message: need(args, "message", 5000),
          comment_id: str(args, "replyTo", { max: 40 }),
        },
      });
      return { id: comment.id, created: comment.created_at };
    },
  },
];

export async function figmaAccount(ctx: ToolContext) {
  const user = await figma(ctx, "/me");
  return { label: String(user.email || user.handle), metadata: {} };
}
