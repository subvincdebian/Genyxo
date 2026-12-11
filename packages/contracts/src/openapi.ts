import { z } from "zod";
import { ContractRegistry } from "./schemas";

export interface OpenApiDocument {
  openapi: "3.1.0";
  info: {
    title: string;
    version: string;
    description: string;
  };
  paths: Record<string, unknown>;
  components: {
    schemas: Record<string, unknown>;
  };
}

export function buildOpenApiDocument(): OpenApiDocument {
  const schemas: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(ContractRegistry)) {
    schemas[name] = z.toJSONSchema(schema, { target: "openapi-3.0" });
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Genyxo API Contracts",
      version: "0.1.0",
      description: "Shared Zod-backed OpenAPI 3.1 contract definitions for Genyxo.",
    },
    paths: {
      "/health/readiness": {
        get: {
          operationId: "getHealthReadiness",
          summary: "Service readiness check",
          responses: {
            "200": {
              description: "Service is ready",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/HealthStatus" },
                },
              },
            },
          },
        },
      },
      "/auth/login": {
        post: {
          operationId: "authLogin",
          summary: "Authenticate user credentials",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuthLoginRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Authenticated",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/AuthLoginResponse" },
                },
              },
            },
            "401": {
              description: "Invalid credentials",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiError" },
                },
              },
            },
          },
        },
      },
    },
    components: {
      schemas,
    },
  };
}
