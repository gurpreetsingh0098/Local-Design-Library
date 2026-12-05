import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string): string => readFileSync(path.join(root, file), "utf8");
const readIfPresent = (file: string): string =>
  existsSync(path.join(root, file)) ? read(file) : "";

const server = read("server.ts");
const gallery = read("views/gallery.html");
const shell = read("views/index.html");
const pagination = readIfPresent("views/gallery-pagination.html");
const pageResponse = readIfPresent("views/gallery_page.html");
const controller = readIfPresent("client/gallery-pagination.ts");
const css = read("static/css/app.css");

test("gallery replaces incremental loading with bounded numbered pages", () => {
  assert.doesNotMatch(gallery, /Load more images|id="load-more"|hx-swap="beforeend"/);
  assert.match(gallery, /id="gallery-pagination-bar"/);
  assert.match(server, /const pageCount = Math\.ceil\(total \/ PAGE_SIZE\)/);
  assert.match(server, /buildGalleryPaginationItems\(currentPage, pageCount\)/);
  assert.match(server, /offset = Math\.min\(Math\.floor\(offset \/ PAGE_SIZE\) \* PAGE_SIZE/);
});

test("pagination requests carry applied filters without exposing them in clean links", () => {
  assert.match(server, /queryHref\("\/gallery", \{ \.\.\.cleanQuery, offset: pageOffset \|\| "" \}\)/);
  assert.match(server, /queryHref\("\/gallery", \{ \.\.\.baseQuery, offset: pageOffset \|\| "", pagination: "1" \}\)/);
  assert.match(server, /req\.query\.pagination === "1"/);
  assert.match(server, /render\("gallery_page\.html"/);
});

test("pagination fragment keeps the navigation shell stable while swapping links out of band", () => {
  assert.match(pagination, /<nav[^>]*id="gallery-pagination"[^>]*aria-label="Image result pages"/);
  assert.match(pagination, /id="gallery-pagination-links"[^>]*hx-swap-oob="outerHTML"/);
  assert.match(pagination, /aria-current="page"/);
  assert.match(pagination, /role="status"[^>]*aria-live="polite"/);
  assert.match(pageResponse, /gallery_items\.html/);
  assert.match(pageResponse, /gallery-pagination\.html/);
});

test("pagination controller uses interruptible Web Animations and restores gallery focus", () => {
  assert.match(controller, /indicator\.animate\(/);
  assert.match(controller, /htmx:oobAfterSwap/);
  assert.match(controller, /htmx:afterSwap/);
  assert.match(controller, /prefers-reduced-motion: reduce/);
  assert.match(controller, /scrollIntoView/);
  assert.doesNotMatch(controller, /\.style(?:\.|\s*\[)|style\.setProperty/);
  assert.match(shell, /gallery-pagination\.js\?v=20261206-1/);
});

test("pagination styling follows Folio tokens, keeps touch targets and suppresses spatial motion when requested", () => {
  assert.match(css, /\.gallery-pagination-bar/);
  assert.match(css, /\.gallery-pagination-indicator/);
  assert.match(css, /\.gallery-pagination-link/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)[\s\S]*?\.gallery-pagination/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.gallery-pagination/);
});
