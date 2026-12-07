import assert from "node:assert/strict";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import sharp from "sharp";
import { createApp } from "../server.mjs";

const artifactsDirectory = process.env.WA_POC_ARTIFACTS || "artifacts/web-awesome-poc";
await mkdir(artifactsDirectory, { recursive: true });
const server = await new Promise((resolve, reject) => {
  const listeningServer = createApp().listen(0, "127.0.0.1", () => resolve(listeningServer));
  listeningServer.once("error", reject);
});
const address = server.address();
if (!address || typeof address === "string") throw new Error("POC server did not bind to a TCP port.");
const baseUrl = "http://127.0.0.1:" + address.port;
const browser = await chromium.launch({ headless: true });
const results = [];

async function record(name, action) {
  try {
    await action();
    results.push({ name, status: "passed" });
    process.stdout.write("PASS " + name + "\n");
  } catch (error) {
    results.push({ name, status: "failed", error: error instanceof Error ? error.message : String(error) });
    process.stderr.write("FAIL " + name + ": " + (error instanceof Error ? error.message : String(error)) + "\n");
  }
}

async function ready(page) {
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(15000);
  page.on("pageerror", (error) => process.stderr.write("BROWSER PAGE ERROR: " + error.message + "\\n"));
  page.on("console", (message) => {
    if (message.type() === "error") process.stderr.write("BROWSER CONSOLE ERROR: " + message.text() + "\\n");
  });
  page.on("requestfailed", (request) => process.stderr.write("BROWSER REQUEST FAILED: " + request.url() + " " + request.failure()?.errorText + "\\n"));
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  const missingElements = await page.evaluate(async () => {
    const tags = [
      "wa-button", "wa-input", "wa-dropdown", "wa-popover", "wa-dialog",
      "wa-progress-bar", "wa-toast", "wa-details", "wa-tab-group", "wa-animation",
    ];
    await Promise.race([
      Promise.all(tags.map((tag) => customElements.whenDefined(tag))),
      new Promise((resolve) => window.setTimeout(resolve, 10000)),
    ]);
    return tags.filter((tag) => !customElements.get(tag));
  });
  assert.deepEqual(missingElements, [], "Web Awesome elements did not register before the 10s deadline");
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await ready(page);

  await record("Nunjucks server markup upgrades Web Awesome custom elements", async () => {
    assert.ok(await page.locator("#nunjucks-surface wa-button").count() >= 8);
    assert.equal(await page.locator("#poc-input").evaluate((element) => element.localName), "wa-input");
    assert.equal(await page.locator("#poc-dialog").evaluate((element) => customElements.get(element.localName) !== undefined), true);
  });

  await record("Nunjucks-rendered button responds to interaction", async () => {
    await page.locator("#nunjucks-button").click();
    assert.equal(await page.locator("#nunjucks-clicks").textContent(), "1");
  });

  await record("React 19 island mounts and handles custom-element input properties/events", async () => {
    await page.locator("#react-button").click();
    assert.match(await page.locator("#react-button").textContent() || "", /React clicks: 1/);
    await page.getByRole("textbox", { name: "React island input" }).fill("React input works");
    assert.equal(await page.locator("#react-output").textContent(), "React input works");
  });

  await record("HTMX swaps a server fragment and upgrades its Web Components", async () => {
    await page.locator("#load-fragment").click();
    await page.locator("#htmx-button").waitFor({ state: "visible" });
    assert.equal(await page.locator("#htmx-button").evaluate((element) => customElements.get(element.localName) !== undefined), true);
    await page.locator("#htmx-button").click();
    assert.equal(await page.locator("#htmx-clicks").textContent(), "1");
  });

  await record("HTMX inserts a popover with its anchor in the same fragment swap", async () => {
    await page.locator("#load-fragment").click();
    await page.locator("#htmx-popover-anchor").waitFor({ state: "visible" });
    assert.equal(await page.locator("#htmx-popover").evaluate((element) => customElements.get(element.localName) !== undefined), true);
    await page.locator("#htmx-popover-anchor").click();
    await page.waitForFunction(() => document.querySelector("#htmx-popover").open, null, { timeout: 8000 });
    await page.getByRole("heading", { name: "3. HTMX fragment insertion" }).click();
    await page.waitForFunction(() => !document.querySelector("#htmx-popover").open, null, { timeout: 8000 });
  });

  await record("React 19 island mounts after an HTMX fragment swap", async () => {
    await page.locator("#htmx-react-island #react-button").click();
    assert.match(await page.locator("#htmx-react-island #react-button").textContent() || "", /React clicks: 1/);
    await page.getByRole("textbox", { name: "React island input" }).last().fill("HTMX React works");
    assert.equal(await page.locator("#htmx-react-island #react-output").textContent(), "HTMX React works");
  });

  await record("wa-input participates in native FormData and constraint validation", async () => {
    const initialValidity = await page.locator("#poc-form").evaluate((form) => form.checkValidity());
    assert.equal(initialValidity, false, "required wa-input should make the form invalid when empty");
    await page.getByRole("textbox", { name: "Display name" }).fill("Folio POC");
    const data = await page.locator("#poc-form").evaluate((form) => Object.fromEntries(new FormData(form).entries()));
    assert.equal(data.displayName, "Folio POC");
    assert.equal(data._csrf, "folio-poc-only-csrf-token");
  });

  await record("wa-button type=reset restores associated form controls to their initial state", async () => {
    const form = page.locator("#poc-form");
    const input = page.getByRole("textbox", { name: "Display name" });
    await form.evaluate((element) => {
      element.dataset.resetEvents = "0";
      element.addEventListener("reset", () => {
        element.dataset.resetEvents = String(Number(element.dataset.resetEvents || "0") + 1);
      }, { once: true });
    });

    try {
      await input.fill("Changed before reset");
      await page.locator("#form-reset").click();
      await page.waitForFunction(() => {
        const formElement = document.querySelector("#poc-form");
        const control = document.querySelector("#poc-input");
        return control.value === null && formElement.dataset.resetEvents === "1";
      });

      const state = await form.evaluate((element) => {
        const control = element.querySelector("#poc-input");
        return {
          value: control.value,
          formValue: new FormData(element).get("displayName"),
          valid: element.checkValidity(),
          resetEvents: Number(element.dataset.resetEvents),
        };
      });
      assert.deepEqual(
        state,
        { value: null, formValue: "", valid: false, resetEvents: 1 },
        "reset restores the nullable empty component value, submits an empty form value, and re-evaluates required validity",
      );
    } finally {
      // Keep the following HTMX-submit assertion independent if this reset assertion regresses.
      await input.fill("Folio POC");
    }
  });

  await record("wa-button inside a disabled fieldset is disabled and cannot activate", async () => {
    const state = await page.locator("#disabled-fieldset-button").evaluate((element) => ({
      disabled: element.disabled,
      matchesDisabled: element.matches(":disabled"),
    }));
    assert.deepEqual(state, { disabled: true, matchesDisabled: true });
    const activations = await page.locator("#disabled-fieldset-button").evaluate((element) => {
      let count = 0;
      element.addEventListener("click", () => { count += 1; });
      element.click();
      return count;
    });
    assert.equal(activations, 0, "disabled fieldset descendants cannot activate through HTMLElement.click()");
  });

  await record("HTMX submits form-associated wa-input through the fixture POST/CSRF contract", async () => {
    await page.locator("#form-submit").click();
    await page.locator("#posted-name").waitFor({ state: "visible" });
    assert.equal(await page.locator("#posted-name").textContent(), "Folio POC");
    assert.equal(await page.locator("#form-result-message").textContent(), "HTMX POST accepted.");
  });

  await record("wa-button default action semantics remain explicit", async () => {
    const submitType = await page.locator("#form-submit").evaluate((element) => element.type);
    assert.equal(submitType, "submit");
    const actionType = await page.locator("#nunjucks-button").evaluate((element) => element.type);
    assert.equal(actionType, "button");
  });

  await record("Popover anchor timing, one-open behavior and Escape dismissal", async () => {
    await page.locator("#popover-one-anchor").click();
    await page.waitForFunction(() => document.querySelector("#popover-one").open, null, { timeout: 8000 });
    await page.locator("#popover-two-anchor").click();
    await page.waitForFunction(() => document.querySelector("#popover-two").open, null, { timeout: 8000 });
    const state = await page.evaluate(() => ({
      first: document.querySelector("#popover-one").open,
      second: document.querySelector("#popover-two").open,
    }));
    assert.deepEqual(state, { first: false, second: true }, "opening the second popover should close the first");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#popover-two").open, null, { timeout: 8000 });
  });

  await record("Popover closes on outside pointer interaction", async () => {
    await page.locator("#popover-one-anchor").click();
    await page.waitForFunction(() => document.querySelector("#popover-one").open, null, { timeout: 8000 });
    await page.getByRole("heading", { name: "1. Nunjucks-rendered controls" }).click();
    await page.waitForFunction(() => !document.querySelector("#popover-one").open, null, { timeout: 8000 });
  });

  await record("Dropdown supports keyboard open and Escape dismissal", async () => {
    await page.locator("#dropdown-trigger").click();
    await page.getByRole("menuitem", { name: "Rename" }).waitFor({ state: "visible" });
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await page.getByRole("menuitem", { name: "Rename" }).waitFor({ state: "hidden" });
  });

  await record("Dialog contains an interactive project picker and restores focus on close", async () => {
    let focusState = { inside: false, chain: [] };
    let pickerWorkedInsideDialog = false;
    let closedByEscape = false;

    try {
      await page.evaluate(() => {
        window.__pocDialogAfterShow = false;
        document.querySelector("#poc-dialog").addEventListener("wa-after-show", () => {
          window.__pocDialogAfterShow = true;
        }, { once: true });
      });
      await page.locator("#dialog-open").click();
      await page.waitForFunction(() => window.__pocDialogAfterShow === true, null, { timeout: 8000 });

      focusState = await page.evaluate(() => {
        const dialog = document.querySelector("#poc-dialog");
        let active = document.activeElement;
        const chain = [];
        const visited = new Set();
        let inside = false;

        while (active && !visited.has(active)) {
          visited.add(active);
          chain.push({ tag: active.localName, id: active.id || "" });
          if (active === dialog || dialog.contains(active)) inside = true;

          let next = active.shadowRoot?.activeElement || null;
          if (!next) {
            const root = active.getRootNode();
            if (root instanceof ShadowRoot) next = root.host;
          }
          if (!next || visited.has(next)) break;
          active = next;
        }

        return { inside, chain };
      });

      await page.locator("#dialog-project-picker-trigger").click();
      const projectItem = page.getByRole("menuitem", { name: "Project Alpha" });
      await projectItem.waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await projectItem.waitFor({ state: "hidden" });
      pickerWorkedInsideDialog = await page.locator("#poc-dialog").evaluate((dialog) => dialog.open);

      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector("#poc-dialog").open, null, { timeout: 8000 });
      closedByEscape = true;
    } finally {
      await page.evaluate(() => {
        const dialog = document.querySelector("#poc-dialog");
        if (dialog.open) dialog.open = false;
      });
    }

    const restoredFocus = await page.evaluate(() => document.activeElement?.id || "");
    assert.equal(
      focusState.inside,
      true,
      "focus should enter the dialog after wa-after-show: " + JSON.stringify(focusState.chain),
    );
    assert.equal(pickerWorkedInsideDialog, true, "project picker should open and dismiss without closing its parent dialog");
    assert.equal(closedByEscape, true, "Escape should close the dialog after dismissing the picker");
    assert.equal(restoredFocus, "dialog-open", "focus should return to the invoker after closing");
  });

  await record("Tabs expose roles and auto-activate with arrow keys", async () => {
    const overview = page.getByRole("tab", { name: "Overview" });
    await overview.click();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector("#poc-tabs").active === "advanced", null, { timeout: 8000 });
    const activePanel = await page.locator("#poc-tabs").evaluate((element) => element.active);
    assert.equal(activePanel, "advanced");
  });

  await record("Progress exposes a named progressbar", async () => {
    await page.getByRole("progressbar", { name: "Indexing images" }).waitFor({ state: "visible" });
    assert.equal(await page.getByRole("progressbar", { name: "Indexing images" }).getAttribute("aria-label"), "Indexing images");
  });

  await record("Toast renders and Folio-style live region announces the message", async () => {
    await page.locator("#toast-trigger").click();
    const toastItem = page.locator("wa-toast-item").first();
    await toastItem.waitFor({ state: "visible" });
    await assertEventually(async () => assert.match(await toastItem.textContent() || "", /Fixture operation completed/));
    const announcer = page.locator("#toast-announcer");
    await assertEventually(async () => assert.equal(await announcer.textContent(), "Fixture operation completed"));
    assert.equal(await announcer.getAttribute("role"), "status");
    assert.equal(await announcer.getAttribute("aria-live"), "polite");
    await toastItem.waitFor({ state: "detached", timeout: 8000 });
  });

  await record("Light and dark Folio tokens keep form and button contrast accessible", async () => {
    await page.evaluate(() => {
      document.documentElement.classList.add("wa-light");
      document.documentElement.classList.remove("wa-dark");
    });

    const snapshot = async () => {
      const geometry = await page.locator("#poc-input").evaluate((host) => {
        const part = (name) => host.shadowRoot?.querySelector(`[part~="${name}"]`) ?? null;
        const input = part("input");
        const wrapper = part("input-wrapper");
        const label = part("form-control-label");
        const section = document.querySelector("#form-surface");
        const button = document.querySelector("#nunjucks-button");
        const buttonPart = button?.shadowRoot?.querySelector('[part~="button"]');

        if (!input || !wrapper || !label || !section || !buttonPart) {
          throw new Error("Expected Web Awesome input/button parts were not exposed");
        }

        const inputRect = input.getBoundingClientRect();
        const wrapperRect = wrapper.getBoundingClientRect();
        const absoluteRect = (rect) => ({
          left: rect.left + window.scrollX,
          top: rect.top + window.scrollY,
          width: rect.width,
          height: rect.height,
        });
        const inputStyle = getComputedStyle(input);
        const wrapperStyle = getComputedStyle(wrapper);
        const buttonStyle = getComputedStyle(buttonPart);
        const sectionBackground = getComputedStyle(section).backgroundColor;

        return {
          theme: document.documentElement.classList.contains("wa-dark") ? "dark" : "light",
          brandFill: getComputedStyle(document.documentElement).getPropertyValue("--wa-color-brand-fill-normal").trim(),
          inputText: inputStyle.color,
          inputPlaceholder: getComputedStyle(input, "::placeholder").color,
          inputBackgroundStyle: inputStyle.backgroundColor,
          inputColorScheme: inputStyle.colorScheme,
          inputAppearance: inputStyle.appearance,
          wrapperBackgroundStyle: wrapperStyle.backgroundColor,
          wrapperBorder: wrapperStyle.borderTopColor,
          inputRect: absoluteRect(inputRect),
          wrapperRect: absoluteRect(wrapperRect),
          devicePixelRatio: window.devicePixelRatio,
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          labelText: getComputedStyle(label).color,
          labelBackground: sectionBackground,
          buttonText: buttonStyle.color,
          buttonBackground: buttonStyle.backgroundColor,
        };
      });

      const png = await page.screenshot({ fullPage: true });
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const sampleAt = (rect) => {
        const x = Math.max(0, Math.min(info.width - 1,
          Math.round((rect.left + rect.width / 2) * geometry.devicePixelRatio)));
        const y = Math.max(0, Math.min(info.height - 1,
          Math.round((rect.top + rect.height / 2) * geometry.devicePixelRatio)));
        const offset = (y * info.width + x) * info.channels;
        return {
          x,
          y,
          rgb: [data[offset], data[offset + 1], data[offset + 2]],
        };
      };
      const inputPixel = sampleAt(geometry.inputRect);
      const wrapperPixel = sampleAt(geometry.wrapperRect);
      const rgb = inputPixel.rgb;

      return {
        ...geometry,
        screenshotSize: { width: info.width, height: info.height },
        sampledInputPixel: inputPixel,
        sampledWrapperPixel: wrapperPixel,
        inputBackground: "rgb(" + rgb.join(", ") + ")",
      };
    };
    const assertThemeContrast = (state) => {
      const checks = [
        ["input value", state.inputText, state.inputBackground, 4.5],
        ["input placeholder", state.inputPlaceholder, state.inputBackground, 4.5],
        ["field label", state.labelText, state.labelBackground, 4.5],
        ["button label", state.buttonText, state.buttonBackground, 4.5],
        ["input boundary", state.wrapperBorder, state.inputBackground, 3],
      ];

      process.stdout.write("CONTRAST SNAPSHOT " + JSON.stringify({
        theme: state.theme,
        sampledInputPixel: state.sampledInputPixel,
        sampledWrapperPixel: state.sampledWrapperPixel,
        inputRect: state.inputRect,
        wrapperRect: state.wrapperRect,
        screenshotSize: state.screenshotSize,
        inputBackground: state.inputBackground,
        inputBackgroundStyle: state.inputBackgroundStyle,
        inputColorScheme: state.inputColorScheme,
        inputAppearance: state.inputAppearance,
        wrapperBackgroundStyle: state.wrapperBackgroundStyle,
        inputText: state.inputText,
        inputPlaceholder: state.inputPlaceholder,
        wrapperBorder: state.wrapperBorder,
        buttonBackground: state.buttonBackground,
      }) + "\\n");

      for (const [label, foreground, background, minimum] of checks) {
        const ratio = contrastRatio(foreground, background);
        assert.ok(
          ratio >= minimum,
          state.theme + " " + label + " contrast was " + ratio.toFixed(2) + ":1 (minimum " + minimum + ":1); colors " + foreground + " / " + background,
        );
      }
    };

    const light = await snapshot();
    assert.equal(light.theme, "light");
    assert.notEqual(light.brandFill, "");
    assert.equal(light.inputBackground, "rgb(255, 255, 255)", "Light input pixels must match Folio's white surface");
    assert.deepEqual(light.sampledWrapperPixel.rgb, [255, 255, 255], "Light wrapper pixel must match Folio's white surface");
    assertThemeContrast(light);

    await page.locator("#theme-toggle").click();
    await page.waitForTimeout(300);
    const dark = await snapshot();
    assert.equal(dark.theme, "dark");
    assert.notEqual(dark.brandFill, light.brandFill);
    assert.equal(dark.inputBackground, "rgb(15, 16, 17)", "Dark input pixels must match Folio's graphite surface");
    assert.deepEqual(dark.sampledWrapperPixel.rgb, [15, 16, 17], "Dark wrapper pixel must match Folio's graphite surface");
    assertThemeContrast(dark);

    await page.locator("#theme-toggle").click();
    await page.waitForTimeout(300);
  });

  await record("CSS parts allow Folio-specific button geometry", async () => {
    const style = await page.locator("#nunjucks-button").evaluate((element) => {
      const internal = element.shadowRoot.querySelector('[part~="button"]');
      return internal ? getComputedStyle(internal).borderRadius : "";
    });
    assert.notEqual(style, "", "button exposes a styleable button part");
    assert.match(style, /10px|0.625rem/);
  });

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mobilePage = await mobileContext.newPage();
  await ready(mobilePage);
  await record("Project-card action meets the 44px coarse-pointer target", async () => {
    const size = await mobilePage.locator("#project-action").evaluate((element) => {
      const internal = element.shadowRoot.querySelector('[part~="button"]');
      const rect = internal.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    assert.ok(size.width >= 44, "project action width was " + size.width + "px");
    assert.ok(size.height >= 44, "project action height was " + size.height + "px");
    await mobilePage.locator(".project-card").screenshot({ path: artifactsDirectory + "/mobile-project-action.png" });
  });

  const reducedMotionPage = await browser.newPage({
    viewport: { width: 1000, height: 800 },
    reducedMotion: "reduce",
  });
  await ready(reducedMotionPage);
  await record("Reduced motion suppresses both entry and user-triggered exit animations", async () => {
    await reducedMotionPage.locator("#motion-exit-trigger").click();
    const state = await reducedMotionPage.evaluate(() => {
      const entry = document.querySelector("#poc-animation");
      const exit = document.querySelector("#poc-exit-animation");
      const entryTarget = entry?.querySelector("div");
      const exitTarget = exit?.querySelector("span");
      return {
        entryPlay: entry?.hasAttribute("play") ?? false,
        entryRunning: entryTarget?.getAnimations().some((animation) => animation.playState === "running") ?? false,
        exitPlay: exit?.hasAttribute("play") ?? false,
        exitRunning: exitTarget?.getAnimations().some((animation) => animation.playState === "running") ?? false,
      };
    });
    assert.deepEqual(state, {
      entryPlay: false,
      entryRunning: false,
      exitPlay: false,
      exitRunning: false,
    });
  });

  await record("Normal motion completes both the entry and user-triggered fade-out exit", async () => {
    const entry = page.locator("#poc-animation");
    await page.waitForFunction(() => {
      const element = document.querySelector("#poc-animation");
      return element?.hasAttribute("data-started") && element?.hasAttribute("data-finished");
    }, null, { timeout: 5000 });
    assert.equal(await entry.getAttribute("iterations"), "1");
    assert.equal(await entry.getAttribute("play"), null, "Entry play state clears after its single iteration");

    const exit = page.locator("#poc-exit-animation");
    assert.equal(await exit.getAttribute("name"), "fadeOut");
    await exit.evaluate((element) => {
      element.removeAttribute("data-started");
      element.removeAttribute("data-finished");
    });
    await page.locator("#motion-exit-trigger").click();
    await page.waitForFunction(() => {
      const element = document.querySelector("#poc-exit-animation");
      return element?.hasAttribute("data-started") && element?.hasAttribute("data-finished");
    }, null, { timeout: 5000 });
    assert.equal(await exit.getAttribute("play"), null, "Web Awesome removes play after the exit completes");
  });

  await record("POC assets are self-hosted and payload is measured", async () => {
    const assetDirectory = "poc/web-awesome/dist/assets";
    const filenames = await readdir(assetDirectory);
    const measured = [];
    for (const filename of filenames) {
      const file = assetDirectory + "/" + filename;
      const metadata = await stat(file);
      if (!metadata.isFile()) continue;
      const bytes = await readFile(file);
      measured.push({ file: filename, bytes: bytes.byteLength, gzipBytes: gzipSync(bytes).byteLength });
    }
    assert.ok(measured.some((asset) => asset.file.endsWith(".js")));
    assert.ok(measured.some((asset) => asset.file.endsWith(".css")));
    await writeFile(
      artifactsDirectory + "/bundle-report.json",
      JSON.stringify({ packageVersion: "3.15.0", assets: measured }, null, 2),
    );
  });

  await page.screenshot({ path: artifactsDirectory + "/desktop-light.png", fullPage: true });
  await page.locator("#theme-toggle").click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: artifactsDirectory + "/desktop-dark.png", fullPage: true });

  await context.close();
  await mobileContext.close();
  await reducedMotionPage.close();
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

const failed = results.filter((result) => result.status === "failed");
await writeFile(
  artifactsDirectory + "/results.json",
  JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results }, null, 2),
);
process.stdout.write("\nWeb Awesome POC: " + (results.length - failed.length) + "/" + results.length + " passed.\n");
if (failed.length > 0) process.exitCode = 1;

function parseCssRgb(value) {
  const match = value.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!match) throw new Error("Cannot measure contrast for computed color: " + value);
  return {
    channels: [Number(match[1]), Number(match[2]), Number(match[3])],
    alpha: match[4] === undefined ? 1 : Number(match[4]),
  };
}

function contrastRatio(foreground, background) {
  const backdrop = parseCssRgb(background);
  const foregroundColor = parseCssRgb(foreground);
  const channels = foregroundColor.channels.map((channel, index) =>
    channel * foregroundColor.alpha + backdrop.channels[index] * (1 - foregroundColor.alpha),
  );

  const luminance = (rgb) => {
    const linear = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };

  const first = luminance(channels);
  const second = luminance(backdrop.channels);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

async function assertEventually(assertion, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      await assertion();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw lastError ?? new Error("Expected state did not become true.");
}
