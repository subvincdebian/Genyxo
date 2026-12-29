import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { adminSession, authenticate, chatKey, mockApi, user, token } from "./fixtures";

test.fixme("admin preserves populated table cells, pagination and sanitized user content", async ({
  page,
  baseURL,
}) => {
  const ticketSubject = "Customer's \\ folder & request";
  await adminSession(page, baseURL);
  await authenticate(page, "admin");
  await mockApi(page, async (route, path) => {
    if (path === "/profile") {
      await route.fulfill({ json: { ...user, role: "admin" } });
      return true;
    }
    if (path.endsWith("/users")) {
      const currentPage = Number(
        new URL(route.request().url()).searchParams.get("page"),
      );
      await route.fulfill({
        json: {
          data: [
            {
              ...user,
              id: currentPage,
              name: 'Table user <img src=x onerror="window.__unsafe=true">',
            },
          ],
          meta: { page: currentPage, lastPage: 2, total: 2 },
        },
      });
      return true;
    }
    if (path.endsWith("/tickets")) {
      await route.fulfill({
        json: {
          data: [
            {
              id: 31,
              subject: ticketSubject,
              status: "OPEN",
              createdAt: "2026-10-09T09:00:00Z",
            },
          ],
        },
      });
      return true;
    }
    if (path.endsWith("/transactions")) {
      await route.fulfill({
        json: {
          data: [
            {
              id: 21,
              user,
              amount: 9.99,
              creditsAmount: 2000,
              status: "APPROVED",
              provider: "NOWPAYMENTS",
              type: "PURCHASE",
              createdAt: "2026-10-09T09:00:00Z",
            },
          ],
          meta: { page: 1, lastPage: 1, total: 1 },
        },
      });
      return true;
    }
    return false;
  });
  await page.goto("/admin");
  await expect(page.locator("#usersTable tr")).toHaveCount(1);
  await expect(page.locator("#usersTable td")).toHaveCount(6);
  await expect(page.locator("#usersTable")).toContainText("Table user");
  await expect(page.locator("#transactionsTable td")).toHaveCount(7);
  await expect(page.locator("#usersTable [onerror]")).toHaveCount(0);
  expect(
    await page.evaluate(() => Reflect.get(window, "__unsafe")),
  ).toBeUndefined();
  await page.locator("#nextUserBtn").click();
  await expect(page.locator("#usersTable td").first()).toHaveText("#2");
  await expect(page.locator("#nextUserBtn")).toBeDisabled();
  await page.getByRole("button", { name: "Reply On Ticket" }).click();
  await expect(page.locator("#modalUserMessage")).toHaveText(ticketSubject);
});

test.fixme("catalogue, checkout, guest authentication forms and pack disclosure", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator(".product-card")).toHaveCount(6);
  await expect(page.locator(".product-card:visible")).toHaveCount(3);
  await page.locator(".buy-btn").first().click();
  await expect(page).toHaveURL(/\/checkout\?pack=1$/);
  await expect(page.locator('[role="radio"][aria-checked="true"]').first()).toContainText("Start AI");
  await expect(page.locator('[role="radio"][aria-checked="true"]').first()).toContainText("750");
  await page.getByRole("button", { name: "Close checkout" }).click();
  await expect(page).toHaveURL(/\/#products$/);
  await page.locator("#loginBtn").click();
  // The submit button is enabled once the page has hydrated; typing earlier is lost.
  await expect(page.locator(".gx-auth-submit")).toBeEnabled();
  await expect(page).toHaveURL(/\/sign-in\?/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByRole("button", { name: /Back to sign in/ }).click();
  await page.goto("/");
  await page.locator(".gx-view-packs").click();
  await expect(page.locator(".product-card:visible")).toHaveCount(6);
  await expect(page.locator(".gx-view-packs")).toHaveAttribute("aria-expanded", "true");
  await page.locator(".gx-view-packs").click();
  await expect(page.locator(".product-card:visible")).toHaveCount(3);
});

