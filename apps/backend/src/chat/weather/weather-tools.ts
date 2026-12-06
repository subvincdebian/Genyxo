import type { MapsService, Weather, WeatherUnits } from "../maps/maps.service";

/**
 * The weather tool, available in every chat: by place name (geocoded, not
 * guessed by the model), by coordinates, or at the location the user shared.
 * The user sees a weather card; the model reads the same numbers, so the
 * text and the card never disagree.
 */
const WEATHER_TOOL = {
  name: "genyxo_weather",
  label: "Checking the weather",
  description:
    "Live weather from Open-Meteo: current conditions, the next 24 hours and a 7-day forecast (temperature, condition, chance of rain, wind, humidity, UV, sunrise and sunset). Give a place by name, or coordinates, or nothing for the user's shared location. The user sees a weather card.",
  parameters: {
    type: "object",
    properties: {
      place: {
        type: "string",
        description:
          'Place name as the user said it, with region or country when it is ambiguous, e.g. "Asheville, North Carolina" or "Paris, France"',
      },
      lat: { type: "number", description: "Latitude, when known exactly" },
      lng: { type: "number", description: "Longitude, when known exactly" },
      units: {
        type: "string",
        enum: ["metric", "imperial"],
        description:
          "Only when the user asks for Celsius/metric or Fahrenheit/imperial; otherwise their usual units are used",
      },
    },
  },
};

export const WEATHER_PROMPT = [
  "For any question about weather, temperature, rain, snow, wind or a forecast, call genyxo_weather and use only the numbers it returns; never estimate the weather from memory or from web pages.",
  "The user sees a detailed weather card, so answer in one to three sentences with what matters for their question (now, later today, or the day they asked about), in their language and in the units the tool returned.",
].join(" ");

export const weatherGeminiDeclarations = () => [
  {
    name: WEATHER_TOOL.name,
    description: WEATHER_TOOL.description,
    parameters: WEATHER_TOOL.parameters,
  },
];
export const weatherOpenAiTools = () => [
  {
    type: "function" as const,
    function: {
      name: WEATHER_TOOL.name,
      description: WEATHER_TOOL.description,
      parameters: WEATHER_TOOL.parameters,
    },
  },
];
export const isWeatherTool = (name: string) => name === WEATHER_TOOL.name;
export const WEATHER_ACTIVITY = WEATHER_TOOL.label;

/** Countries that use °F and mph day to day. */
const IMPERIAL_COUNTRIES = new Set([
  "US",
  "LR",
  "MM",
  "PR",
  "GU",
  "VI",
  "AS",
  "MP",
  "BS",
  "KY",
  "PW",
  "FM",
  "MH",
]);

/** The user's usual units: their country, else the region in their browser locales. */
export function usualUnits(
  country?: string,
  locales: string[] = [],
): WeatherUnits {
  if (country)
    return IMPERIAL_COUNTRIES.has(country.toUpperCase())
      ? "imperial"
      : "metric";
  const region = locales[0]?.split("-")[1];
  return region && IMPERIAL_COUNTRIES.has(region.toUpperCase())
    ? "imperial"
    : "metric";
}

export type WeatherContext = {
  /** Shared on the Maps page or by the browser; the default place. */
  origin?: { lat: number; lng: number };
  language?: string;
  units: WeatherUnits;
};

const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : Number(value);

/** What the model reads: the card's numbers, trimmed to what an answer needs. */
function forModel(weather: Weather) {
  const unit =
    weather.units === "imperial"
      ? { temperature: "°F", wind: "mph", rain: "in" }
      : { temperature: "°C", wind: "km/h", rain: "mm" };
  return {
    place: weather.place,
    timezone: weather.timezone,
    measuredAt: weather.updatedAt,
    units: unit,
    now: {
      temperature: weather.temperature,
      feelsLike: weather.feelsLike,
      condition: weather.condition,
      wind: weather.wind,
      windGusts: weather.windGusts,
      humidity: weather.humidity,
      uvIndex: weather.uvIndex,
    },
    today: {
      high: weather.high,
      low: weather.low,
      chanceOfRain: weather.rainChance,
      sunrise: weather.sunrise,
      sunset: weather.sunset,
    },
    nextHours: weather.hours.slice(0, 12).map((hour) => ({
      time: hour.time,
      temperature: hour.temperature,
      chanceOfRain: hour.rainChance,
    })),
    nextDays: weather.days.map((day) => ({
      date: day.date,
      condition: day.condition,
      high: day.high,
      low: day.low,
      chanceOfRain: day.rainChance,
    })),
    source: "Open-Meteo",
  };
}

/** Runs genyxo_weather: `markdown` is the card, `output` what the model reads. */
export async function runWeatherTool(
  service: MapsService,
  args: Record<string, unknown>,
  context: WeatherContext,
) {
  try {
    const units: WeatherUnits =
      args.units === "imperial" || args.units === "metric"
        ? args.units
        : context.units;
    const lat = number(args.lat);
    const lng = number(args.lng);
    const placeName =
      typeof args.place === "string" ? args.place.trim().slice(0, 120) : "";
    let point =
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
        ? { lat, lng }
        : null;
    let label = "";
    if (!point && placeName) {
      const found = await service.geocode(placeName, context.language);
      if (!found)
        return {
          output: {
            error: `No place called "${placeName}" was found. Ask the user which place they mean.`,
          },
        };
      point = { lat: found.lat, lng: found.lng };
      label = found.name;
    }
    point ||= context.origin
      ? { lat: context.origin.lat, lng: context.origin.lng }
      : null;
    if (!point)
      return {
        output: {
          error:
            "No place given and the user's location is not shared. Ask the user which city they want the weather for.",
        },
      };
    const weather = await service.weather(point, {
      language: context.language,
      units,
      place: label || undefined,
    });
    return {
      markdown: `\n\n\`\`\`genyxo-weather\n${JSON.stringify(weather)}\n\`\`\`\n\n`,
      output: forModel(weather),
    };
  } catch (error) {
    return {
      output: {
        error: String(
          (error as Error)?.message || "Weather service unavailable",
        ).slice(0, 200),
      },
    };
  }
}
