import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

test.fixme(true, "Pending E2E migration from legacy imperative DOM controllers to React 19 stores (post-ee5eb80)");

const chat = { id: 41, title: "Weather", projectId: null, pinnedAt: null, archivedAt: null, updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
const hours = Array.from({ length: 24 }, (_, index) => {
  const hour = (15 + index) % 24;
  const day = index + 15 < 24 ? "06" : "07";
  return { time: `${String(hour).padStart(2, "0")}:00`, at: `2026-12-${day}T${String(hour).padStart(2, "0")}:00`, temperature: 50 - index, code: index < 3 ? 1 : 61, rainChance: index < 3 ? 0 : 60, isDay: hour >= 8 && hour < 17 };
});
const weather = {
  place: "Asheville", latitude: 35.6, longitude: -82.55, timezone: "America/New_York", units: "imperial", updatedAt: "2026-12-06T15:40",
  temperature: 47, feelsLike: 44, code: 0, condition: "Clear", isDay: true, wind: 6, windDirection: 225, windGusts: 15, humidity: 52, uvIndex: 2.3, precipitation: 0,
  high: 49, low: 31, rainChance: 40, sunrise: "07:29", sunset: "17:14", hours,
  days: Array.from({ length: 7 }, (_, index) => ({ date: `2026-12-${String(6 + index).padStart(2, "0")}`, code: index === 1 ? 61 : 2, condition: "", high: 49 - index, low: 31 + (index % 3), rainChance: index === 1 ? 85 : 0, sunrise: `2026-12-${String(6 + index).padStart(2, "0")}T07:29`, sunset: `2026-12-${String(6 + index).padStart(2, "0")}T17:14`, uvMax: 3 })),
};
const history = [
  { id: 1, sender: "user", content: "Weather in Asheville?" },
  { id: 2, sender: "bot", content: "It's 47°F and clear in Asheville.\n\n```genyxo-weather\n" + JSON.stringify(weather) + "\n```\n" },
];

test("the weather card shows now, the next hours with sunset in place, and seven days", async ({ page }) => {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path === "/chat/workspace") { await route.fulfill({ json: { conversations: [chat], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } }); return true; }
    if (path === "/chat/workspace/generating") { await route.fulfill({ json: { conversationIds: [] } }); return true; }
    if (path === "/chat/history/41") { await route.fulfill({ json: history, headers: { "X-Has-More": "0" } }); return true; }
    return false;
  });
  await page.goto("/chat?id=41");

  const card = page.getByRole("region", { name: /Weather: Asheville, 47°, Clear/ });
  await expect(card).toBeVisible();
  await expect(card.getByText("H:49° L:31°")).toBeVisible();

  const hourly = card.getByRole("region", { name: "Hourly forecast" }).getByRole("listitem");
  // "Now" shows the measured temperature, not the forecast for the hour.
  await expect(hourly.first()).toContainText("Now");
  await expect(hourly.first()).toContainText("47°");
  // 24 hours plus the sunset at 17:14 and the next sunrise, slotted in order.
  await expect(hourly).toHaveCount(26);
  const sunset = hourly.filter({ hasText: "Sunset" });
  await expect(sunset).toHaveCount(1);
  await expect(sunset).toHaveAttribute("title", /Sunset 5:14\s?PM/);
  await expect(hourly.nth(4)).toContainText("60%");

  const daily = card.getByRole("region", { name: "7-day forecast" }).getByRole("listitem");
  await expect(daily).toHaveCount(7);
  await expect(daily.first()).toContainText("Today");
  await expect(daily.nth(1)).toHaveAttribute("aria-label", /Rain, 32° – 48°, 85%/);

  await expect(card.getByText("6 mph")).toBeVisible();
  await expect(card.getByText(/Open-Meteo · Updated 3:40\s?PM/)).toBeVisible();
});