test.fixme("checkout uses the language dictionary and supports older translated credit labels", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("appLang", "uk"));
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator(".product-card")).toHaveCount(6);
  await expect(page.locator("#productsGrid")).not.toContainText("undefined");
  await page.locator(".gx-view-packs").click();
  await page.locator('.buy-btn[data-id="6"]').click();
  await expect(page).toHaveURL(/\/checkout\?pack=6$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Оберіть кредити");
  await expect(page.locator('[role="radio"][aria-checked="true"]').first()).toContainText("45");
});

test.fixme("chat preserves SSE contract, Markdown sanitization, history and balance", async ({
  page,
}) => {
  await authenticate(page);
  await page.addInitScript(() => localStorage.setItem("genyxo.appearance", JSON.stringify({ uiSize: 17, codeSize: 15 })));
  let payload: unknown;
  await mockApi(page, async (route, path) => {
    // The workspace sidebar lists chats from /chat/workspace; the new chat appears after the stream.
    if (path === "/chat/workspace") {
      await route.fulfill({ json: { conversations: payload ? [{ id: 42, title: "Test conversation", lastActivityAt: new Date().toISOString() }] : [], projects: [], preferences: { timezone: "UTC", timezoneInitialized: true }, capabilities: {} } });
      return true;
    }
    if (path !== "/chat/stream") return false;
    payload = route.request().postDataJSON();
    const events = [
      {
        status: "conversation",
        conversationId: 42,
        conversationTitle: "Test conversation",
      },
      {
        token: 'Hello **React** <img src=x onerror="window.__unsafe=true">\n\n```diff\n+Added <script>alert(1)</script>\n-Removed\n```',
        conversationId: 42,
      },
      { status: "done", messageId: 11, creditBalance: 149 },
    ];
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: events
        .map((event) => "data: " + JSON.stringify(event) + "\n\n")
        .join(""),
    });
    return true;
  });
  await page.goto("/chat.html");
  await expect(page.locator("#userInput")).toBeEnabled();
  const docx = readFileSync(join(__dirname, "fixtures/attachment.docx"));
  await page.locator("#fileInput").setInputFiles([
    {
      name: "example.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Attachment content"),
    },
    {
      name: "attachment.docx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: docx,
    },
  ]);
  await page.locator("#userInput").fill("Test message");
  await page.locator("#sendBtn").click();
  await expect(page.locator("#chatBox")).toContainText("Hello React");
  await expect(page.locator("#sidebar")).toContainText("Test conversation");
  // Answers read two points larger than the chosen interface size (17px).
  await expect(page.locator("#chatBox .message-text").last()).toHaveCSS("font-size", "19px");
  // The finished answer numbers the diff's lines and tints the added ones.
  const added = page.locator("#chatBox .ai-code-line.is-added").first();
  await expect(added).toHaveCSS("font-size", "15px");
  await expect(added).toContainText("Added <script>alert(1)</script>");
  await page.evaluate(() => {
    localStorage.setItem("genyxo.appearance", JSON.stringify({ uiSize: 17, codeSize: 15, diff: "markers" }));
    document.dispatchEvent(new Event("genyxo:appearance"));
  });
  await expect(added).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page).toHaveURL(new RegExp(`/c/${chatKey(42)}$`));
  expect(payload).toMatchObject({
    message: "Test message",
    files: [
      {
        name: "example.txt",
        mime_type: "text/plain",
        size: 18,
        data: Buffer.from("Attachment content").toString("base64"),
      },
      {
        name: "attachment.docx",
        mime_type: "text/plain",
        size: docx.length,
        data: Buffer.from(
          "Note &lt; &quot;\tA\nnext\nsecond paragraph",
        ).toString("base64"),
      },
    ],
  });
  expect(
    await page.evaluate(() => Reflect.get(window, "__unsafe")),
  ).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem("userCredits"))).toBe(
    "149",
  );
});

