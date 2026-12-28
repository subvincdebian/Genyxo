import type { ConfigService } from "@nestjs/config";
import type { Repository } from "typeorm";
import type { WorkspaceRecord } from "../workspace/workspace-record.entity";
import { OwnKeysService } from "./own-keys.service";
import { ownKeyFailure } from "./own-key-failure";
import { readOwnModels } from "./own-models";

jest.mock("./own-service", () => ({
  ...jest.requireActual<typeof import("./own-service")>("./own-service"),
  serviceFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
}));

type Row = Pick<WorkspaceRecord, "userId" | "kind" | "recordKey" | "data">;
type Where = { where: Partial<Row> };

const KEY = "sk-own-0123456789abcdefWXYZ";
const catalog = {
  data: [
    { id: "gpt-6-sol" },
    { id: "gpt-4o-audio-preview" },
    { id: "text-embedding-3-large" },
  ],
};

function records() {
  const rows: Row[] = [];
  const same = (row: Row, where: Partial<Row>) =>
    (Object.keys(where) as (keyof Row)[]).every(
      (key) => row[key] === where[key],
    );
  return {
    rows,
    find: jest.fn(async ({ where }: Where) =>
      rows.filter((row) => same(row, where)),
    ),
    findOne: jest.fn(
      async ({ where }: Where) => rows.find((row) => same(row, where)) ?? null,
    ),
    upsert: jest.fn(async ({ data, ...where }: Row) => {
      const known = rows.find((row) => same(row, where));
      if (known) known.data = data;
      else rows.push({ ...where, data });
    }),
    delete: jest.fn(async (where: Partial<Row>) => {
      const kept = rows.filter((row) => !same(row, where));
      rows.splice(0, rows.length, ...kept);
    }),
  };
}

function setup(secret = "ab".repeat(32)) {
  const store = records();
  const service = new OwnKeysService(
    {
      get: (name: string) =>
        name === "INTEGRATIONS_ENCRYPTION_KEY" ? secret : undefined,
    } as unknown as ConfigService,
    store as unknown as Repository<WorkspaceRecord>,
  );
  return { service, store };
}

describe("own API keys", () => {
  let request: jest.SpyInstance;
  const reply = (body: unknown, status = 200) =>
    request.mockImplementation(
      async () => new Response(JSON.stringify(body), { status }),
    );

  beforeEach(() => {
    request = jest.spyOn(globalThis, "fetch");
    reply(catalog);
  });
  afterEach(() => request.mockRestore());

  it("checks the key, seals it and returns only its last characters", async () => {
    const { service, store } = setup();
    const result = await service.save(7, "openai", ` ${KEY} `);
    expect(request).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        headers: { Authorization: `Bearer ${KEY}` },
        redirect: "error",
      }),
    );
    expect(result.items).toEqual([
      { provider: "openai", hint: "WXYZ", addedAt: expect.any(String) },
    ]);
    expect(result.models.map(({ id }) => id)).toEqual(["own/openai/gpt-6-sol"]);
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(JSON.stringify(store.rows)).not.toContain(KEY);
  });

  it("does not store a key the provider refuses", async () => {
    const { service, store } = setup();
    reply({ error: { message: `Incorrect API key provided: ${KEY}` } }, 401);
    const error = await service.save(7, "openai", KEY).catch((e: Error) => e);
    expect(error).toMatchObject({ code: "own_key_rejected" });
    expect(String((error as Error).message)).not.toContain(KEY);
    expect(store.rows).toEqual([]);
  });

  it("refuses to store keys without server encryption", async () => {
    const { service, store } = setup("");
    await expect(service.save(7, "openai", KEY)).rejects.toThrow(
      "cannot store API keys",
    );
    expect(request).not.toHaveBeenCalled();
    expect(store.rows).toEqual([]);
  });

  it("never opens another person's key, even from a copied row", async () => {
    const { service, store } = setup();
    await service.save(7, "openai", KEY);
    await expect(service.open(8, "own/openai/gpt-6-sol")).rejects.toMatchObject(
      { code: "own_key_missing" },
    );
    store.rows.push(...store.rows.map((row) => ({ ...row, userId: 8 })));
    await expect(service.open(8, "own/openai/gpt-6-sol")).rejects.toMatchObject(
      { code: "own_key_missing" },
    );
    await expect(
      service.open(7, "own/openai/gpt-6-sol"),
    ).resolves.toMatchObject({ remoteId: "gpt-6-sol" });
  });

  it("connects another service by its address and keeps the key bound to it", async () => {
    const { service, store } = setup();
    reply([{ id: "deepseek-chat" }, { id: "text-embedding-3" }]);
    const result = await service.save(7, "custom-1", "short-key", {
      address: "api.deepseek.com/v1/",
    });
    expect(request).toHaveBeenCalledWith(
      "https://api.deepseek.com/v1/models",
      expect.anything(),
    );
    expect(result.items).toEqual([
      expect.objectContaining({
        provider: "custom-1",
        name: "api.deepseek.com",
        address: "https://api.deepseek.com/v1",
      }),
    ]);
    expect(result.models.map(({ id }) => id)).toEqual([
      "own/custom-1/deepseek-chat",
    ]);
    const model = "own/custom-1/deepseek-chat";
    await expect(service.open(7, model)).resolves.toBeTruthy();
    const row = store.rows.find(({ kind }) => kind === "own-key")!;
    row.data = { ...row.data, address: "https://evil.example.com" };
    await expect(service.open(7, model)).rejects.toThrow("your own API key");
  });

  it("asks for model names when a service has no list and checks a typed one", async () => {
    const { service } = setup();
    const address = "https://api.example.com/v1";
    reply({}, 404);
    await expect(
      service.save(7, "custom-1", "short-key", { address }),
    ).rejects.toThrow("Enter the model names by hand");
    request.mockImplementation(
      async () =>
        new Response(
          'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n',
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const result = await service.save(7, "custom-1", "short-key", {
      address,
      models: [" my-model ", "my-model"],
    });
    expect(result.models.map(({ id }) => id)).toEqual([
      "own/custom-1/my-model",
    ]);
    reply({}, 404);
    await expect(service.refresh(7, "custom-1")).resolves.toEqual(result);
  });

  it("stops working right after the key is removed", async () => {
    const { service, store } = setup();
    await service.save(7, "openai", KEY);
    await expect(service.remove(7, "openai")).resolves.toEqual({
      items: [],
      models: [],
    });
    expect(store.rows).toEqual([]);
    await expect(service.open(7, "own/openai/gpt-6-sol")).rejects.toMatchObject(
      { code: "own_key_missing" },
    );
  });

  it("opens only models from the key's own list", async () => {
    const { service } = setup();
    await service.save(7, "openai", KEY);
    await expect(service.open(7, "own/openai/other")).rejects.toMatchObject({
      code: "own_key_model",
    });
  });

  it("keeps the known list when a daily refresh fails", async () => {
    const { service, store } = setup();
    await service.save(7, "openai", KEY);
    store.rows.find((row) => row.kind === "own-models")!.data.at = 0;
    reply({}, 500);
    const result = await service.list(7);
    expect(result.models).toHaveLength(1);
  });
});

