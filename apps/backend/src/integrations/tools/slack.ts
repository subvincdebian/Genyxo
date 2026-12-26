import { ProviderError } from "./http";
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
  ToolInputError,
} from "./types";

const API = "https://slack.com/api";
const PAGE = 15;
const PEOPLE_PAGES = 5;

type Query = Record<string, string | number | boolean | undefined>;

async function slack(
  ctx: ToolContext,
  method: string,
  init: { query?: Query; json?: Record<string, unknown> },
) {
  const data = await ctx
    .fetch(`${API}/${method}`, init)
    .catch((error: unknown) => {
      if (error instanceof ProviderError && error.status === 429)
        throw new ToolInputError(
          "Slack allows this app to read messages about once a minute. Wait a minute before trying again",
        );
      throw error;
    });
  if (!data.ok)
    throw new ToolInputError(
      `Slack refused the request: ${String(data.error || "unknown_error").slice(0, 200)}`,
    );
  return data;
}

const nameOf = (user: any): string =>
  user?.profile?.display_name || user?.real_name || user?.name || "";

const conversationId = (args: Record<string, any>) => {
  const id = need(args, "channel", 40).trim();
  if (!/^[CDG][A-Z0-9]{5,}$/.test(id))
    throw new ToolInputError(
      '"channel" must be a conversation id from slack_list_conversations',
    );
  return id;
};

const threadId = (value: string) => {
  if (!/^\d{6,}\.\d+$/.test(value))
    throw new ToolInputError("The thread must be a message ts");
  return value;
};

async function readable(ctx: ToolContext, messages: any[]) {
  const ids = new Set<string>();
  for (const message of messages) {
    if (message.user) ids.add(message.user);
    for (const match of String(message.text || "").matchAll(
      /<@([UW][A-Z0-9]+)/g,
    ))
      ids.add(match[1]);
  }
  const names = new Map(
    await Promise.all(
      [...ids].slice(0, 30).map(async (id): Promise<[string, string]> => {
        const data = await slack(ctx, "users.info", {
          query: { user: id },
        }).catch(() => null);
        return [id, nameOf(data?.user) || id];
      }),
    ),
  );
  return messages.map((message) => ({
    ts: message.ts,
    time: new Date(Number(message.ts) * 1000).toISOString(),
    from: names.get(message.user) || message.user || message.username,
    text: String(message.text || "").replace(
      /<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g,
      (_match, id) => `@${names.get(id) || id}`,
    ),
    replies: message.reply_count || undefined,
    files: message.files?.map((file: any) => file.name),
  }));
}

