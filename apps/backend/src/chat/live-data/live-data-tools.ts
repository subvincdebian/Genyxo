import type { MapsService } from "../maps/maps.service";
import { LiveDataService, type Market } from "./live-data.service";

/**
 * Exact numbers with a card, in every text chat: exchange rates and crypto
 * prices (genyxo_market) and the time in places (genyxo_world_time). The
 * model reads the same numbers the card shows, so the two never disagree.
 */
const TOOLS = [
  {
    name: "genyxo_market",
    label: "Checking the rate",
    description:
      "Live exchange rate or crypto price with its source and time: a currency in another (ECB reference rates), or a coin in a currency (CoinGecko). Converts an amount if given. The user sees a card with a chart.",
    parameters: {
      type: "object",
      properties: {
        from: {
          type: "string",
          description:
            'What to price: an ISO currency code ("USD", "EUR") or a coin ticker or name ("BTC", "ethereum")',
        },
        to: {
          type: "string",
          description:
            'What to price it in: an ISO currency code or a coin ticker; default "USD"',
        },
        amount: {
          type: "number",
          description: "Amount of `from` to convert; default 1",
        },
      },
      required: ["from"],
    },
  },
  {
    name: "genyxo_world_time",
    label: "Checking the time",
    description:
      "The current local time, date and time zone in up to four places, and the difference from the user's time. The user sees a live world-clock card.",
    parameters: {
      type: "object",
      properties: {
        places: {
          type: "array",
          items: { type: "string" },
          description:
            'Place names as the user said them, e.g. ["Tokyo", "New York"]',
        },
      },
      required: ["places"],
    },
  },
] as const;

export const LIVE_DATA_PROMPT =
  "For an exchange rate or a crypto price call genyxo_market; for the time in a place call genyxo_world_time. Use only the numbers they return and say how fresh they are (the date or time and the source); never give rates, prices or times from memory. The user sees a card, so keep the text to one or two sentences.";

export const liveDataGeminiDeclarations = () =>
  TOOLS.map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  }));
export const liveDataOpenAiTools = () =>
  TOOLS.map(({ name, description, parameters }) => ({
    type: "function" as const,
    function: { name, description, parameters },
  }));
export const isLiveDataTool = (name: string) =>
  TOOLS.some((tool) => tool.name === name);
export const liveDataActivity = (name: string) =>
  TOOLS.find((tool) => tool.name === name)?.label || "Checking";

const card = (kind: string, data: unknown) =>
  `\n\n\`\`\`genyxo-${kind}\n${JSON.stringify(data)}\n\`\`\`\n\n`;

function marketForModel(market: Market) {
  return {
    [`${market.amount} ${market.base}`]: `${market.result} ${market.quote}`,
    rate: `1 ${market.base} = ${market.rate} ${market.quote}`,
    change:
      market.change === null
        ? null
        : `${market.change > 0 ? "+" : ""}${market.change}% over ${market.changePeriod}`,
    asOf: market.asOf,
    source: market.source,
  };
}

/** "UTC+05:30" for a zone at a moment. */
function offsetOf(timeZone: string, at: Date) {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longOffset",
  })
    .formatToParts(at)
    .find((part) => part.type === "timeZoneName")?.value;
  return (name || "GMT").replace("GMT", "UTC") || "UTC";
}
const minutesOf = (offset: string) => {
  const match = /([+-])(\d{2}):?(\d{2})?/.exec(offset);
  return match
    ? (match[1] === "-" ? -1 : 1) *
        (Number(match[2]) * 60 + Number(match[3] || 0))
    : 0;
};

export async function runLiveDataTool(
  services: { data: LiveDataService; maps: MapsService },
  name: string,
  args: Record<string, unknown>,
  context: { language?: string; timezone?: string },
) {
  try {
    if (name === "genyxo_market") {
      const amount = Number(args.amount ?? 1);
      const text = (value: unknown, fallback: string) =>
        typeof value === "string" && value.trim() ? value : fallback;
      const market = await services.data.market(
        text(args.from, ""),
        text(args.to, "USD"),
        Number.isFinite(amount) && amount > 0 ? amount : 1,
      );
      return {
        markdown: card("market", market),
        output: marketForModel(market),
      };
    }
    if (name === "genyxo_world_time") {
      const names = (Array.isArray(args.places) ? args.places : [args.places])
        .map((place) => (typeof place === "string" ? place.trim() : ""))
        .filter(Boolean)
        .slice(0, 4);
      if (!names.length)
        return { output: { error: "Say which places to show the time for." } };
      const now = new Date();
      const userZone = context.timezone || "UTC";
      const found = await Promise.all(
        names.map((place) =>
          services.maps.geocode(place, context.language).catch(() => null),
        ),
      );
      const places = found
        .map((place, index) =>
          place?.timezone
            ? {
                name: place.name,
                country: place.country,
                timezone: place.timezone,
                query: names[index],
              }
            : null,
        )
        .filter((place): place is NonNullable<typeof place> => Boolean(place));
      if (!places.length)
        return {
          output: {
            error: `No place found for ${names.join(", ")}. Ask the user which place they mean.`,
          },
        };
      const userOffset = minutesOf(offsetOf(userZone, now));
      return {
        markdown: card("time", {
          places: places.map(({ query: _query, ...place }) => place),
          userTimezone: userZone,
          at: now.toISOString(),
        }),
        output: {
          measuredAt: now.toISOString(),
          userTimeZone: userZone,
          places: places.map((place) => {
            const offset = offsetOf(place.timezone, now);
            const difference = (minutesOf(offset) - userOffset) / 60;
            return {
              place: [place.name, place.country].filter(Boolean).join(", "),
              localTime: new Intl.DateTimeFormat("en-GB", {
                timeZone: place.timezone,
                dateStyle: "full",
                timeStyle: "short",
              }).format(now),
              timeZone: `${place.timezone} (${offset})`,
              hoursFromUser: difference,
            };
          }),
          ...(found.some((place) => !place?.timezone)
            ? { notFound: names.filter((_, index) => !found[index]?.timezone) }
            : {}),
        },
      };
    }
    return { output: { error: "Unknown tool" } };
  } catch (error) {
    return {
      output: {
        error: String(
          (error as Error)?.message ||
            "The data service is unavailable right now",
        ).slice(0, 200),
      },
    };
  }
}

const FENCES = /```genyxo-(market|time)\n(\{.*\})\n```/g;
/** Later turns see one line instead of a rate or clock card's data. */
export function describeLiveDataFences(content: string) {
  if (
    !content.includes("```genyxo-market") &&
    !content.includes("```genyxo-time")
  )
    return content;
  return content.replace(FENCES, (_match, kind: string, json: string) => {
    try {
      const data = JSON.parse(json);
      if (kind === "market")
        return `[Rate ${data.asOf}: ${data.amount} ${data.base} = ${data.result} ${data.quote} (${data.source})]`;
      return `[World clock at ${data.at}: ${(data.places || []).map((place: { name: string; timezone: string }) => `${place.name} (${place.timezone})`).join(", ")}]`;
    } catch {
      return kind === "market" ? "[Rate]" : "[World clock]";
    }
  });
}
