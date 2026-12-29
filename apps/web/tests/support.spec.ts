import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";

const at = "2026-12-28T09:30:00.000Z";
const summary = {
  id: 5,
  subject: "Wrong invoice",
  status: "IN_PROGRESS",
  priority: "LOW",
  createdAt: at,
  updatedAt: at,
};
const conversation = {
  ...summary,
  messages: [
    { id: 1, author: "user", body: "Please check it.", createdAt: at, files: [] },
    {
      id: 2,
      author: "staff",
      body: "We are looking.",
      createdAt: at,
      files: [{ id: "f", name: "answer.pdf" }],
    },
  ],
};

test("a guest is offered to sign in and to come back", async ({ page }) => {
  await mockApi(page);
  await page.goto("/support?ticket=5");
  await expect(page).toHaveURL(/\/support\?ticket=5$/);
  await expect(
    page.locator("main").getByRole("link", { name: "Sign in" }),
  ).toHaveAttribute("href", "/sign-in?next=%2Fsupport%3Fticket%3D5");
  await expect(page.locator("#createTicketForm")).toHaveCount(0);
});

test("a conversation continues after an answer and can be closed", async ({
  page,
}) => {
  const sent: { path: string; body: unknown }[] = [];
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (route.request().method() === "POST" && path.startsWith("/support/")) {
      sent.push({ path, body: route.request().postDataJSON() });
      await route.fulfill({
        json: path.endsWith("/close")
          ? { ...conversation, status: "CLOSED" }
          : {
              ...conversation,
              status: "OPEN",
              messages: [
                ...conversation.messages,
                { id: 3, author: "user", body: "Thanks!", createdAt: at, files: [] },
              ],
            },
      });
      return true;
    }
    if (path === "/support/tickets") {
      await route.fulfill({ json: { items: [summary], next: null } });
      return true;
    }
    if (path === "/support/tickets/5") {
      await route.fulfill({ json: conversation });
      return true;
    }
    return false;
  });
  await page.goto("/support");
  const list = page.locator("#ticketList");
  await expect(list).toContainText("Answered");
  await expect(list).toContainText("Low");
  await expect(list).not.toContainText("IN PROGRESS");
  await page.getByRole("button", { name: /Wrong invoice/ }).click();
  await expect(page).toHaveURL(/ticket=5$/);
  await expect(page.getByRole("button", { name: "answer.pdf" })).toBeVisible();
  await page.locator("#ticketReply").fill("Thanks!");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Thanks!", { exact: true })).toBeVisible();
  await expect(page.locator("#ticketReply")).toHaveValue("");
  await page.getByRole("button", { name: "Close request" }).click();
  await expect(page.getByRole("button", { name: "Open again" })).toBeVisible();
  expect(sent).toEqual([
    { path: "/support/tickets/5/messages", body: { message: "Thanks!", files: [] } },
    { path: "/support/tickets/5/close", body: {} },
  ]);
});

test("a list that did not load can be tried again", async ({ page }) => {
  let fail = true;
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path !== "/support/tickets" || !fail) return false;
    await route.fulfill({ status: 500, json: {} });
    return true;
  });
  await page.goto("/support");
  await expect(page.locator("#ticketList")).toContainText("did not load");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#ticketList")).toContainText("no requests yet");
});
