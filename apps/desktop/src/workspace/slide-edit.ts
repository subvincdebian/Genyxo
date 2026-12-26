import {
  slideBoxes,
  type Deck,
  type Slide,
  type SlideLayout,
} from "@genyxo/contracts/slides-core";

export function withLayout(slide: Slide, layout: SlideLayout): Slide {
  const boxes = slideBoxes[layout];
  return {
    ...slide,
    layout,
    title: boxes.title ? slide.title : "",
    body: [
      !boxes.title && slide.title.trim() ? `## ${slide.title}` : "",
      slide.body,
      boxes.side ? "" : slide.side,
    ]
      .filter((part) => part.trim())
      .join("\n\n"),
    side: boxes.side ? slide.side : "",
    image: boxes.image ? slide.image : null,
  };
}

export function moveSlide(
  slides: readonly Slide[],
  from: number,
  to: number,
): readonly Slide[] {
  if (from === to || !slides[from] || !slides[to]) return slides;
  const next = slides.filter((_, index) => index !== from);
  next.splice(to, 0, slides[from]);
  return next;
}

const same = (first: Slide, second: Slide | undefined) =>
  second !== undefined && JSON.stringify(first) === JSON.stringify(second);

export const keepSlides = (known: Deck, next: Deck): Deck => ({
  ...next,
  slides: next.slides.map((slide, index) => {
    const own = known.slides[index];
    return same(slide, own) ? own : slide;
  }),
});
