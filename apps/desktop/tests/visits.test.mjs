import assert from "node:assert/strict";
import test from "node:test";

import { change, firstVisit, visit } from "../src/workspace/visits.ts";

const chat = { page: "chat", key: "a" };
const task = { page: "code", task: "code-a" };
const projects = { page: "projects" };
const now = ({ list, index }) => list[index];

test("a page keeps the mode it was opened in", () => {
  let visits = visit(firstVisit(chat), projects);
  assert.equal(now(visits).code, false);
  visits = visit(visit(visits, task), projects);
  assert.equal(now(visits).code, true);
  visits = visit(visits, chat);
  assert.equal(now(visits).code, false);
  assert.equal(now({ ...visits, index: visits.index - 1 }).code, true);
  assert.equal(now({ ...visits, index: 1 }).code, false);
});

test("the mode can change on the same page and survives a long walk", () => {
  let visits = visit(visit(firstVisit(chat), task), projects);
  visits = visit(visits, projects, { code: false });
  assert.deepEqual(now(visits), { view: projects, code: false });
  visits = visit(firstVisit(task), projects);
  for (let step = 0; step < 120; step += 1)
    visits = visit(visits, { page: step % 2 ? "library" : "projects" });
  assert.equal(now(visits).code, true);
  assert.equal(visits.list.length, 50);
  assert.equal(visits.index, 49);
});

test("replacing keeps the way back and forward", () => {
  let visits = visit(visit(firstVisit(chat), projects), task);
  visits = visit(
    { ...visits, index: 1 },
    { page: "library" },
    { replace: true },
  );
  assert.deepEqual(
    visits.list.map(({ view }) => view.page),
    ["chat", "library", "code"],
  );
  assert.equal(visits.index, 1);
});

test("a deleted chat leaves no empty steps", () => {
  const other = { page: "chat", key: "b" };
  let visits = firstVisit(projects);
  for (const view of [chat, projects, other]) visits = visit(visits, view);
  const drop = (key) => (view) => (view.key === key ? null : view);
  const fresh = () => ({ page: "chat", key: "new" });
  assert.deepEqual(change(visits, drop("a"), fresh), {
    list: [
      { view: projects, code: false },
      { view: other, code: false },
    ],
    index: 1,
  });
  const open = change(visits, drop("b"), fresh);
  assert.deepEqual(now(open).view, fresh());
  assert.equal(open.list.length, 4);
});
