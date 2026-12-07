import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const macro = read("views/macros/image-card.html");
const gallery = read("views/gallery_items.html");
const projects = read("views/projects.html");
const css = read("static/css/app.css");

test("Gallery, Project Collection and suggestions share one image-card presentation macro", () => {
  assert.match(macro, /class="image-link"/);
  assert.match(macro, /class="image-frame"/);
  assert.match(macro, /class="image-category" data-slot="badge"/);
  assert.match(macro, /class="gallery-card-actions"/);
  assert.ok(macro.includes("{{ caller() }}"));
  assert.equal((gallery.match(/image_cards\.image_card\(/g) ?? []).length, 1);
  assert.equal((projects.match(/image_cards\.image_card\(/g) ?? []).length, 2);
  assert.doesNotMatch(projects, /class="project-image-copy"|class="project-image-frame"|class="image-type"/);
});

test("shared image media and context actions remain separate and preserve intrinsic sizing", () => {
  const linkStart = macro.indexOf('<a class="image-link"');
  const linkEnd = macro.indexOf("</a>", linkStart);
  const actionGroupStart = macro.indexOf('<div class="gallery-card-actions"');

  assert.ok(linkStart >= 0 && linkEnd > linkStart, "the image/inspect link should be present");
  assert.ok(actionGroupStart > linkEnd, "context actions should be siblings, not nested in the inspect link");
  const inspectContent = macro.slice(macro.indexOf(">", linkStart) + 1, linkEnd);
  assert.doesNotMatch(inspectContent, /<(?:a|button|form|input|select|textarea)\b/i);

  assert.match(macro, /width="{{ image.width }}" height="{{ image.height }}"/);
  assert.match(macro, /loading="eager" fetchpriority="high"/);
  assert.match(macro, /loading="lazy"/);
  assert.match(macro, /data-image-reveal-id="{{ image.id }}"/);
  assert.match(projects, /image_cards\\.image_card\\(image, image\\.detail_url, image\\.detail_url, loop\\.first\\)/);
  assert.match(projects, /loop\\.first and not project_images\\.length/);
});

test("Gallery keeps Add and Open original as independent actions", () => {
  assert.match(gallery, /data-gallery-add-to-project/);
  assert.match(gallery, /data-project-picker-trigger/);
  assert.match(gallery, /data-gallery-open-original/);
  assert.match(gallery, /href="{{ image.file_url }}"/);
  assert.match(gallery, /aria-label="Add {{ image.file_name }} to a project"/);
});

test("Project Collection preserves the outer reorder article and Remove route", () => {
  assert.match(projects, /class="image-tile project-image-card" data-project-image-card data-image-id="{{ image.id }}"/);
  assert.match(projects, /tabindex="0" aria-describedby="project-image-reorder-help"/);
  assert.match(projects, /data-reorder-url="\/projects\/{{ project.id }}\/reorder-images"/);
  assert.match(projects, /action="\/projects\/{{ project.id }}\/images\/{{ image.id }}\/remove"/);
  assert.match(projects, /name="_csrf" value="{{ csrf_token }}"/);
  assert.match(projects, /gallery-card-action project-image-remove/);
});

test("Project suggestions preserve the Add route and archived-project guard", () => {
  assert.match(projects, /class="image-tile project-suggestion-card" data-image-id="{{ image.id }}"/);
  assert.match(projects, /action="\/projects\/add-image"/);
  assert.match(projects, /name="project_id" value="{{ project.id }}"/);
  assert.match(projects, /name="image_id" value="{{ image.id }}"/);
  assert.match(projects, /gallery-card-action project-suggestion-add/);
  assert.ok(projects.includes("{% if not project.is_archived %}"));
});

test("Project card actions use the shared overlay and focus geometry", () => {
  assert.match(css, /\.gallery-card-action\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px/s);
  assert.match(css, /\.project-image-card:focus-within \.gallery-card-actions/);
  assert.match(css, /\.project-suggestion-card:focus-within \.gallery-card-actions/);
});
