import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { test } from "node:test";
import {
  calculateThumbnailRevealStagger,
  settleThumbnailRevealForSharedTransition,
} from "../client/image-reveal.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("settling a thumbnail for inspector marks its stable image identity as seen", () => {
  const source = read("client/image-reveal.ts");
  assert.match(source, /if \(imageId\) seenImageIds\.add\(imageId\)/);
});

test("inspector shared transition settles a pending or revealing thumbnail exactly once", () => {
  for (const state of ["pending", "revealing"] as const) {
    const dataset = {
      imageRevealId: "shared-image-42",
      imageRevealState: state,
      imageRevealStagger: "4",
    } as DOMStringMap;
    const image = { dataset } as HTMLImageElement;

    settleThumbnailRevealForSharedTransition(image);

    assert.equal(dataset.imageRevealState, "shown");
    assert.equal("imageRevealStagger" in dataset, false);
  }

  const alreadyShown = { dataset: { imageRevealState: "shown" } as DOMStringMap } as HTMLImageElement;
  const fallback = { dataset: { imageRevealState: "fallback" } as DOMStringMap } as HTMLImageElement;
  settleThumbnailRevealForSharedTransition(alreadyShown);
  settleThumbnailRevealForSharedTransition(fallback);
  assert.equal(alreadyShown.dataset.imageRevealState, "shown");
  assert.equal(fallback.dataset.imageRevealState, "fallback");
});

test("thumbnail reveal stagger follows visual row order and resets between rows", () => {
  const delays = calculateThumbnailRevealStagger([
    { top: 1, left: 220 },
    { top: 0, left: 10 },
    { top: 2, left: 110 },
    { top: 42, left: 10 },
    { top: 43, left: 210 },
  ]);
  assert.deepEqual(delays, [48, 0, 24, 0, 24]);
});

test("thumbnail reveal stagger is capped per visual row rather than by global gallery index", () => {
  const positions = Array.from({ length: 14 }, (_, index) => ({ top: 10, left: index * 100 }));
  const delays = calculateThumbnailRevealStagger(positions);
  assert.deepEqual(delays.slice(0, 6), [0, 24, 48, 72, 96, 120]);
  assert.ok(delays.slice(6).every((delay) => delay === 120));
  assert.equal(Math.max(...delays), 120);
});

test("shared thumbnail reveal is progressively enhanced with one bounded observer", () => {
  const source = read("client/image-reveal.ts");
  const css = read("static/css/app.css");
  const macro = read("views/macros/image-card.html");
  const app = read("client/app.ts");

  assert.equal((source.match(/new IntersectionObserver\(/g) ?? []).length, 1);
  assert.match(source, /rootMargin:\s*"180px 0px"/);
  assert.match(source, /image\.decode\(\)/);
  assert.match(source, /addEventListener\("error"/);
  assert.match(source, /setTimeout\(\(\) => settleImage\(image, "fallback"\)/);
  assert.match(source, /seenImageIds\.has\(imageId\)/);
  assert.match(source, /prefersReducedMotion\(\)/);
  assert.doesNotMatch(source, /\.style\./);
  assert.match(macro, /data-image-reveal-id="{{ image.id }}"/);
  assert.match(css, /data-image-reveal-state="pending"/);
  assert.match(css, /@keyframes thumbnail-image-reveal/);
  assert.match(css, /prefers-reduced-motion:\s*no-preference/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(app, /setupThumbnailImageReveal\(sourceRoot\)/);
  assert.match(app, /setupThumbnailImageReveal\(document\)/);
});

test("thumbnail reveal is armed before first paint and preserves visible fallbacks", () => {
  const source = read("client/image-reveal.ts");
  const bootstrap = read("client/image-reveal-bootstrap.ts");
  const macro = read("views/macros/image-card.html");
  const index = read("views/index.html");
  const css = read("static/css/app.css");

  assert.match(macro, /data-image-reveal-state="pending"/,
    "the server sends the pending reveal state with the thumbnail markup");
  const bootstrapIndex = index.indexOf("/static/js/image-reveal-bootstrap.js");
  const stylesheetIndex = index.indexOf("/static/css/app.css");
  assert.ok(bootstrapIndex >= 0 && bootstrapIndex < stylesheetIndex,
    "the classic reveal bootstrap runs before the stylesheet can paint the thumbnail");

  assert.match(bootstrap, /typeof window\.IntersectionObserver === "function"/);
  assert.match(bootstrap, /prefers-reduced-motion:\s*reduce/);
  assert.match(bootstrap, /dataset\.thumbnailReveal = "pending"/);
  assert.match(bootstrap, /DOMContentLoaded/);
  assert.match(bootstrap, /data-image-reveal-state="pending"/);
  assert.match(source, /dataset\.thumbnailReveal === "pending"/);
  assert.match(source, /dataset\.thumbnailReveal = "ready"/);
  assert.match(source, /observedImages/);
  assert.match(css, /html\[data-thumbnail-reveal="pending"\][\s\S]*?\.image-frame img\[data-image-reveal-state="pending"\]\s*\{\s*opacity:\s*0;/);
  assert.match(css, /html\[data-thumbnail-reveal="ready"\][\s\S]*?\.image-frame img\[data-image-reveal-state="pending"\]\s*\{\s*opacity:\s*0;/);
  assert.doesNotMatch(css, /(^|\n)\s*\.image-frame img\[data-image-reveal-state="pending"\]\s*\{\s*opacity:\s*0;/,
    "pending images stay visible unless the early bootstrap opted the page into reveal");
});
