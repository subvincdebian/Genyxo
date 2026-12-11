import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

// Custom metrics split by service and workload
const backend5xxRate = new Rate("backend_http_5xx_rate");
const gateway5xxRate = new Rate("gateway_http_5xx_rate");

const backendReadinessDuration = new Trend("backend_readiness_duration_ms", true);
const backendApiDuration = new Trend("backend_api_duration_ms", true);
const gatewayReadyzDuration = new Trend("gateway_readyz_duration_ms", true);
const gatewayTtfb = new Trend("gateway_ttfb_ms", true);
const gatewayCompletionDuration = new Trend("gateway_completion_duration_ms", true);
const totalRequests = new Counter("load_suite_requests_total");

const PROFILE = (__ENV.LOAD_PROFILE || "baseline").toLowerCase();
const BACKEND_URL = (__ENV.BACKEND_URL || __ENV.TARGET_URL || "https://staging.genyxo.com").replace(/\/+$/, "");
const AI_GATEWAY_URL = (__ENV.AI_GATEWAY_URL || "https://ai-staging.genyxo.com").replace(/\/+$/, "");
const BACKEND_JWT = __ENV.BACKEND_JWT || __ENV.API_TOKEN || "";
const GATEWAY_API_KEY = __ENV.GATEWAY_API_KEY || "";
const GATEWAY_MODEL = __ENV.GATEWAY_MODEL || "gpt-4o-mini";
const GATEWAY_STREAM = (__ENV.GATEWAY_STREAM || "true").toLowerCase() === "true";
const SUMMARY_PATH = __ENV.SUMMARY_PATH || "";

const PROFILES = {
  smoke: {
    backendStages: [
      { duration: "20s", target: 10 },
      { duration: "30s", target: 10 },
      { duration: "10s", target: 0 },
    ],
    gatewayStages: [
      { duration: "20s", target: 5 },
      { duration: "30s", target: 5 },
      { duration: "10s", target: 0 },
    ],
  },
  baseline: {
    backendStages: [
      { duration: "1m", target: 50 },
      { duration: "3m", target: 100 },
      { duration: "1m", target: 0 },
    ],
    gatewayStages: [
      { duration: "1m", target: 20 },
      { duration: "3m", target: 40 },
      { duration: "1m", target: 0 },
    ],
  },
  stress: {
    backendStages: [
      { duration: "1m", target: 100 },
      { duration: "2m", target: 250 },
      { duration: "2m", target: 400 },
      { duration: "1m", target: 0 },
    ],
    gatewayStages: [
      { duration: "1m", target: 40 },
      { duration: "2m", target: 100 },
      { duration: "2m", target: 150 },
      { duration: "1m", target: 0 },
    ],
  },
};

const selectedProfile = PROFILES[PROFILE] || PROFILES.baseline;

export const options = {
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  scenarios: {
    backend_readiness: {
      executor: "ramping-vus",
      startVUs: 2,
      stages: selectedProfile.backendStages,
      exec: "backendReadinessScenario",
      tags: { service: "backend", endpoint: "health_readiness" },
    },
    ...(BACKEND_JWT
      ? {
          backend_api_reads: {
            executor: "ramping-vus",
            startVUs: 2,
            stages: selectedProfile.backendStages,
            exec: "backendApiReadScenario",
            tags: { service: "backend", endpoint: "api_reads" },
          },
        }
      : {}),
    gateway_readyz: {
      executor: "ramping-vus",
      startVUs: 2,
      stages: selectedProfile.gatewayStages,
      exec: "gatewayReadyzScenario",
      tags: { service: "ai-gateway", endpoint: "readyz" },
    },
    ...(GATEWAY_API_KEY
      ? {
          gateway_completions: {
            executor: "ramping-vus",
            startVUs: 1,
            stages: selectedProfile.gatewayStages,
            exec: "gatewayCompletionsScenario",
            tags: { service: "ai-gateway", endpoint: "chat_completions" },
          },
        }
      : {}),
  },
  thresholds: {
    backend_http_5xx_rate: ["rate<0.01"],
    gateway_http_5xx_rate: ["rate<0.01"],
    backend_readiness_duration_ms: ["p(95)<300", "p(99)<800"],
    gateway_readyz_duration_ms: ["p(95)<150", "p(99)<400"],
    ...(BACKEND_JWT ? { backend_api_duration_ms: ["p(95)<500", "p(99)<1200"] } : {}),
    ...(GATEWAY_API_KEY
      ? {
          gateway_ttfb_ms: ["p(95)<1500", "p(99)<3500"],
          gateway_completion_duration_ms: ["p(95)<5000", "p(99)<10000"],
        }
      : {}),
  },
};

export function backendReadinessScenario() {
  const res = http.get(`${BACKEND_URL}/health/readiness`, {
    headers: { Accept: "application/json" },
    timeout: "10s",
    tags: { service: "backend", route: "/health/readiness" },
  });

  totalRequests.add(1);
  backend5xxRate.add(res.status >= 500);
  backendReadinessDuration.add(res.timings.duration);

  check(res, {
    "backend readiness 200": (r) => r.status === 200,
  });

  sleep(0.3);
}