test.fixme("login establishes one session and checkout uses its current Bearer token", async ({
  page,
}) => {
  let loginRequests = 0;
  let paymentHeader: string | undefined;
  let paymentBody: unknown;
  await mockApi(page, async (route, path) => {
    if (path === "/auth/login") {
      loginRequests++;
      expect(route.request().postDataJSON()).toEqual({
        email: user.email,
        password: "FixturePassword1!",
      });
      await route.fulfill({ json: { access_token: token, user } });
      return true;
    }
    if (path === "/payment/buy") {
      paymentHeader = route.request().headers().authorization;
      paymentBody = route.request().postDataJSON();
      await route.fulfill({
        status: 500,
        json: { message: "Fixture failure" },
      });
      return true;
    }
    return false;
  });
  await page.goto("/");
  await page.locator("#loginBtn").click();
  // The submit button is enabled once the page has hydrated; typing earlier is lost.
  await expect(page.locator(".gx-auth-submit")).toBeEnabled();
  await page.locator("#gx-auth-email").fill(user.email);
  await page.locator("#gx-auth-password").fill("FixturePassword1!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(?:#home)?$/);
  await expect(page.locator("#navUsername")).toHaveText(user.name);
  expect(loginRequests).toBe(1);
  await page.evaluate(() => window.AppI18n?.changeLanguage("uk"));
  await expect(page.locator("#navUsername")).toHaveText(user.name);
  await page.locator(".buy-btn").first().click();
  await expect(page).toHaveURL(/\/checkout\?pack=1$/);
  const pay = page.getByRole("button", { name: "Перейти до оплати" });
  await pay.click();
  await expect(page.getByRole("alert").filter({ hasText: "Не вдалося відкрити сторінку оплати" })).toBeVisible();
  await expect(pay).toBeEnabled();
  expect(paymentHeader).toBe("Bearer " + token);
  // Crypto is the default checkout method; card is chosen on the checkout page.
  expect(paymentBody).toEqual({ packId: 1, method: "crypto" });
});

test.fixme("registration opens verification only on success and includes the referral DTO", async ({
  page,
}) => {
  let status = 409;
  let registrationBody: unknown;
  await page.addInitScript(() =>
    localStorage.setItem("pending_referral_code", "REFERRAL"),
  );
  await mockApi(page, async (route, path) => {
    if (path !== "/auth/register") return false;
    registrationBody = route.request().postDataJSON();
    await route.fulfill({
      status,
      json: {
        message:
          status === 201
            ? "Registration successful. Please check your email to verify."
            : "User with this email already exists.",
      },
    });
    return true;
  });
  await page.goto("/");
  await page.locator("#loginBtn").click();
  // The submit button is enabled once the page has hydrated; typing earlier is lost.
  await expect(page.locator(".gx-auth-submit")).toBeEnabled();
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.locator("#gx-auth-name").fill("Test User");
  await page.locator("#gx-auth-email").fill(user.email);
  await page.locator("#gx-auth-password").fill("FixturePassword1!");
  await page.locator("#gx-auth-confirm").fill("FixturePassword1!");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.locator("#gx-auth-email-error")).toContainText("already exists");
  status = 201;
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  expect(registrationBody).toEqual({
    name: "Test User",
    email: user.email,
    password: "FixturePassword1!",
    referralCode: "REFERRAL",
  });
});

test.fixme("registration never signs in with an unverified password", async ({
  page,
}) => {
  let loginRequests = 0;
  await mockApi(page, async (route, path) => {
    if (path === "/auth/register") {
      await route.fulfill({
        status: 201,
        json: { message: "Check your email" },
      });
      return true;
    }
    if (path === "/auth/login") {
      loginRequests++;
      await route.fulfill({ json: { access_token: token, user } });
      return true;
    }
    return false;
  });
  await page.goto("/");
  await page.locator("#loginBtn").click();
  // The submit button is enabled once the page has hydrated; typing earlier is lost.
  await expect(page.locator(".gx-auth-submit")).toBeEnabled();
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.locator("#gx-auth-name").fill("Test User");
  await page.locator("#gx-auth-email").fill(user.email);
  await page.locator("#gx-auth-password").fill("FixturePassword1!");
  await page.locator("#gx-auth-confirm").fill("FixturePassword1!");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  expect(loginRequests).toBe(0);
  expect(
    await page.evaluate(() => localStorage.getItem("authToken")),
  ).toBeNull();
});

