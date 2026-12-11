"use client";
import { useMemo, type CSSProperties } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./WeatherCard.module.css";

/** What genyxo_weather sends (older cards in saved chats may lack the newer fields). */
export type WeatherData = {
  place: string;
  temperature: number;
  feelsLike: number;
  code: number;
  isDay: boolean;
  wind: number;
  humidity: number;
  high: number;
  low: number;
  rainChance: number;
  sunrise: string;
  sunset: string;
  hours: { time: string; at?: string; temperature: number; code: number; rainChance: number; isDay?: boolean }[];
  units?: "metric" | "imperial";
  updatedAt?: string;
  windDirection?: number;
  windGusts?: number;
  uvIndex?: number;
  days?: { date: string; code: number; high: number; low: number; rainChance: number; sunrise: string; sunset: string }[];
};

type Kind = "clear" | "mostly" | "partly" | "cloud" | "fog" | "drizzle" | "rain" | "showers" | "snow" | "storm";

/** WMO weather codes (as Open-Meteo reports them) grouped the way people describe the sky. */
function kindOf(code: number): Kind {
  if (code === 0) return "clear";
  if (code === 1) return "mostly";
  if (code === 2) return "partly";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if (code >= 61 && code <= 67) return "rain";
  if (code >= 80 && code <= 82) return "showers";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloud";
}

const CONDITION: Record<Kind, [string, string]> = {
  clear: ["weather.clear", "Clear"],
  mostly: ["weather.mostly_clear", "Mostly clear"],
  partly: ["weather.partly_cloudy", "Partly cloudy"],
  cloud: ["weather.cloudy", "Cloudy"],
  fog: ["weather.fog", "Fog"],
  drizzle: ["weather.drizzle", "Drizzle"],
  rain: ["weather.rain", "Rain"],
  showers: ["weather.showers", "Showers"],
  snow: ["weather.snow", "Snow"],
  storm: ["weather.thunderstorm", "Thunderstorm"],
};

/** Filled icons in the colours Apple uses: yellow sun, white cloud, blue rain. */
function Icon({ code, day = true, size = 24, sun }: { code?: number; day?: boolean; size?: number; sun?: "rise" | "set" }) {
  const cloud = <path d="M7.2 19.5h10.3a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6 3.2 3.2 0 0 0 .6 6.4Z" fill="#fff" />;
  const sunDisc = (cx: number, cy: number, r: number) => (
    <g fill="#ffd60a" stroke="#ffd60a" strokeWidth="1.6" strokeLinecap="round">
      <circle cx={cx} cy={cy} r={r} stroke="none" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => {
        const radians = (angle * Math.PI) / 180;
        return <line key={angle} x1={cx + Math.cos(radians) * (r + 2.2)} y1={cy + Math.sin(radians) * (r + 2.2)} x2={cx + Math.cos(radians) * (r + 3.8)} y2={cy + Math.sin(radians) * (r + 3.8)} />;
      })}
    </g>
  );
  const moon = (cx: number, cy: number, r: number) => <path d={`M${cx + r * 0.2} ${cy - r}a${r} ${r} 0 1 0 ${r * 0.8} ${r * 1.55}A${r * 0.85} ${r * 0.85} 0 0 1 ${cx + r * 0.2} ${cy - r}Z`} fill="#f2f4ff" />;
  let body;
  if (sun) {
    body = (
      <>
        <path d="M5 18a7 7 0 0 1 14 0" fill="#ffd60a" />
        <path d="M3 18.5h18" stroke="#ffd60a" strokeWidth="1.6" strokeLinecap="round" />
        <path d={sun === "rise" ? "M12 10V4.5m-2.4 2.4L12 4.5l2.4 2.4" : "M12 4.5V10m-2.4-2.4L12 10l2.4-2.4"} stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </>
    );
  } else {
    const kind = kindOf(code ?? 3);
    const drops = (color: string, count = 3) => (
      <g stroke={color} strokeWidth="1.7" strokeLinecap="round">
        {Array.from({ length: count }, (_, index) => <line key={index} x1={9 + index * 3.4} y1={21} x2={8.2 + index * 3.4} y2={23} />)}
      </g>
    );
    if (kind === "clear") body = day ? sunDisc(12, 12, 4.6) : moon(11, 12, 6.5);
    else if (kind === "mostly" || kind === "partly")
      body = (
        <>
          {day ? sunDisc(15, 8, 3.4) : moon(15, 8, 4.2)}
          <g transform="translate(-1 1)">{cloud}</g>
        </>
      );
    else if (kind === "fog")
      body = (
        <>
          <g transform="translate(0 -2)">{cloud}</g>
          <path d="M5 20.5h14M7 23h10" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity=".85" />
        </>
      );
    else if (kind === "drizzle" || kind === "rain" || kind === "showers")
      body = (
        <>
          {kind === "showers" && (day ? sunDisc(16, 6.5, 2.8) : moon(16, 6.5, 3.4))}
          <g transform="translate(0 -3)">{cloud}</g>
          {drops("#64d2ff", kind === "drizzle" ? 2 : 3)}
        </>
      );
    else if (kind === "snow")
      body = (
        <>
          <g transform="translate(0 -3)">{cloud}</g>
          <g fill="#fff">
            <circle cx="9" cy="21.5" r="1.1" />
            <circle cx="12.4" cy="22.6" r="1.1" />
            <circle cx="15.8" cy="21.5" r="1.1" />
          </g>
        </>
      );
    else if (kind === "storm")
      body = (
        <>
          <g transform="translate(0 -3)">{cloud}</g>
          <path d="m12.8 17.5-2.6 3.8h2.4l-1.6 3" stroke="#ffd60a" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      );
    else body = cloud;
  }
  return (
    <svg className={styles.icon} width={size} height={size} viewBox="0 0 24 25" aria-hidden="true">
      {body}
    </svg>
  );
}

