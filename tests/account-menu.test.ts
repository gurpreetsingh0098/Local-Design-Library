import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const template = read("views/index.html");
const client = read("client/app.ts");
const css = read("static/css/app.css");

const topbar = template.match(/<header class="topbar">([\s\S]*?)<\/header>/)?.[1] ?? "";
const utilities = topbar.match(/<div class="topbar-utilities"[\s\S]*?<\/div>/)?.[0] ?? "";
const sidebar = template.match(/<aside class="sidebar"[\s\S]*?<\/aside>/)?.[0] ?? "";

test("Settings and sign out are grouped in one shared header account popover", () => {
  assert.match(topbar, /class="topbar-account"/);
  assert.match(topbar, /data-account-trigger/);
  assert.match(topbar, /id="account-menu"[^>]*popover="auto"[^>]*data-account-popover/);
  assert.match(topbar, /Local workspace/);
  assert.match(topbar, /class="account-menu-item"[^>]*href="\/settings"/);
  assert.match(topbar, /class="account-logout-form[^"]*"[^>]*action="\/logout" method="post"/);
  assert.match(topbar, /name="_csrf" value="{{ csrf_token }}"/);
  assert.doesNotMatch(utilities, /logout-form|action="\/logout"/);
  assert.doesNotMatch(sidebar, /class="source-manage[^"]*"[^>]*href="\/settings"/);
});

test("the account popover reuses the shared anchored dropdown controller", () => {
  assert.match(client, /\[data-account-trigger\]/);
  assert.match(client, /data-account-popover/);
  assert.match(client, /showPopoverFromAnchor\(popover, accountTrigger\)/);
  assert.match(client, /data-account-trigger[\s\S]{0,500}aria-expanded/);
});

test("the account control and popover follow Folio's shared surface and touch contracts", () => {
  assert.match(css, /\.topbar-account[\s\S]{0,260}(?:44px|\.icon-button)/);
  assert.match(css, /\.account-popover:popover-open/);
  assert.match(css, /\.account-popover[\s\S]{0,500}--shadow-floating-surface/);
  assert.match(css, /\.account-menu-item[\s\S]{0,220}min-height:\s*44px/);
  assert.ok((css.match(/\.account-popover/g) ?? []).length >= 4, "the shared dropdown motion and reduced-motion selectors include the account popover");
});