test("notifications stay unread on failed mutation and accept safe realtime text", async ({
  page,
}) => {
  await authenticate(page);
  const item = {
    id: 1,
    title: "Welcome",
    message: "Message",
    type: "INFO",
    isRead: false,
    createdAt: "2026-10-09T08:00:00Z",
  };
  await mockApi(page, async (route, path) => {
    if (path === "/notifications") {
      await route.fulfill({ json: [item] });
      return true;
    }
    if (path === "/notifications/1/read") {
      await route.fulfill({ status: 500, json: { message: "Failure" } });
      return true;
    }
    return false;
  });
  await page.goto("/notifications.html");
  await page.locator(".notif-card", { hasText: "Welcome" }).click();
  await expect(page.locator(".notif-card")).toHaveClass(/unread/);
  await expect(page.locator("#notifList").getByRole("alert")).toContainText(
    "Failed",
  );
  await page.evaluate(() =>
    document.dispatchEvent(
      new CustomEvent("genyxo:notification", {
        detail: {
          id: 2,
          title: "<img src=x onerror=alert(1)>",
          message: "Safe text",
          type: "SUPPORT",
          createdAt: "2026-10-09T09:00:00Z",
        },
      }),
    ),
  );
  await expect(page.locator(".notif-card")).toHaveCount(2);
  await expect(page.locator(".notif-card img")).toHaveCount(0);
});

test("notifications reload messages missed while the socket was disconnected", async ({
  page,
}) => {
  await authenticate(page);
  let reconnected = false;
  await mockApi(page, async (route, path) => {
    if (path !== "/notifications") return false;
    await route.fulfill({
      json: reconnected
        ? [
            {
              id: 9,
              title: "Missed notification",
              message: "Persisted during disconnect",
              type: "INFO",
              isRead: false,
              createdAt: "2026-10-12T08:00:00Z",
            },
          ]
        : [],
    });
    return true;
  });
  await page.goto("/notifications.html");
  await expect(page.locator("#notifList")).toContainText("No notifications");
  reconnected = true;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("genyxo:notifications-resync")),
  );
  await expect(page.locator(".notif-card")).toContainText(
    "Missed notification",
  );
});

test("support sends the current DTO and preserves a draft on server failure", async ({
  page,
}) => {
  await authenticate(page);
  let fail = true;
  let payload: unknown;
  await mockApi(page, async (route, path) => {
    if (path !== "/support/create") return false;
    payload = route.request().postDataJSON();
    await route.fulfill({ status: fail ? 500 : 201, json: { id: 3 } });
    return true;
  });
  await page.goto("/support.html");
  await page.locator("#ticketSubject").fill("Payment issue");
  await page.locator("#ticketMessage").fill("Please check my payment.");
  await page.getByRole("radio", { name: "High" }).check();
  await page.getByRole("button", { name: "Submit Ticket" }).click();
  await expect(
    page.locator("#createTicketForm").getByRole("alert"),
  ).toContainText("Error");
  await expect(page.locator("#ticketSubject")).toHaveValue("Payment issue");
  fail = false;
  await page.getByRole("button", { name: "Submit Ticket" }).click();
  await expect(page.locator("#ticketSubject")).toHaveValue("");
  expect(payload).toEqual({
    subject: "Payment issue",
    message: "Please check my payment.",
    priority: "HIGH",
  });
});

test("React language switch preserves form drafts and handles failed dictionaries", async ({
  page,
}) => {
  await authenticate(page);
  await mockApi(page);
  await page.goto("/support.html");
  await page.locator("#ticketSubject").fill("Saved draft");
  await page.evaluate(() => window.AppI18n?.changeLanguage("uk"));
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await expect(page.locator("#ticketSubject")).toHaveValue("Saved draft");
  await page.route("**/locales/de.json", (route) =>
    route.fulfill({ status: 500, body: "Unavailable" }),
  );
  await page.evaluate(() => window.AppI18n?.changeLanguage("de"));
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("#ticketSubject")).toHaveValue("Saved draft");
});

