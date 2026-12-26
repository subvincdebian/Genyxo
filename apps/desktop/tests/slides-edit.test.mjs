import assert from "node:assert/strict";
import test from "node:test";
import { blankSlide, parseDeck, slideThemes } from "@genyxo/contracts/slides-core";
import {
  keepSlides,
  moveSlide,
  withLayout,
} from "../src/workspace/slide-edit.ts";
import { readStyles } from "../src/workspace/slide-styles.ts";

const text = (title) => ({ ...blankSlide("text"), title, body: "- a" });

test("a change of layout keeps the words", () => {
  const columns = { ...text("План"), layout: "columns", side: "- b" };
  assert.equal(withLayout(columns, "text").body, "- a\n\n- b");
  const blank = withLayout(columns, "blank");
  assert.equal(blank.title, "");
  assert.equal(blank.body, "## План\n\n- a\n\n- b");
  const image = { url: "https://example.com/a.png", alt: "" };
  assert.equal(withLayout({ ...text("x"), image }, "image").image, image);
  assert.equal(withLayout({ ...text("x"), image }, "text").image, null);
});

test("slides move and unknown places change nothing", () => {
  const slides = ["1", "2", "3"].map(text);
  const names = (list) => list.map((slide) => slide.title).join("");
  assert.equal(names(moveSlide(slides, 0, 2)), "231");
  assert.equal(names(moveSlide(slides, 2, 0)), "312");
  assert.equal(moveSlide(slides, 0, 9), slides);
});

test("unchanged slides stay the same objects while Genyxo writes", () => {
  const first = parseDeck("# Один\n\n---\n\n# Два\n\n- а");
  const next = keepSlides(
    first,
    parseDeck("# Один\n\n---\n\n# Два\n\n- а\n- б"),
  );
  assert.equal(next.slides[0], first.slides[0]);
  assert.notEqual(next.slides[1], first.slides[1]);
});

test("damaged saved styles are ignored", () => {
  const good = { name: "Мой", style: { ...slideThemes.sand } };
  assert.deepEqual(
    readStyles([
      good,
      { name: "", style: slideThemes.sand },
      { name: "x", style: { ...slideThemes.sand, ink: "url(x)" } },
      null,
    ]),
    [good],
  );
  assert.deepEqual(readStyles("x"), []);
});