describe("own model catalog", () => {
  it("reads limits and abilities of OpenRouter models", () => {
    const models = readOwnModels("openrouter", {
      data: [
        {
          id: "anthropic/claude-x",
          name: "Claude X",
          context_length: 200_000,
          architecture: {
            input_modalities: ["text", "image"],
            output_modalities: ["text"],
          },
          supported_parameters: ["tools"],
        },
        {
          id: "some/painter",
          name: "Painter",
          architecture: { output_modalities: ["image", "text"] },
        },
        { id: "bad id", name: "Bad" },
      ],
    });
    expect(models).toEqual([
      expect.objectContaining({
        id: "own/openrouter/anthropic/claude-x",
        label: "Claude X",
        vision: true,
        tools: true,
        contextTokens: 100_000,
      }),
    ]);
  });

  it("keeps Gemini chat models only", () => {
    const generate = { supportedGenerationMethods: ["generateContent"] };
    const models = readOwnModels("google", {
      models: [
        { name: "models/gemini-3.5-flash", displayName: "Flash", ...generate },
        { name: "models/gemini-2.5-flash-image", ...generate },
        { name: "models/gemini-embedding-2" },
      ],
    });
    expect(models.map(({ id }) => id)).toEqual(["own/google/gemini-3.5-flash"]);
  });
});

describe("own key failures", () => {
  it.each([
    [{ status: 401, message: "bad" }, "own_key_rejected"],
    [{ status: 400, message: "API key not valid" }, "own_key_rejected"],
    [{ status: 429, code: "insufficient_quota" }, "own_key_funds"],
    [
      { status: 400, message: "Your credit balance is too low" },
      "own_key_funds",
    ],
    [{ status: 429, message: "slow down" }, "own_key_limit"],
    [{ status: 404, message: "no model" }, "own_key_model"],
    [{ status: 400, message: "prompt is too long" }, "own_key_too_long"],
    [{ status: 400, message: "bad field" }, "own_key_refused"],
    [{ status: 529, message: "overloaded" }, "own_key_unavailable"],
    [new TypeError("fetch failed"), "own_key_unavailable"],
  ])("maps %j", (error, code) => {
    expect(ownKeyFailure(error).code).toBe(code);
  });
});