test("policy mobile menu leaves room for the brand and restores focus", async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/policies/privacy-policy");
  const toggle = page.locator("#toggleMobileMenu");
  await expect(toggle).toBeEnabled();
  const box = await toggle.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.x + box!.width).toBeLessThanOrEqual((await page.locator(".navbar .nav-logo").boundingBox())!.x);
  await toggle.click();
  await expect(page.locator("#mobileSidebar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(page.locator('footer a[href="#"],footer a[href*="/username"],footer a[href*="/phonenumber"]')).toHaveCount(0);
});

test("checkout lets guests compare packs before signing in", async ({ page }) => {
  await mockApi(page);
  const ready = page.waitForResponse("**/api/payment/methods");
  await page.goto("/checkout?pack=2");
  await ready;
  await expect(page.getByRole("radio")).toHaveCount(6);
  await page.getByRole("radio", { name: /AI Explorer/ }).press("ArrowRight");
  await expect(page).toHaveURL(/pack=3$/);
  await page.getByText("How credits work").click();
  await expect(page.getByText("≈ 125")).toBeVisible();
  const signIn = page.getByRole("button", { name: "Sign in to continue" });
  await signIn.hover();
  await expect(signIn).toHaveCSS("box-shadow", "none");
  await signIn.click();
  await expect(page).toHaveURL(/sign-in.*pack%3D3/);
});

test("mobile checkout reviews the account and selected pack before payment", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await authenticate(page);
  let purchases = 0;
  await mockApi(page, async (route, path) => {
    if (path === "/payment/buy") purchases++;
    return false;
  });
  await page.goto("/checkout?pack=2");
  const review = page.getByRole("button", { name: "Review order" });
  await expect(review).toBeVisible();
  await page.getByRole("radio", { name: /Titan Credits/ }).click();
  await review.click();
  await expect(page.getByText(user.email)).toBeInViewport();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Balance 150 → 45,150");
  await expect(page.getByRole("button", { name: "Continue to payment" })).toBeInViewport();
  await expect(sheet.getByRole("link", {name:"Terms of Service"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();
  await review.click();
  await page.goBack();
  await expect(sheet).not.toBeVisible();
  await expect(page.getByRole("radio",{name:/Titan Credits/})).toBeChecked();
  await review.click();
  await sheet.getByRole("button", {name:"Close order summary"}).click();
  await expect(review).toBeFocused();
  expect(purchases).toBe(0);
});

test("mobile checkout sheet follows a drag, snaps back and dismisses without losing scroll", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await authenticate(page);
  await mockApi(page);
  await page.goto("/checkout?pack=2");
  const review = page.getByRole("button", { name: "Review order" });
  await expect(review).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 80));
  const before = await page.evaluate(() => window.scrollY);
  await review.click();
  const dialog = page.locator("dialog");
  await expect(dialog).toHaveAttribute("open", "");
  await dialog.evaluate(async (element) => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(element.getAnimations().map((animation) => animation.finished));
  });
  const start = (await dialog.boundingBox())!.y;
  const pull = async (distance: number, offset = 20) => {
    await page.mouse.move(160, start + offset);
    await page.mouse.down();
    await page.mouse.move(160, start + offset + distance, { steps: 5 });
    expect((await dialog.boundingBox())!.y).toBeCloseTo(start + distance, 0);
    await page.mouse.up();
  };
  await pull(25);
  await expect.poll(async () => (await dialog.boundingBox())!.y).toBeCloseTo(start, 0);
  await pull(190, 92);
  await expect(dialog).toBeHidden();
  await expect(review).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test("mobile checkout lets a second swipe reverse the closing sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/checkout?pack=2");
  await page.getByRole("button", { name: "Review order" }).click();
  const dialog = page.locator("dialog");
  await expect(dialog).toHaveAttribute("open", "");
  const start = await dialog.evaluate(async (sheet) => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(sheet.getAnimations().map(a => a.finished));
    const top = sheet.getBoundingClientRect().top;
    const header = sheet.querySelector("h2")!;
    function touch(type: string, y: number) {
      const point = new Touch({identifier: 1, target: header, clientX: 100, clientY: y});
      header.dispatchEvent(new TouchEvent(type, {
        bubbles: true, cancelable: true, changedTouches: [point],
        touches: type === "touchend" ? [] : [point],
      }));
    }
    touch("touchstart", top + 40);
    touch("touchmove", top + 200);
    touch("touchend", top + 200);
    await new Promise(requestAnimationFrame);
    const moving = sheet.getBoundingClientRect().top;
    touch("touchstart", moving + 40);
    touch("touchmove", moving - 30);
    const caught = sheet.getBoundingClientRect().top;
    touch("touchend", moving - 30);
    return {top, moving, caught};
  });
  expect(start.moving).toBeGreaterThanOrEqual(start.top + 159);
  expect(start.caught).toBeCloseTo(start.moving - 70, 0);
  await expect.poll(async () => (await dialog.boundingBox())?.y).toBeCloseTo(start.top, 0);
  await expect(dialog).toHaveAttribute("open", "");
});