export function backendApiReadScenario() {
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${BACKEND_JWT}`,
  };

  const routes = ["/chat/conversations", "/chat/projects", "/profile"];
  const route = routes[__ITER % routes.length];

  const res = http.get(`${BACKEND_URL}${route}`, {
    headers,
    timeout: "10s",
    tags: { service: "backend", route },
  });

  totalRequests.add(1);
  backend5xxRate.add(res.status >= 500);
  backendApiDuration.add(res.timings.duration);

  check(res, {
    "backend api non-5xx": (r) => r.status < 500,
    "backend api 200": (r) => r.status === 200,
  });

  sleep(0.5);
}

export function gatewayReadyzScenario() {
  const res = http.get(`${AI_GATEWAY_URL}/readyz`, {
    headers: { Accept: "application/json" },
    timeout: "5s",
    tags: { service: "ai-gateway", route: "/readyz" },
  });

  totalRequests.add(1);
  gateway5xxRate.add(res.status >= 500);
  gatewayReadyzDuration.add(res.timings.duration);

  check(res, {
    "gateway readyz 200": (r) => r.status === 200,
  });

  sleep(0.3);
}

export function gatewayCompletionsScenario() {
  // Alternate between a cacheable prompt (to test semantic/exact cache hit path)
  // and a unique prompt (to exercise provider routing, DLP, compression, and streaming).
  const isCacheable = __ITER % 3 === 0;
  const prompt = isCacheable
    ? "Reply with exactly one word: pong"
    : `Load test probe #${__VU}-${__ITER}. Reply with a single word: ok`;

  const payload = JSON.stringify({
    model: GATEWAY_MODEL,
    stream: GATEWAY_STREAM,
    max_tokens: 16,
    temperature: 0,
    enable_prompt_cache: true,
    messages: [{ role: "user", content: prompt }],
  });

  const res = http.post(`${AI_GATEWAY_URL}/v1/chat/completions`, payload, {
    headers: {
      "Content-Type": "application/json",
      Accept: GATEWAY_STREAM ? "text/event-stream" : "application/json",
      Authorization: `Bearer ${GATEWAY_API_KEY}`,
    },
    timeout: "30s",
    tags: {
      service: "ai-gateway",
      route: "/v1/chat/completions",
      cache_mode: isCacheable ? "cacheable" : "unique",
    },
  });

  totalRequests.add(1);
  gateway5xxRate.add(res.status >= 500);
  gatewayTtfb.add(res.timings.waiting);
  gatewayCompletionDuration.add(res.timings.duration);

  check(res, {
    "gateway completion non-5xx": (r) => r.status < 500,
    "gateway completion 200": (r) => r.status === 200,
  });

  sleep(1);
}

function fmtMetric(metric, key) {
  if (!metric || !metric.values || metric.values[key] === undefined) return "n/a";
  return Number(metric.values[key]).toFixed(2);
}

export function handleSummary(data) {
  const m = data.metrics || {};
  const lines = [
    "",
    "================================================================",
    ` Staging k6 Load Summary (profile=${PROFILE})`,
    ` Backend:    ${BACKEND_URL}`,
    ` AI Gateway: ${AI_GATEWAY_URL}`,
    "================================================================",
    ` backend_readiness_duration_ms  p50=${fmtMetric(m.backend_readiness_duration_ms, "med")}  p95=${fmtMetric(m.backend_readiness_duration_ms, "p(95)")}  p99=${fmtMetric(m.backend_readiness_duration_ms, "p(99)")}`,
    ` backend_api_duration_ms        p50=${fmtMetric(m.backend_api_duration_ms, "med")}  p95=${fmtMetric(m.backend_api_duration_ms, "p(95)")}  p99=${fmtMetric(m.backend_api_duration_ms, "p(99)")}`,
    ` gateway_readyz_duration_ms     p50=${fmtMetric(m.gateway_readyz_duration_ms, "med")}  p95=${fmtMetric(m.gateway_readyz_duration_ms, "p(95)")}  p99=${fmtMetric(m.gateway_readyz_duration_ms, "p(99)")}`,
    ` gateway_ttfb_ms                p50=${fmtMetric(m.gateway_ttfb_ms, "med")}  p95=${fmtMetric(m.gateway_ttfb_ms, "p(95)")}  p99=${fmtMetric(m.gateway_ttfb_ms, "p(99)")}`,
    ` gateway_completion_duration_ms p50=${fmtMetric(m.gateway_completion_duration_ms, "med")}  p95=${fmtMetric(m.gateway_completion_duration_ms, "p(95)")}  p99=${fmtMetric(m.gateway_completion_duration_ms, "p(99)")}`,
    ` backend_http_5xx_rate          ${fmtMetric(m.backend_http_5xx_rate, "rate")}`,
    ` gateway_http_5xx_rate          ${fmtMetric(m.gateway_http_5xx_rate, "rate")}`,
    "================================================================",
    "",
  ];

  const outputs = {
    stdout: lines.join("\n"),
  };

  if (SUMMARY_PATH) {
    outputs[SUMMARY_PATH] = JSON.stringify(data, null, 2);
  }

  return outputs;
}
