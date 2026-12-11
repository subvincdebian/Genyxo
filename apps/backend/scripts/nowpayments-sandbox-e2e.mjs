#!/usr/bin/env node
// End-to-end payment check against the NOWPayments sandbox.
//
// It drives the real path of a purchase through our running app:
//   sign in -> POST /api/payment/buy -> second click reuses the invoice ->
//   NOWPayments "Create payment by invoice" with a sandbox `case` ->
//   wait until our backend reports the order (IPN or reconciliation).
//
// The backend under test must itself point at the sandbox:
//   NOWPAYMENTS_API_URL=https://api-sandbox.nowpayments.io/v1/invoice
//   NOWPAYMENTS_API_KEY / NOWPAYMENTS_IPN_SECRET from account-sandbox.nowpayments.io
//   NOWPAYMENTS_IPN_URL=https://<public tunnel>/payment/webhook  (sandbox cannot reach localhost)
//
// NOWPayments states that since 2025 the sandbox is no longer kept in sync
// with production, so a green run here is necessary but not sufficient: do
// the small production purchase in docs/payments-launch-checklist.md too.
//
// Usage (secrets only via environment, never as arguments):
//   APP_URL=http://127.0.0.1:3001 E2E_EMAIL=... E2E_PASSWORD=... \
//   NOWPAYMENTS_SANDBOX_API_KEY=... node scripts/nowpayments-sandbox-e2e.mjs [--case success|partially_paid|fail] [--pack 1]

const SANDBOX = "https://api-sandbox.nowpayments.io/v1";
const EXPECT = { success: "APPROVED", partially_paid: "PARTIALLY_PAID", fail: "DECLINED" };

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, list) => {
    if (value.startsWith("--")) pairs.push([value.slice(2), list[index + 1]]);
    return pairs;
  }, []),
);
const scenario = args.case || "success";
const packId = Number(args.pack || 1);
const payCurrency = args.currency || "btc";
const timeoutMs = Number(args.timeout || 10) * 60_000;
const app = (process.env.APP_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
const apiKey = process.env.NOWPAYMENTS_SANDBOX_API_KEY;
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}
function step(message) {
  console.log(`• ${message}`);
}
if (!EXPECT[scenario]) fail(`Unknown --case "${scenario}". Use one of: ${Object.keys(EXPECT).join(", ")}`);
if (!apiKey || !email || !password)
  fail("Set NOWPAYMENTS_SANDBOX_API_KEY, E2E_EMAIL and E2E_PASSWORD (a verified test account on APP_URL).");

const cookies = new Map();
async function call(path, init = {}) {
  const headers = { "content-type": "application/json", ...(init.headers || {}) };
  if (cookies.size) headers.cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  const response = await fetch(`${app}${path}`, { ...init, headers, redirect: "manual" });
  for (const line of response.headers.getSetCookie?.() || []) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    if (at > 0) cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}
async function sandbox(path, init = {}) {
  const response = await fetch(`${SANDBOX}${path}`, {
    ...init,
    headers: { "content-type": "application/json", "x-api-key": apiKey, ...(init.headers || {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

console.log(`NOWPayments sandbox E2E: case=${scenario}, pack=${packId}, app=${app}\n`);

const health = await sandbox("/status");
if (health.status !== 200) fail(`Sandbox API is not reachable (HTTP ${health.status}).`);
step("Sandbox API is up");

const login = await call("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
if (login.status >= 300) fail(`Sign-in failed (HTTP ${login.status}). Is the test account verified?`);
const marker = login.body?.access_token;
const auth = marker ? { authorization: `Bearer ${marker}` } : {};
step("Signed in to the app");

const buy = await call("/api/payment/buy", { method: "POST", headers: auth, body: JSON.stringify({ packId }) });
if (buy.status !== 200 || !buy.body?.url) fail(`POST /api/payment/buy failed (HTTP ${buy.status}): ${JSON.stringify(buy.body)}`);
const orderId = buy.body.orderId;
const invoiceId = new URL(buy.body.url).searchParams.get("iid");
if (!invoiceId) fail(`The invoice URL has no iid: ${buy.body.url}`);
if (!new URL(buy.body.url).hostname.includes("sandbox"))
  fail(`The app created a live invoice (${new URL(buy.body.url).hostname}). Point the backend at the sandbox first.`);
step(`Order #${orderId} got sandbox invoice ${invoiceId}${buy.body.reused ? " (reused)" : ""}`);

const again = await call("/api/payment/buy", { method: "POST", headers: auth, body: JSON.stringify({ packId }) });
if (again.body?.orderId !== orderId || !again.body?.reused)
  fail(`A second click opened another invoice (order ${again.body?.orderId}); expected order ${orderId} to be reused.`);
step("A second click reused the same invoice");

const payment = await sandbox("/invoice-payment", {
  method: "POST",
  body: JSON.stringify({ iid: Number(invoiceId), pay_currency: payCurrency, case: scenario }),
});
if (payment.status >= 300 || !payment.body?.payment_id)
  fail(`Sandbox "Create payment by invoice" failed (HTTP ${payment.status}): ${JSON.stringify(payment.body)}`);
const paymentId = String(payment.body.payment_id);
step(`Sandbox payment ${paymentId} created with case "${scenario}"`);

const want = EXPECT[scenario];
const started = Date.now();
let last = "";
let provider = "";
while (Date.now() - started < timeoutMs) {
  const order = await call(`/api/payment/orders/${orderId}`, { headers: auth });
  const status = order.body?.status;
  if (status && status !== last) {
    step(`Our order is now ${status}${order.body?.balance != null ? ` (balance ${order.body.balance})` : ""}`);
    last = status;
  }
  if (status === want) {
    console.log(`\n✓ Passed: the order reached ${want} through our backend.`);
    console.log("  Also check: the receipt email (success case) and GET /admin/transactions/" + orderId + "/payment-events.");
    process.exit(0);
  }
  if (status && ["APPROVED", "DECLINED"].includes(status) && status !== want)
    fail(`The order ended as ${status}, expected ${want}.`);
  const remote = await sandbox(`/payment/${paymentId}`);
  if (remote.body?.payment_status && remote.body.payment_status !== provider) {
    provider = remote.body.payment_status;
    step(`Sandbox reports the payment as "${provider}"`);
  }
  await sleep(10_000);
}
fail(
  `Timed out after ${Math.round(timeoutMs / 60000)} min with the order at ${last || "unknown"} (sandbox: ${provider || "unknown"}).\n` +
    "  If the sandbox already finished, our backend never heard about it: make NOWPAYMENTS_IPN_URL a public URL\n" +
    "  (for example a tunnel to the backend's /payment/webhook) and check payment_events for rejected IPNs.",
);