test("checkout distinguishes unpaid invoices from request throttling", async ({page}) => {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path !== "/payment/buy") return false;
    await route.fulfill({status:429,json:{message:"Too many unpaid invoices. Finish or wait for one of them first."}});
    return true;
  });
  await page.goto("/checkout?pack=2");
  await page.getByRole("button", {name:"Continue to payment"}).click();
  await expect(page.locator("aside [role=alert]")).toContainText("Finish an open invoice");
  await expect(page.getByRole("button", {name:"Try again"})).toBeEnabled();
});

test("checkout sheet scrolls on short screens and closes from the backdrop", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await mockApi(page);
  await page.goto("/checkout?pack=2");
  const review = page.getByRole("button", { name: "Review order" });
  await review.click();
  const dialog = page.locator("dialog");
  const signIn = dialog.getByRole("button", { name: "Sign in to continue" });
  await signIn.scrollIntoViewIfNeeded();
  await expect(signIn).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "Close order summary" })).toBeInViewport();
  const details = dialog.locator("section");
  await details.evaluate((el) => {el.scrollTop = el.scrollHeight;});
  expect(await details.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(signIn).toBeInViewport();
  await page.mouse.click(10, 10);
  await expect(dialog).toBeHidden();
  await expect(review).toBeFocused();
});

test("checkout preserves the selected payment method and recovers from a failed invoice", async ({ page }) => {
  await authenticate(page);
  let purchase;
  await mockApi(page, async (route, path) => {
    if (path === "/payment/methods") {
      await route.fulfill({ json: { card: true } });
      return true;
    }
    if (path === "/payment/buy") {
      purchase = route.request().postDataJSON();
      await route.fulfill({ status: 429, json: {} });
      return true;
    }
    return false;
  });
  await page.goto("/checkout?pack=2");
  await page.getByRole("radio", { name: /^Card/ }).click();
  const pay = page.getByRole("button", { name: "Continue to payment" });
  await pay.click();
  await expect(page.locator("aside [role=alert]")).toContainText("Too many attempts");
  await expect(page.getByRole("button", {name:/Try again in/})).toBeDisabled();
  await page.getByRole("radio",{name:/5,000 credits/}).first().click();
  await expect(page.getByRole("button", {name:/Try again in/})).toBeDisabled();
  expect(purchase).toEqual({ method: "card", packId: 2 });
});

test("mobile checkout keeps the payment button still through loading, errors and retry", async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await authenticate(page);
  let calls = 0;
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {finish = resolve;});
  await mockApi(page, async (route,path) => {
    if (path !== "/payment/buy") return false;
    calls++;
    await pending;
    await route.fulfill({status:calls === 1 ? 429 : 409, headers:{"Retry-After":"2"}, json:{}});
    return true;
  });
  await page.goto("/checkout?pack=2");
  await page.getByRole("button",{name:"Review order"}).click();
  const dialog = page.locator("dialog");
  await expect(dialog.getByText(user.email)).toBeVisible();
  await dialog.evaluate(async el => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished));
  });
  const pay = dialog.locator("button[aria-busy]");
  const before = await pay.boundingBox();
  await pay.click();
  await expect(pay).toBeDisabled();
  await expect(pay).toHaveText("Preparing checkout…");
  expect(await pay.boundingBox()).toEqual(before);
  finish();
  await expect(pay).toHaveText("Try again in 0:02");
  await expect(pay).toBeDisabled();
  expect(await pay.boundingBox()).toEqual(before);
  await expect(pay).toHaveText("Try again");
  await expect(dialog.getByRole("alert")).toContainText("Too many attempts");
  expect(await pay.boundingBox()).toEqual(before);
  await pay.click();
  await expect(dialog.getByRole("alert")).toContainText("being prepared");
  expect(await pay.boundingBox()).toEqual(before);
  expect(calls).toBe(2);
});

