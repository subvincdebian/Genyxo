import assert from "node:assert/strict";
import test from "node:test";
import {
  makeItem,
  parseCanvas,
} from "../../../packages/contracts/src/canvas-core.ts";
import {
  aligned,
  copies,
  fitView,
  fromWorld,
  reorder,
  resized,
  snap,
  toWorld,
  without,
  zoomAt,
} from "../src/workspace/canvas-edit.ts";

const box = (id, x, y, w = 100, h = 50) => makeItem("box", { id, x, y, w, h });
const link = makeItem("arrow", { id: "l", from: "a", to: "b" });
const items = [box("a", 0, 0), box("b", 300, 40), link];

test("zoom keeps the point under the pointer in place", () => {
  const view = { x: 20, y: 30, zoom: 1 };
  const next = zoomAt(view, { x: 200, y: 100 }, 2);
  const world = ({ x, y, zoom }) => [(200 - x) / zoom, (100 - y) / zoom];
  assert.deepEqual(world(next), world(view));
  assert.equal(zoomAt(view, { x: 0, y: 0 }, 99).zoom, 6);
});

test("everything fits into the window", () => {
  const { x, y, zoom } = fitView({ x: -500, y: 0, w: 2_000, h: 400 }, 600, 500);
  assert.ok(-500 * zoom + x >= 0 && 1_500 * zoom + x <= 600);
  assert.ok(y >= 0 && 400 * zoom + y <= 500);
});

test("an item sticks to the lines of its neighbours", () => {
  const near = snap({ x: 297, y: 200, w: 60, h: 20 }, [items[1]], 6);
  assert.equal(near.dx, 3);
  assert.equal(near.dy, 0);
  assert.equal(near.guides[0].at, 300);
  assert.deepEqual(
    snap({ x: 150, y: 200, w: 60, h: 20 }, [items[1]], 6).guides,
    [],
  );
});

test("resizing holds the opposite corner and the proportions", () => {
  assert.deepEqual(resized(items[1], "nw", 20, 10, false), {
    x: 320,
    y: 50,
    w: 80,
    h: 40,
  });
  assert.deepEqual(resized(items[0], "se", 100, 0, true), {
    x: 0,
    y: 0,
    w: 200,
    h: 100,
  });
  assert.equal(resized(items[0], "w", 500, 0, false).w, 16);
});

test("deleting an item takes its arrows, copying keeps them linked", () => {
  assert.deepEqual(
    without(items, new Set(["b"])).map(({ id }) => id),
    ["a"],
  );
  const made = copies(items, items, 24);
  const [a, b, arrow] = made.items.slice(3);
  assert.deepEqual([arrow.from, arrow.to], [a.id, b.id]);
  assert.equal(a.x, 24);
  assert.equal(new Set(made.items.map(({ id }) => id)).size, 6);
  assert.equal(copies(items, [link], 24).ids.length, 0);
});

test("items line up and change their order", () => {
  const chosen = new Set(["a", "b"]);
  assert.deepEqual(
    aligned(items, chosen, "bottom").map(({ y }) => y),
    [40, 40, 0],
  );
  assert.deepEqual(
    reorder(items, new Set(["a"]), true).map(({ id }) => id),
    ["b", "l", "a"],
  );
});

test("an item dropped on another page belongs to it", () => {
  const design = parseCanvas(
    "%% page 200x200\nbox a x=10 y=10 w=50 h=50\n%% page 300x300\nbox b x=5 y=5 w=20 h=20",
    "design",
  );
  const world = toWorld(design);
  assert.equal(world[1].x, 200 + 96 + 5);
  const dropped = fromWorld(design, { ...world[0], x: 340 });
  assert.deepEqual([dropped.page, dropped.x], [1, 340 - 296]);
  assert.deepEqual(
    world.map((item) => fromWorld(design, item)),
    design.items,
  );
});
