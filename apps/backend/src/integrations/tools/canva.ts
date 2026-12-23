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

const CANVA = "https://api.canva.com/rest/v1";
const seg = encodeURIComponent;
const EXPORT_CHECKS = 10;
const cursor = s("Continue from an earlier result");

const design = (item: any) => ({
  id: item.id,
  title: item.title,
  pages: item.page_count,
  updated: item.updated_at
    ? new Date(item.updated_at * 1000).toISOString()
    : undefined,
  editUrl: item.urls?.edit_url,
  viewUrl: item.urls?.view_url,
});

export const canvaTools: IntegrationTool[] = [
  {
    name: "canva_search_designs",
    pluginId: "canva",
    label: "Searching designs",
    description:
      "Find the user's Canva designs by words in them, or list the latest ones without a query.",
    parameters: object({ query: s("Words to look for"), cursor }),
    run: async (ctx, args) => {
      const query = str(args, "query", { max: 255 });
      const data = await ctx.fetch(`${CANVA}/designs`, {
        query: {
          query,
          sort_by: query ? "relevance" : "modified_descending",
          continuation: str(args, "cursor", { max: 2000 }),
        },
      });
      return {
        designs: (data.items || []).map(design),
        cursor: data.continuation || undefined,
      };
    },
  },
  {
    name: "canva_list_folder",
    pluginId: "canva",
    label: "Opening a folder",
    description:
      "List designs, folders and images in a Canva folder. Without folderId it lists the top level.",
    parameters: object({ folderId: s("Folder id"), cursor }),
    run: async (ctx, args) => {
      const data = await ctx.fetch(
        `${CANVA}/folders/${seg(str(args, "folderId", { max: 100 }) || "root")}/items`,
        { query: { continuation: str(args, "cursor", { max: 2000 }) } },
      );
      return {
        items: (data.items || []).map((item: any) =>
          item.type === "design"
            ? { type: "design", ...design(item.design || {}) }
            : {
                type: item.type,
                id: item[item.type]?.id,
                name: item[item.type]?.name,
              },
        ),
        cursor: data.continuation || undefined,
      };
    },
  },
  {
    name: "canva_create_design",
    pluginId: "canva",
    label: "Creating a design",
    description:
      "Create an empty Canva design and get its edit link. Give a type, or a width and height in pixels.",
    write: true,
    risk: "low",
    parameters: object(
      {
        title: s("Design title"),
        type: {
          type: "string",
          enum: ["presentation", "doc", "whiteboard", "email"],
        },
        width: n("Width in pixels, 40 to 8000"),
        height: n("Height in pixels, 40 to 8000"),
      },
      ["title"],
    ),
    preview: (args) => ({
      title: "Create a Canva design",
      fields: [
        { label: "Title", value: String(args.title || "") },
        {
          label: "Format",
          value: String(
            args.type || `${args.width || "?"} × ${args.height || "?"} px`,
          ),
        },
      ],
    }),
    run: async (ctx, args) => {
      const type = str(args, "type", { max: 20 });
      const width = int(args, "width", 0, 8000);
      const height = int(args, "height", 0, 8000);
      if (!type && (width < 40 || height < 40))
        throw new ToolInputError(
          "Give a type, or a width and height of at least 40 pixels",
        );
      const data = await ctx.fetch(`${CANVA}/designs`, {
        json: {
          type: "type_and_asset",
          title: need(args, "title", 255),
          design_type: type
            ? { type: "preset", name: type }
            : { type: "custom", width, height },
        },
      });
      return design(data.design || {});
    },
  },
  {
    name: "canva_export_design",
    pluginId: "canva",
    label: "Exporting a design",
    description:
      "Export a Canva design and get download links that work for 24 hours. If it is still running, call again with the returned exportId.",
    parameters: object({
      designId: s("Design id from canva_search_designs"),
      format: { type: "string", enum: ["pdf", "png", "pptx"] },
      exportId: s("Export id from an earlier call"),
    }),
    run: async (ctx, args) => {
      const known = str(args, "exportId", { max: 100 });
      let { job } = known
        ? await ctx.fetch(`${CANVA}/exports/${seg(known)}`)
        : await ctx.fetch(`${CANVA}/exports`, {
            json: {
              design_id: need(args, "designId", 100),
              format: { type: str(args, "format", { max: 4 }) || "pdf" },
            },
          });
      for (
        let check = 0;
        job.status === "in_progress" && check < EXPORT_CHECKS;
        check++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        ({ job } = await ctx.fetch(`${CANVA}/exports/${seg(job.id)}`));
      }
      if (job.status === "failed")
        throw new ToolInputError(
          `Canva could not export this design: ${job.error?.message || "unknown reason"}`,
        );
      return { exportId: job.id, status: job.status, urls: job.urls };
    },
  },
];

export async function canvaAccount(ctx: ToolContext) {
  const data = await ctx.fetch(`${CANVA}/users/me/profile`);
  return {
    label: String(data.profile?.display_name || "Canva"),
    metadata: {},
  };
}
