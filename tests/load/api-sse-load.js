import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const errorRate = new Rate("http_5xx_rate");
const sseFirstByte = new Trend("sse_time_to_first_byte_ms");

export const options = {
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  scenarios: {
    api_load: {
      executor: "ramping-vus",
      startVUs: 5,
      stages: [
        { duration: "1m", target: 50 },
        { duration: "3m", target: 100 },
        { duration: "1m", target: 0 },
      ],
      exec: "apiScenario",
    },
    sse_stream_load: {
      executor: "constant-vus",
      vus: 25,
      duration: "3m",
      exec: "sseScenario",
    },
  },
  thresholds: {
    http_5xx_rate: ["rate<0.01"],
    http_req_duration: ["p(95)<500", "p(99)<1200"],
    sse_time_to_first_byte_ms: ["p(95)<800"],
  },
};

const BASE_URL = __ENV.TARGET_URL || "https://staging.genyxo.com";
const AUTH_TOKEN = __ENV.API_TOKEN || "";

export function apiScenario() {
  const res = http.get(`${BASE_URL}/health/readiness`, {
    headers: { Accept: "application/json" },
    timeout: "10s",
  });

  errorRate.add(res.status >= 500);
  check(res, {
    "health status is 200": (r) => r.status === 200,
    "latency < 500ms": (r) => r.timings.duration < 500,
  });
  sleep(0.5);
}

export function sseScenario() {
  const headers = {
    Accept: "text/event-stream",
    "Cache-Control": "no-cache",
  };
  if (AUTH_TOKEN) {
    headers.Authorization = `Bearer ${AUTH_TOKEN}`;
  }

  const res = http.get(`${BASE_URL}/v1/chat/stream/ping`, {
    headers,
    timeout: "15s",
  });

  errorRate.add(res.status >= 500);
  sseFirstByte.add(res.timings.waiting);
  check(res, {
    "SSE endpoint reachable (non-5xx)": (r) => r.status < 500,
  });
  sleep(1);
}
