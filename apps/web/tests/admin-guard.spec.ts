import { expect, test } from "@playwright/test";
import { verifyAdminSession } from "../src/fsd/shared/server/admin-guard";

const asked = async (backend: string | undefined, origin?: string) => {
  const before = process.env.BACKEND_URL;
  if (backend === undefined) delete process.env.BACKEND_URL;
  else process.env.BACKEND_URL = backend;
  const calls: string[] = [];
  const reply: typeof fetch = async (input) => {
    calls.push(String(input));
    return new Response("{}");
  };
  try {
    const open = await verifyAdminSession("gx_session=token", reply, origin);
    return { open, calls };
  } finally {
    if (before === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = before;
  }
};

test("the team check goes through the site when the API address is not available", async () => {
  expect(await asked(undefined, "https://genyxo.com")).toEqual({
    open: true,
    calls: ["https://genyxo.com/api/staff-api/session"],
  });
});

test("the team check asks the API directly when its address is known", async () => {
  expect(await asked("http://api.test/base", "https://genyxo.com")).toEqual({
    open: true,
    calls: ["http://api.test/base/staff-api/session"],
  });
});

test("strangers are refused without asking the API", async () => {
  let asks = 0;
  const reply: typeof fetch = async () => {
    asks += 1;
    return new Response("{}");
  };
  expect(await verifyAdminSession(null, reply, "https://genyxo.com")).toBe(false);
  expect(asks).toBe(0);
});