/** Open-Meteo times are local to the place: read them as wall-clock times, never shifted. */
const wallClock = (value: string) => {
  const [date, time = "00:00"] = value.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, hour || 0, minute || 0));
};

/** Temperature in °C to a colour on Apple Weather's scale, for the range bars. */
function warmth(celsius: number) {
  const stops: [number, [number, number, number]][] = [
    [-10, [94, 92, 230]],
    [0, [90, 200, 250]],
    [10, [99, 230, 190]],
    [18, [168, 224, 99]],
    [24, [255, 214, 10]],
    [30, [255, 159, 10]],
    [38, [255, 69, 58]],
  ];
  if (celsius <= stops[0][0]) return `rgb(${stops[0][1].join(",")})`;
  for (let index = 1; index < stops.length; index++) {
    const [to, high] = stops[index];
    const [from, low] = stops[index - 1];
    if (celsius <= to) {
      const share = (celsius - from) / (to - from);
      return `rgb(${low.map((value, channel) => Math.round(value + (high[channel] - value) * share)).join(",")})`;
    }
  }
  return `rgb(${stops[stops.length - 1][1].join(",")})`;
}

function uvLevel(index: number): [string, string] {
  if (index < 3) return ["weather.uv_low", "Low"];
  if (index < 6) return ["weather.uv_moderate", "Moderate"];
  if (index < 8) return ["weather.uv_high", "High"];
  if (index < 11) return ["weather.uv_very_high", "Very high"];
  return ["weather.uv_extreme", "Extreme"];
}

/**
 * Weather in the style of Apple Weather: the sky's colour for the time of
 * day, now with today's range, the next 24 hours with sunrise and sunset in
 * place, seven days with temperature bars on one shared scale, and the
 * details that matter. Every number comes from Open-Meteo through the
 * genyxo_weather tool, in the place's own time and the user's units.
 */
