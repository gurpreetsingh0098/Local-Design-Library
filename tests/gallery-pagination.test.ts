import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildGalleryPaginationItems } from "../src/catalog/gallery-pagination.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string): string => readFileSync(path.join(root, file), "utf8");
const readIfPresent = (file: string): string =>
  existsSync(path.join(root, file)) ? read(file) : "";

const server = read("server.ts");
const gallery = read("views/gallery.html");
const shell = read("views/index.html");
const pagination = readIfPresent("views/gallery-pagination.html");
const paginationLinks = readIfPresent("views/gallery-pagination-links.html");
const pageResponse = readIfPresent("views/gallery_page.html");
const controller = readIfPresent("client/gallery-pagination.ts");
const app = read("client/app.ts");
const css = read("static/css/app.css");

test("gallery replaces incremental loading with bounded numbered pages", () => {
  assert.doesNotMatch(gallery, /Load more images|id="load-more"|hx-swap="beforeend"/);
  assert.match(pagination, /id="gallery-pagination-bar"/);
  assert.match(server, /const pageCount = Math\.ceil\(total \/ PAGE_SIZE\)/);
  assert.match(server, /buildGalleryPaginationItems\(currentPage, pageCount\)/);
  assert.match(server, /offset = Math\.min\(Math\.floor\(offset \/ PAGE_SIZE\) \* PAGE_SIZE/);
});

test("page number is bookmarkable and filter values stay in HTMX requests only", () => {
  assert.match(server, /queryHref\("\/gallery", \{ \.\.\.cleanQuery, page \}\)/);
  assert.match(server, /queryHref\("\/gallery", \{ \.\.\.baseQuery, page, pagination: "1" \}\)/);
  assert.match(server, /req\.query\.page !== undefined/);
  assert.match(server, /galleryOffsetFromPage\(req\.query\.page\)/);
  assert.match(server, /req\.query\.pagination === "1"/);
  assert.match(server, /render\(['"]gallery_page\.html['"]/);
  assert.match(server, /detail_url: queryHref\('\/images\/' \+ row\.id, \{[\s\S]*?page: Math\.floor\(offset \/ PAGE_SIZE\) \+ 1/);
});

test("pagination fragment keeps the navigation shell stable while swapping links out of band", () => {
  assert.match(pagination, /<nav[^>]*id="gallery-pagination"[^>]*aria-label="Image result pages"/);
  assert.match(paginationLinks, /id="gallery-pagination-links"[^>]*hx-swap-oob="outerHTML"/);
  assert.match(paginationLinks, /aria-current="page"/);
  assert.match(pagination, /role="status"[^>]*aria-live="polite"/);
  assert.match(pageResponse, /gallery_items\.html/);
  assert.match(pageResponse, /gallery-pagination\.html/);
});

test("pagination controller uses interruptible Web Animations and restores gallery focus", () => {
  assert.match(controller, /indicator\.animate\(/);
  assert.match(controller, /htmx:oobAfterSwap/);
  assert.match(controller, /htmx:afterSwap/);
  assert.match(controller, /htmx:responseError/);
  assert.match(controller, /prefers-reduced-motion: reduce/);
  assert.match(controller, /scrollIntoView/);
  assert.match(controller, /if \(anchor\.dataset\.pageNumber\) setIndicatorPosition/);
  assert.match(app, /const nextResults = incomingResults\.cloneNode\(true\) as HTMLElement/);
  assert.match(app, /detail: \{ target: newGrid \}/);
  assert.doesNotMatch(controller, /\.style(?:\.|\s*\[)|style\.setProperty/);
  assert.match(shell, /gallery-pagination\.js\?v=20261206-1/);
});

test("pagination uses Folio's neutral pill capsule with circular page and direction controls", () => {
  assert.match(css, /\.gallery-pagination-bar/);
  assert.match(css, /\.gallery-pagination\s*\{[^}]*padding:\s*4px;[^}]*border:\s*1px solid var\(--line\);[^}]*border-radius:\s*999px;[^}]*background:\s*var\(--canvas\);/s);
  assert.match(css, /\.gallery-pagination-link,\s*\.gallery-pagination-direction\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px;[^}]*border-radius:\s*50%;/s);
  assert.match(css, /\.gallery-pagination-indicator\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px;[^}]*border-radius:\s*50%;/s);
  assert.match(css, /\.gallery-pagination-indicator\s*\{[^}]*top:\s*-1px;[^}]*left:\s*-1px;/s);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)[\s\S]*?\.gallery-pagination-link,\s*\.gallery-pagination-direction\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)[\s\S]*?\.gallery-pagination-indicator\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.gallery-pagination/);
  assert.equal((paginationLinks.match(/gallery-pagination-direction-label visually-hidden/g) ?? []).length, 4);
  assert.match(paginationLinks, /aria-label="Previous page"/);
  assert.match(paginationLinks, /aria-label="Next page"/);
  assert.match(paginationLinks, /aria-disabled="true"/);
  assert.doesNotMatch(css, /\.gallery-pagination-direction-label\s*\{\s*display:\s*none/);
});

test("page windows retain the first and last page with bounded neighbours", () => {
  assert.deepEqual(buildGalleryPaginationItems(1, 8), [
    { kind: "page", page: 1, current: true },
    { kind: "page", page: 2, current: false },
    { kind: "page", page: 3, current: false },
    { kind: "page", page: 4, current: false },
    { kind: "ellipsis", key: "ellipsis-5-7" },
    { kind: "page", page: 8, current: false },
  ]);
  assert.deepEqual(buildGalleryPaginationItems(5, 8), [
    { kind: "page", page: 1, current: false },
    { kind: "ellipsis", key: "ellipsis-2-3" },
    { kind: "page", page: 4, current: false },
    { kind: "page", page: 5, current: true },
    { kind: "page", page: 6, current: false },
    { kind: "page", page: 7, current: false },
    { kind: "page", page: 8, current: false },
  ]);
});

test("small page counts show every page and do not create redundant pagination", () => {
  assert.deepEqual(buildGalleryPaginationItems(2, 4), [
    { kind: "page", page: 1, current: false },
    { kind: "page", page: 2, current: true },
    { kind: "page", page: 3, current: false },
    { kind: "page", page: 4, current: false },
  ]);
  assert.deepEqual(buildGalleryPaginationItems(1, 1), []);
  assert.deepEqual(buildGalleryPaginationItems(1, 0), []);
});

test("page-window helper clamps invalid page inputs to a valid page", () => {
  assert.deepEqual(buildGalleryPaginationItems(99, 7).filter((item) => item.kind === "page" && item.current), [
    { kind: "page", page: 7, current: true },
  ]);
  assert.deepEqual(buildGalleryPaginationItems(Number.NaN, 3).filter((item) => item.kind === "page" && item.current), [
    { kind: "page", page: 1, current: true },
  ]);
});