test("checkout disclosures keep the desktop order fixed and clear the mobile bar", async ({ page }) => {
  await authenticate(page);
  await mockApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/checkout?pack=2");
  await expect(page.getByText(user.email)).toBeVisible();
  const layout = () => page.locator("h1, aside button").evaluateAll((nodes) =>
    nodes.map((node) => [node.getBoundingClientRect().x, node.getBoundingClientRect().y]),
  );
  const questions = page.locator("summary");
  const settle = () => page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(document.querySelector("main")!.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
  await settle();
  const initial = await layout();
  await expect(page.locator("header")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  for (const question of await questions.all()) {
    await question.click();
    await settle();
    expect(await layout()).toEqual(initial);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const review = page.getByRole("button", { name: "Review order" });
  await expect(review).toBeInViewport();
  await settle();
  for (const question of await questions.all()) {
    await question.click();
    await settle();
    await expect.poll(() => page.evaluate(() => {
      const answer = [...document.querySelectorAll("details[open]")].at(-1)!;
      const bar = document.querySelector('[aria-haspopup="dialog"]')!.parentElement!;
      return bar.getBoundingClientRect().top - answer.getBoundingClientRect().bottom;
    })).toBeGreaterThan(10);
  }
});

test("checkout respects reduced motion when switching packs and opening answers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await authenticate(page);
  await mockApi(page);
  await page.goto("/checkout?pack=2");
  await expect(page.getByText(user.email)).toBeVisible();
  await page.getByRole("radio", { name: /Titan Credits/ }).click();
  await page.getByRole("radio", { name: /Start AI/ }).click();
  await expect(page.locator("aside dd")).toHaveText("$3.99 USD");
  await expect(page.locator("aside")).toContainText("Balance 150 → 900");
  await page.locator("summary").first().click();
  await expect(page.getByText("Claude Haiku 5.5")).toBeVisible();
  const durations = await page.locator("main").evaluate((main) =>
    main.getAnimations({ subtree: true }).map((a) => Number(a.effect?.getComputedTiming().duration)),
  );
  expect(durations.every((ms) => ms <= 1)).toBe(true);
});

test("checkout fits long mobile translations", async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/checkout?pack=6");
  for (const lang of ["de", "fr", "es", "uk"]) {
    await page.waitForFunction(() => !!window.AppI18n);
    expect(await page.evaluate((code) => window.AppI18n!.changeLanguage(code), lang)).toBe(true);
    const dictionary = JSON.parse(readFileSync(join(process.cwd(), "public/locales", lang + ".json"), "utf8"));
    await expect(page.getByRole("heading", { name: dictionary.checkout.title })).toBeVisible();
    await page.getByRole("button",{name:dictionary.checkout.review}).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const overflow = await page.locator('main, dialog, button, [role="radio"]').evaluateAll(
      (elements) => elements.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
    expect(overflow).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog")).not.toHaveAttribute("open", "");
  }
});

test("checkout offers an unpaid invoice back and follows an order until credits arrive", async ({
  page,
}) => {
  await authenticate(page);
  let approved = false;
  const order = {
    id: 77,
    packId: 3,
    amount: 24.99,
    credits: 5000,
    createdAt: new Date().toISOString(),
    invoiceUrl: "https://nowpayments.io/payment?iid=fixture",
  };
  await mockApi(page, async (route, path) => {
    if (path === "/payment/orders/open") {
      await route.fulfill({ json: { order: { ...order, status: "WAITING", balance: null } } });
      return true;
    }
    if (path === "/payment/orders/77") {
      await route.fulfill({
        json:
          !approved
            ? { ...order, status: "CONFIRMING", balance: null }
            : { ...order, status: "APPROVED", invoiceUrl: null, balance: 5150 },
      });
      return true;
    }
    return false;
  });
  await page.goto("/checkout?pack=1");
  await expect(page.getByRole("heading", { name: "Your invoice is still waiting" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Return to payment" })).toHaveAttribute("href", order.invoiceUrl);
  await page.getByRole("button", { name: "Choose a different pack" }).click();
  await expect(page.locator('[role="radio"][aria-checked="true"]').first()).toContainText("Pro Creator");
  const consent = page.locator("aside").getByText(/By continuing, you accept the/);
  await expect(consent.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/policies/terms-of-service");
  await expect(consent.getByRole("link", { name: "Refund Policy" })).toHaveAttribute("href", "/policies/refund-policy");
  await expect(page.locator("aside").getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/policies/privacy-policy");

  await page.goto("/checkout?status=success&pack=3&order=77");
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  approved = true;
  await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Your balance")).toBeVisible();
  await expect(page.locator('[aria-label="5,150"]')).toBeVisible();
  await expect(page.getByRole("link", { name: "View receipt" })).toHaveAttribute("href", "/profile?receipt=77#billing");
});

test("checkout switches prices atomically and chimes only for confirmed payments with sound on", async ({
  page,
}) => {
  await authenticate(page);
  await page.addInitScript(() => {
    localStorage.setItem("gx-sound", "on");
    const counter = window as unknown as { __sounds: number };
    counter.__sounds = 0;
    const start = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      counter.__sounds++;
      return start.apply(this, args);
    };
  });
  let polls = 0;
  await mockApi(page, async (route, path) => {
    if (path === "/payment/orders/88") {
      polls++;
      await route.fulfill({
        json: {
          id: 88,
          packId: 2,
          amount: 9.99,
          credits: 2000,
          createdAt: new Date().toISOString(),
          invoiceUrl: null,
          status: polls < 2 ? "CONFIRMING" : "APPROVED",
          balance: polls < 2 ? null : 2150,
        },
      });
      return true;
    }
    return false;
  });
  const sounds = () => page.evaluate(() => (window as unknown as { __sounds: number }).__sounds);

  await page.goto("/checkout?pack=2");
  await expect(page.getByText(user.email)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Buy credits" })).toBeVisible();
  const samples = await page.getByRole("radio", {name:/Titan Credits/}).evaluate(async (tile) => {
    (tile as HTMLButtonElement).click();
    const seen = new Set<string>();
    const stop = performance.now() + 600;
    do {
      await new Promise(requestAnimationFrame);
      seen.add(document.querySelector("aside dd")!.textContent!.trim());
    } while (performance.now() < stop);
    return [...seen];
  });
  expect(samples).toEqual(["$219.99 USD"]);
  expect(await sounds()).toBeGreaterThan(0);

  await page.goto("/checkout?status=success&pack=2&order=88");
  await expect(page.getByRole("heading", { name: "Confirming your payment" })).toBeVisible();
  const beforeApproval = await sounds();
  await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible({ timeout: 10_000 });
  await expect.poll(sounds, { timeout: 4000 }).toBeGreaterThanOrEqual(beforeApproval + 5);
});

test("the payment chime stays silent while interface sounds are off", async ({ page }) => {
  await authenticate(page);
  await page.addInitScript(() => {
    const counter = window as unknown as { __sounds: number };
    counter.__sounds = 0;
    const start = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      counter.__sounds++;
      return start.apply(this, args);
    };
  });
  await mockApi(page, async (route, path) => {
    if (path !== "/payment/orders/89") return false;
    await route.fulfill({
      json: { id: 89, packId: 1, amount: 3.99, credits: 750, createdAt: new Date().toISOString(), invoiceUrl: null, status: "APPROVED", balance: 900 },
    });
    return true;
  });
  await page.goto("/checkout?status=success&pack=1&order=89");
  await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible();
  await page.waitForTimeout(1800);
  expect(await page.evaluate(() => (window as unknown as { __sounds: number }).__sounds)).toBe(0);
});
