import { MapsService } from "../maps/maps.service";
import { runWeatherTool, usualUnits } from "./weather-tools";

const forecast = {
  latitude: 35.6,
  longitude: -82.55,
  timezone: "America/New_York",
  current: {
    time: "2026-12-06T15:00",
    temperature_2m: 47.4,
    apparent_temperature: 43.6,
    weather_code: 0,
    wind_speed_10m: 6.2,
    wind_direction_10m: 225,
    wind_gusts_10m: 14.8,
    relative_humidity_2m: 52,
    is_day: 1,
    uv_index: 2.34,
    precipitation: 0,
  },
  hourly: {
    time: [
      "2026-12-06T14:00",
      "2026-12-06T15:00",
      "2026-12-06T16:00",
      "2026-12-06T17:00",
    ],
    temperature_2m: [46.1, 47.4, 46.2, 44],
    weather_code: [0, 0, 2, 3],
    precipitation_probability: [0, 0, 10, 40],
    is_day: [1, 1, 1, 0],
  },
  daily: {
    time: ["2026-12-06", "2026-12-07"],
    weather_code: [0, 61],
    temperature_2m_max: [48.6, 44.2],
    temperature_2m_min: [31.4, 33.8],
    precipitation_probability_max: [40, 85],
    sunrise: ["2026-12-06T07:29", "2026-12-07T07:30"],
    sunset: ["2026-12-06T17:14", "2026-12-07T17:14"],
    uv_index_max: [2.9, 1.2],
  },
};

const places = [
  {
    name: "Paris",
    admin1: "Île-de-France",
    country: "France",
    country_code: "FR",
    latitude: 48.85,
    longitude: 2.35,
  },
  {
    name: "Paris",
    admin1: "Texas",
    country: "United States",
    country_code: "US",
    latitude: 33.66,
    longitude: -95.55,
  },
];

function service() {
  const maps = new MapsService();
  const getJson = jest
    .spyOn(maps as any, "getJson")
    .mockImplementation(async (url: unknown) => {
      const target = String(url);
      if (target.includes("geocoding-api"))
        return target.includes("name=Nowhere") ? {} : { results: places };
      return forecast;
    });
  jest
    .spyOn(maps, "reverse")
    .mockResolvedValue({ label: "Asheville", city: "Asheville" });
  return { maps, getJson };
}

describe("weather tool", () => {
  it("uses °F and mph where people do, °C elsewhere", () => {
    expect(usualUnits("US")).toBe("imperial");
    expect(usualUnits("de")).toBe("metric");
    expect(usualUnits(undefined, ["en-US", "en"])).toBe("imperial");
    expect(usualUnits(undefined, ["uk-UA"])).toBe("metric");
    expect(usualUnits()).toBe("metric");
  });

  it("finds a place by name and narrows it by region", async () => {
    const { maps } = service();
    expect(await maps.geocode("Paris")).toMatchObject({
      lat: 48.85,
      label: "Paris, Île-de-France, France",
    });
    expect(await maps.geocode("Paris, Texas")).toMatchObject({
      lat: 33.66,
      lng: -95.55,
    });
    expect(await maps.geocode("Nowhere")).toBeNull();
  });

  it("returns the card and the same numbers for the model", async () => {
    const { maps, getJson } = service();
    const result = await runWeatherTool(
      maps,
      { place: "Paris, Texas" },
      { units: "imperial" },
    );
    const request = String(
      getJson.mock.calls.find(([url]) =>
        String(url).includes("/v1/forecast"),
      )?.[0],
    );
    expect(request).toContain("latitude=33.6600");
    expect(request).toContain("temperature_unit=fahrenheit");
    expect(request).toContain("wind_speed_unit=mph");
    expect(request).toContain("forecast_days=7");

    const card = JSON.parse(
      /```genyxo-weather\n(.*)\n```/.exec(result.markdown!)![1],
    );
    expect(card).toMatchObject({
      place: "Paris",
      units: "imperial",
      timezone: "America/New_York",
      updatedAt: "2026-12-06T15:00",
      temperature: 47,
      feelsLike: 44,
      windDirection: 225,
      uvIndex: 2.3,
      high: 49,
      low: 31,
      sunset: "17:14",
    });
    // The hours start at the current hour and know night from day.
    expect(card.hours.map((hour: { time: string }) => hour.time)).toEqual([
      "15:00",
      "16:00",
      "17:00",
    ]);
    expect(card.hours[2]).toMatchObject({ isDay: false, rainChance: 40 });
    expect(card.days[1]).toMatchObject({
      date: "2026-12-07",
      condition: "Rain",
      high: 44,
      low: 34,
      rainChance: 85,
    });

    expect(result.output).toMatchObject({
      place: "Paris",
      units: { temperature: "°F", wind: "mph" },
      now: { temperature: 47, condition: "Clear" },
      today: { high: 49, low: 31, chanceOfRain: 40 },
      source: "Open-Meteo",
    });
  });

  it("uses the shared location, the asked units, and says when it cannot tell where", async () => {
    const { maps, getJson } = service();
    const here = await runWeatherTool(
      maps,
      { units: "metric" },
      { origin: { lat: 35.6, lng: -82.55 }, units: "imperial" },
    );
    expect((here.output as { place: string }).place).toBe("Asheville");
    expect(String(getJson.mock.calls.at(-1)?.[0])).toContain(
      "temperature_unit=celsius",
    );

    const nowhere = await runWeatherTool(maps, {}, { units: "metric" });
    expect(nowhere.markdown).toBeUndefined();
    expect((nowhere.output as { error: string }).error).toMatch(
      /Ask the user which city/,
    );

    const unknown = await runWeatherTool(
      maps,
      { place: "Nowhere" },
      { units: "metric" },
    );
    expect((unknown.output as { error: string }).error).toMatch(
      /No place called "Nowhere"/,
    );
  });
});
