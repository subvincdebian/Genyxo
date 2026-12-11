import assert from "node:assert/strict";
import test from "node:test";
import { buildOpenApiDocument, createApiClient, HealthStatusSchema } from "./index";

test("buildOpenApiDocument produces an OpenAPI 3.1 document with Zod schemas", () => {
  const doc = buildOpenApiDocument();
  assert.equal(doc.openapi, "3.1.0");
  assert.ok(doc.components.schemas.HealthStatus);
  assert.ok(doc.components.schemas.AuthLoginRequest);
  assert.ok(doc.paths["/health/readiness"]);
});

test("createApiClient validates responses against Zod contracts", async () => {
  const client = createApiClient({
    baseUrl: "http://localhost:3000",
    fetchImpl: async () =>
      new Response(JSON.stringify({ status: "ok", uptime: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  });
  const health = await client.getHealthReadiness();
  assert.deepEqual(health, HealthStatusSchema.parse({ status: "ok", uptime: 42 }));
});
