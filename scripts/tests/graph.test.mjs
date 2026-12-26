import test from "node:test";
import assert from "node:assert/strict";
import { indexSources } from "../code-index.mjs";
import { boundaries, checkPaths, cycles, impact, summary } from "../graph.mjs";

test("follows aliases, imported calls and HTTP consumers through a controller", () => {
  const controller = "apps/backend/src/tasks.controller.ts";
  const client = "apps/web/src/fsd/shared/tasks.ts";
  const page = "apps/web/app/page.tsx";
  const graph = indexSources(
    new Map([
      [controller, '@Controller("tasks") class Tasks { @Get(":id") get() {} }'],
      [
        client,
        "export function load(id:string) {return fetch(`/api/tasks/${id}`)}",
      ],
      [
        page,
        'import {load} from "@/shared/tasks"; export function Page(){return load("1")}',
      ],
    ]),
    [],
  );
  assert.equal(graph.api.length, 1);
  assert.equal(graph.api[0].handler, "Tasks.get");
  assert.ok(
    graph.calls.some(
      (c) => c.caller === "Page" && c.callee === "load" && c.to === client,
    ),
  );
  assert.deepEqual(impact(graph, controller).affected, [
    { file: client, depth: 1 },
    { file: page, depth: 2 },
  ]);
  assert.throws(() => impact(graph, "unknown"), /No indexed source/);
  assert.deepEqual(graph.unresolved, []);
  graph.dependencies = [{ from: "apps/foo", to: "apps/backend" }];
  assert.deepEqual(impact(graph, controller).dependentWorkspaces, ["apps/foo"]);
});

test("resolves TypeORM relationships, type cycles, Go routes and HTTP methods", () => {
  const graph = indexSources(
    new Map([
      [
        "apps/backend/src/a.ts",
        'import type {B} from "./b"; @Entity("items") class Item { @ManyToOne(()=>B) owner:B }',
      ],
      ["apps/backend/src/b.ts", 'export { Item } from "./a"'],
      ["apps/gw/cmd/main.go", 'mux.HandleFunc("POST /v1/messages", s.handle)'],
      [
        "packages/sdk/src/client.ts",
        'fetch("/v1/messages"); fetch("/v1/messages",{method:"POST"}); import("./missing");',
      ],
    ]),
    [],
  );
  assert.equal(graph.api.length, 1);
  assert.equal(graph.api[0].method, "POST");
  assert.equal(graph.tables[0].table, "items");
  assert.deepEqual(graph.relations, [
    { entity: "Item", field: "owner", type: "ManyToOne", target: "B" },
  ]);
  assert.equal(cycles(graph.imports).length, 1);
  assert.deepEqual(cycles(graph.imports.filter((e) => !e.typesOnly)), []);
  assert.equal(graph.unresolved[0].spec, "./missing");
});

test("rejects missing workspace dependencies, cycles, unsafe labels and ambiguous paths", () => {
  const edge = { from: "apps/web", to: "packages/ui" };
  const g = {
    imports: [{ from: "apps/web/app/page.ts", to: "packages/ui/src/index.ts" }],
    dependencies: [],
    unresolved: [],
  };
  assert.equal(boundaries(g).length, 1);
  g.dependencies.push(edge);
  assert.deepEqual(boundaries(g), []);
  g.dependencies.push({ from: edge.to, to: edge.from });
  assert.ok(boundaries(g).some((e) => e.includes("cycle")));
  assert.throws(() => checkPaths(["A/x.ts", "a/y.ts"]), /Case collision/);
  assert.throws(
    () => summary({ packages: [{ dir: "apps/x", name: 'bad"label' }] }),
    /Unsupported/,
  );
});

test("overview stays stable for line changes and detects changed edges at equal counts", () => {
  const graph = {
    ...indexSources(
      new Map([
        ["apps/web/app/a.ts", 'import "./b"'],
        ["apps/web/app/b.ts", "export {}"],
        ["apps/web/app/c.ts", "export {}"],
      ]),
      [],
    ),
    packages: [],
    dependencies: [],
    cycles: [],
    valueCycles: [],
  };
  const before = summary(graph);
  graph.imports[0].line++;
  assert.equal(summary(graph), before);
  graph.imports[0].to = "apps/web/app/c.ts";
  assert.notEqual(summary(graph), before);
});
