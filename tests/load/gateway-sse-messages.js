import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const sse5xxRate = new Rate("gateway_sse_5xx_rate");
const sseTtfb = new Trend("gateway_messages_sse_ttfb_ms", true);
const sseTotalDuration = new Trend("gateway_messages_sse_duration_ms", true);
const resumeDuration = new Trend("gateway_stream_resume_duration_ms", true);
const cacheCompleteDuration = new Trend("gateway_cache_complete_duration_ms", true);
const cacheHits = new Counter("gateway_x_cache_hits");

const AI_GATEWAY_URL = (__ENV.AI_GATEWAY_URL || "http://127.0.0.1:8081").replace(/\/+$/, "");
const GATEWAY_API_KEY = __ENV.GATEWAY_API_KEY || "loadtest-key";
const MODEL = __ENV.GATEWAY_MODEL || "claude-3-5-sonnet-20241022";

export const options = {
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  scenarios: {
    sse_messages_and_resume: {
      executor: "ramping-vus",
      startVUs: 2,
      stages: [
        { duration: "15s", target: 15 },
        { duration: "30s", target: 25 },
        { duration: "15s", target: 0 },
      ],
      exec: "sseMessagesScenario",
    },
    cached_completions: {
      executor: "constant-vus",
      vus: 10,
      duration: "60s",
      exec: "cachedMessagesScenario",
    },
  },
  thresholds: {
    gateway_sse_5xx_rate: ["rate<0.01"],
    gateway_messages_sse_ttfb_ms: ["p(95)<500", "p(99)<1200"],
    gateway_stream_resume_duration_ms: ["p(95)<300", "p(99)<800"],
    gateway_cache_complete_duration_ms: ["p(95)<400", "p(99)<1000"],
  },
};

export function sseMessagesScenario() {
  const payload = JSON.stringify({
    model: MODEL,
    stream: true,
    max_tokens: 32,
    temperature: 0,
    messages: [{ role: "user", content: `SSE load probe #${__VU}-${__ITER}` }],
  });

  const res = http.post(`${AI_GATEWAY_URL}/v1/messages`, payload, {
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${GATEWAY_API_KEY}`,
    },
    timeout: "15s",
  });

  sse5xxRate.add(res.status >= 500);
  sseTtfb.add(res.timings.waiting);
  sseTotalDuration.add(res.timings.duration);

  const streamId = res.headers["X-Stream-Id"] || res.headers["x-stream-id"] || "";

  check(res, {
    "messages SSE 200": (r) => r.status === 200,
    "X-Stream-Id returned": () => streamId.length > 0,
  });

  if (streamId) {
    const resumeRes = http.get(`${AI_GATEWAY_URL}/v1/streams/${streamId}/events?format=anthropic`, {
      headers: {
        Accept: "text/event-stream",
        Authorization: `Bearer ${GATEWAY_API_KEY}`,
        "Last-Event-ID": "0-0",
      },
      timeout: "10s",
    });

    sse5xxRate.add(resumeRes.status >= 500);
    resumeDuration.add(resumeRes.timings.duration);

    check(resumeRes, {
      "stream resume 200": (r) => r.status === 200,
    });
  }

  sleep(0.2);
}

export function cachedMessagesScenario() {
  // 5 rotating prompts so we populate cache_entries AND trigger cache hits
  const bucket = __ITER % 5;
  const payload = JSON.stringify({
    model: MODEL,
    stream: false,
    max_tokens: 32,
    temperature: 0,
    enable_prompt_cache: true,
    messages: [{ role: "user", content: `Cached prompt bucket #${bucket}: summarize latency` }],
  });

  const res = http.post(`${AI_GATEWAY_URL}/v1/messages`, payload, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${GATEWAY_API_KEY}`,
    },
    timeout: "15s",
  });

  sse5xxRate.add(res.status >= 500);
  cacheCompleteDuration.add(res.timings.duration);

  const xCache = res.headers["X-Cache"] || res.headers["x-cache"] || "";
  if (xCache.toUpperCase().includes("HIT")) {
    cacheHits.add(1);
  }

  check(res, {
    "cached messages 200": (r) => r.status === 200,
  });

  sleep(0.2);
}