export function WeatherCard({ data }: { data: WeatherData }) {
  const { t, lang } = useLanguage();
  const metric = data.units !== "imperial";
  const toCelsius = (value: number) => (metric ? value : ((value - 32) * 5) / 9);
  const format = useMemo(
    () => ({
      hour: new Intl.DateTimeFormat(lang, { hour: "numeric", timeZone: "UTC" }),
      time: new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }),
      weekday: new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" }),
    }),
    [lang],
  );
  const condition = t(...CONDITION[kindOf(data.code)]);
  const now = data.updatedAt ? wallClock(data.updatedAt).getTime() : null;

  // The sky follows the weather and the hour, with a warm glow near sunset and sunrise.
  const today = data.days?.[0];
  const nearSun =
    now !== null && today && [today.sunrise, today.sunset].some((moment) => moment && Math.abs(wallClock(moment).getTime() - now) < 50 * 60_000);
  const kind = kindOf(data.code);
  const sky = !data.isDay
    ? kind === "clear" || kind === "mostly"
      ? "night"
      : "night-cloud"
    : nearSun && (kind === "clear" || kind === "mostly" || kind === "partly")
      ? "golden"
      : kind === "clear" || kind === "mostly"
        ? "clear"
        : kind === "partly"
          ? "partly"
          : kind === "fog"
            ? "fog"
            : kind === "snow"
              ? "snow"
              : kind === "storm"
                ? "storm"
                : kind === "cloud"
                  ? "cloud"
                  : "rain";

  // The next hours, with sunrise and sunset slotted in where they happen.
  type Slot = { key: string; label: string; temperature?: number; code?: number; day?: boolean; rain?: number; sun?: "rise" | "set"; title: string };
  const slots: Slot[] = [];
  const hours = data.hours.slice(0, data.days ? 24 : 12);
  const events = (data.days || [])
    .flatMap((day) => [
      { at: day.sunrise, sun: "rise" as const },
      { at: day.sunset, sun: "set" as const },
    ])
    .filter((event) => event.at && event.at.includes("T"));
  hours.forEach((hour, index) => {
    const label = index === 0 ? t("weather.now", "Now") : hour.at ? format.hour.format(wallClock(hour.at)) : hour.time;
    const day = index === 0 ? data.isDay : (hour.isDay ?? (hour.time >= data.sunrise && hour.time < data.sunset));
    // "Now" shows the conditions measured now, not the forecast for the hour it falls in.
    const temperature = index === 0 ? data.temperature : hour.temperature;
    const code = index === 0 ? data.code : hour.code;
    slots.push({ key: hour.time + index, label, temperature, code, day, rain: hour.rainChance, title: `${label}: ${temperature}°` });
    const next = hours[index + 1];
    if (!hour.at || !next?.at) return;
    for (const event of events)
      if (event.at > hour.at && event.at <= next.at) {
        const time = format.time.format(wallClock(event.at));
        const name = event.sun === "rise" ? t("weather.sunrise", "Sunrise") : t("weather.sunset", "Sunset");
        slots.push({ key: event.at, label: time, sun: event.sun, title: `${name} ${time}` });
      }
  });

  // Seven days share one scale, so the bars compare across the week.
  const days = data.days || [];
  const weekLow = Math.min(...days.map((day) => day.low));
  const weekHigh = Math.max(...days.map((day) => day.high));
  const span = Math.max(1, weekHigh - weekLow);

  const uv = data.uvIndex ?? null;
  const windUnit = metric ? t("weather.kmh", "km/h") : t("weather.mph", "mph");
  const place = data.place || t("weather.your_location", "Your location");
  return (
    <section className={styles.card} data-sky={sky} aria-label={`${t("weather.title", "Weather")}: ${place}, ${data.temperature}°, ${condition}`}>
      <header className={styles.now}>
        <div>
          <p className={styles.place}>{place}</p>
          <p className={styles.temperature}>{data.temperature}°</p>
        </div>
        <div className={styles.summary}>
          <Icon code={data.code} day={data.isDay} size={30} />
          <p className={styles.condition}>{condition}</p>
          <p className={styles.range}>
            {t("weather.high_short", "H")}:{data.high}° {t("weather.low_short", "L")}:{data.low}°
          </p>
        </div>
      </header>

      <section className={styles.hours} aria-label={t("weather.hourly", "Hourly forecast")}>
        <ol>
          {slots.map((slot) => (
            <li key={slot.key} title={slot.title}>
              <span className={styles.hourLabel}>{slot.label}</span>
              <span className={styles.hourIcon}>
                <Icon code={slot.code} day={slot.day} sun={slot.sun} size={26} />
                {!slot.sun && (slot.rain ?? 0) >= 20 && <small className={styles.chance}>{slot.rain}%</small>}
              </span>
              <strong className={slot.sun ? styles.sunLabel : undefined}>
                {slot.sun ? (slot.sun === "rise" ? t("weather.sunrise", "Sunrise") : t("weather.sunset", "Sunset")) : `${slot.temperature}°`}
              </strong>
            </li>
          ))}
        </ol>
      </section>

      {days.length > 1 && (
        <section className={styles.days} aria-label={t("weather.daily", "7-day forecast")}>
          <ol>
            {days.map((day, index) => {
              const left = ((day.low - weekLow) / span) * 100;
              const width = Math.max(4, ((day.high - day.low) / span) * 100);
              const bar = { left: `${left}%`, width: `${width}%`, background: `linear-gradient(90deg, ${warmth(toCelsius(day.low))}, ${warmth(toCelsius(day.high))})` } as CSSProperties;
              const current = index === 0 && Number.isFinite(data.temperature) ? Math.min(100, Math.max(0, ((data.temperature - weekLow) / span) * 100)) : null;
              const name = index === 0 ? t("weather.today", "Today") : format.weekday.format(wallClock(day.date));
              return (
                <li key={day.date} aria-label={`${name}: ${t(...CONDITION[kindOf(day.code)])}, ${day.low}° – ${day.high}°${day.rainChance >= 20 ? `, ${day.rainChance}%` : ""}`}>
                  <span className={styles.dayName}>{name}</span>
                  <span className={styles.dayIcon}>
                    <Icon code={day.code} size={22} />
                    {day.rainChance >= 20 && <small className={styles.chance}>{day.rainChance}%</small>}
                  </span>
                  <span className={styles.low}>{day.low}°</span>
                  <span className={styles.track}>
                    <span className={styles.bar} style={bar} />
                    {current !== null && <span className={styles.nowDot} style={{ left: `${current}%` }} />}
                  </span>
                  <span className={styles.high}>{day.high}°</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <dl className={styles.facts}>
        <div>
          <dt>{t("weather.feels_like", "Feels like")}</dt>
          <dd>{data.feelsLike}°</dd>
        </div>
        <div>
          <dt>{t("weather.wind", "Wind")}</dt>
          <dd>
            {Number.isFinite(data.windDirection) && (
              <svg className={styles.arrow} viewBox="0 0 12 12" aria-hidden="true" style={{ transform: `rotate(${(data.windDirection || 0) + 180}deg)` }}>
                <path d="M6 1.5 9.5 10 6 8.2 2.5 10Z" fill="currentColor" />
              </svg>
            )}
            <span className={styles.value}>
              {data.wind} {windUnit}
            </span>
            {data.windGusts && data.windGusts > data.wind + 5 ? (
              <small className={styles.gusts}>
                {t("weather.gusts", "gusts")} {data.windGusts} {windUnit}
              </small>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>{t("weather.humidity", "Humidity")}</dt>
          <dd>{data.humidity}%</dd>
        </div>
        {uv !== null && (
          <div>
            <dt>{t("weather.uv", "UV index")}</dt>
            <dd>
              {Math.round(uv)} <small>{t(...uvLevel(uv))}</small>
            </dd>
          </div>
        )}
      </dl>

      <footer className={styles.source}>
        Open-Meteo
        {data.updatedAt ? ` · ${t("weather.updated", "Updated")} ${format.time.format(wallClock(data.updatedAt))}` : ""}
      </footer>
    </section>
  );
}