export const slackTools: IntegrationTool[] = [
  {
    name: "slack_list_conversations",
    pluginId: "slack",
    label: "Listing Slack channels",
    description:
      "List the user's Slack channels with their ids, or their direct messages with direct=true. Filter channels by part of the name.",
    parameters: object({
      name: s("Part of the channel name"),
      direct: b("List direct and group messages instead of channels"),
      cursor: s("Continue from an earlier result"),
    }),
    run: async (ctx, args) => {
      const direct = args.direct === true || args.direct === "true";
      const data = await slack(ctx, "conversations.list", {
        query: {
          types: direct ? "im,mpim" : "public_channel,private_channel",
          exclude_archived: true,
          limit: 200,
          cursor: str(args, "cursor", { max: 1000 }),
        },
      });
      const wanted = str(args, "name", { max: 100 })
        ?.replace(/^#/, "")
        .toLowerCase();
      return {
        conversations: data.channels
          .filter(
            (channel: any) =>
              direct || !wanted || String(channel.name).includes(wanted),
          )
          .map((channel: any) => ({
            id: channel.id,
            name: channel.name,
            userId: channel.user,
            private: channel.is_private,
            joined: channel.is_member,
            topic: channel.topic?.value || undefined,
          })),
        cursor: data.response_metadata?.next_cursor || undefined,
      };
    },
  },
  {
    name: "slack_find_people",
    pluginId: "slack",
    label: "Finding people in Slack",
    description: "Find workspace members by name or email and get their ids.",
    parameters: object({ query: s("Name or email"), limit: n("Up to 50") }, [
      "query",
    ]),
    run: async (ctx, args) => {
      const query = need(args, "query", 200).trim().toLowerCase();
      const limit = int(args, "limit", 10, 50);
      const found: object[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < PEOPLE_PAGES; page++) {
        const data = await slack(ctx, "users.list", {
          query: { limit: 200, cursor },
        });
        for (const user of data.members) {
          const fields = [
            user.name,
            user.real_name,
            user.profile?.display_name,
            user.profile?.email,
          ];
          if (
            !user.deleted &&
            fields.some((field) =>
              String(field || "")
                .toLowerCase()
                .includes(query),
            )
          )
            found.push({
              id: user.id,
              name: nameOf(user),
              email: user.profile?.email,
              title: user.profile?.title || undefined,
            });
        }
        cursor = data.response_metadata?.next_cursor || undefined;
        if (!cursor || found.length >= limit) break;
      }
      return {
        people: found.slice(0, limit),
        ...(cursor && found.length < limit
          ? { note: "Large workspace: only the first members were searched" }
          : {}),
      };
    },
  },
  {
    name: "slack_read_conversation",
    pluginId: "slack",
    label: "Reading Slack messages",
    description:
      "Read the latest messages of a channel or direct message, newest first, up to 15 at a time. Slack allows about one read a minute, so call it once and only page further when the user needs it.",
    parameters: object(
      {
        channel: s("Conversation id from slack_list_conversations"),
        cursor: s("Continue from an earlier result"),
      },
      ["channel"],
    ),
    run: async (ctx, args) => {
      const data = await slack(ctx, "conversations.history", {
        query: {
          channel: conversationId(args),
          limit: PAGE,
          cursor: str(args, "cursor", { max: 1000 }),
        },
      });
      return {
        messages: await readable(ctx, data.messages),
        cursor: data.response_metadata?.next_cursor || undefined,
      };
    },
  },
  {
    name: "slack_read_thread",
    pluginId: "slack",
    label: "Reading a Slack thread",
    description:
      "Read a thread, up to 15 messages at a time. Slack allows about one read a minute.",
    parameters: object(
      {
        channel: s("Conversation id"),
        thread: s("ts of the message that started the thread"),
        cursor: s("Continue from an earlier result"),
      },
      ["channel", "thread"],
    ),
    run: async (ctx, args) => {
      const data = await slack(ctx, "conversations.replies", {
        query: {
          channel: conversationId(args),
          ts: threadId(need(args, "thread", 40)),
          limit: PAGE,
          cursor: str(args, "cursor", { max: 1000 }),
        },
      });
      return {
        messages: await readable(ctx, data.messages),
        cursor: data.response_metadata?.next_cursor || undefined,
      };
    },
  },
  {
    name: "slack_send_message",
    pluginId: "slack",
    label: "Sending a Slack message",
    description:
      "Send a message as the user to a channel, a direct message or a person, or reply in a thread. Needs the user's confirmation.",
    write: true,
    risk: "high",
    parameters: object(
      {
        channel: s(
          "Conversation id from slack_list_conversations, or a person's id from slack_find_people",
        ),
        destination: s(
          "Human-readable channel or person name for the confirmation card",
        ),
        text: s("Message text"),
        thread: s("ts of the message to reply to"),
      },
      ["channel", "destination", "text"],
    ),
    preview: (args) => ({
      title: args.thread ? "Reply in Slack" : "Send a Slack message",
      fields: [
        {
          label: "To",
          value: `${String(args.destination || "")} (${String(args.channel || "")})`,
        },
      ],
      body: String(args.text || ""),
    }),
    run: async (ctx, args) => {
      const text = need(args, "text", 12_000);
      const thread = str(args, "thread", { max: 40 });
      const target = need(args, "channel", 40).trim();
      const channel = /^[UW][A-Z0-9]{5,}$/.test(target)
        ? (await slack(ctx, "conversations.open", { json: { users: target } }))
            .channel.id
        : conversationId(args);
      const data = await slack(ctx, "chat.postMessage", {
        json: {
          channel,
          text,
          ...(thread ? { thread_ts: threadId(thread) } : {}),
        },
      });
      return { sent: true, channel: data.channel, ts: data.ts };
    },
  },
];

export async function slackAccount(ctx: ToolContext) {
  const data = await slack(ctx, "auth.test", { json: {} });
  return {
    label: `${data.user} · ${data.team}`,
    metadata: { workspace: data.team },
  };
}
