import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { chromium } from 'playwright';

export async function captureCrossSurfaceVisualEvidence(
  baseUrl: string,
  galleryImageId: string,
  projectId: string,
  suggestionImageId: string,
  evidenceDirectory: string,
): Promise<void> {
  await fs.mkdir(evidenceDirectory, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const screenshots: string[] = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    for (const theme of ['light', 'dark'] as const) {
      const surfaces = [
        {
          name: 'gallery',
          route: '/',
          selector: '.image-tile[data-image-id="' + galleryImageId + '"]',
        },
        {
          name: 'project-collection',
          route: '/projects/' + projectId,
          selector: '.project-image-card[data-image-id="' + galleryImageId + '"]',
        },
        {
          name: 'project-suggestions',
          route: '/projects/' + projectId,
          selector: '.project-suggestion-card[data-image-id="' + suggestionImageId + '"]',
        },
      ];
      for (const surface of surfaces) {
        await page.goto(baseUrl + surface.route, { waitUntil: 'load' });
        await page.evaluate(async (selectedTheme) => {
          document.documentElement.dataset.theme = selectedTheme;
          await document.fonts.ready;
        }, theme);
        const card = page.locator(surface.selector);
        await card.waitFor({ state: 'visible' });
        await card.scrollIntoViewIfNeeded();
        const image = card.locator('img').first();
        await image.evaluate(async (element) => {
          const target = element as HTMLImageElement;
          if (!target.complete) {
            await new Promise<void>((resolve) => {
              target.addEventListener('load', () => resolve(), { once: true });
              target.addEventListener('error', () => resolve(), { once: true });
            });
          }
          if (target.complete && target.naturalWidth > 0) await target.decode().catch(() => undefined);
        });
        const imageDimensions = await image.evaluate((element) => {
          const target = element as HTMLImageElement;
          return { width: target.naturalWidth, height: target.naturalHeight };
        });
        assert.ok(imageDimensions.width > 0 && imageDimensions.height > 0,
          surface.name + ' ' + theme + ' evidence image failed to load: ' + surface.selector);
        try {
          await page.waitForFunction((selector) => {
            const card = document.querySelector<HTMLElement>(selector);
            const target = card?.querySelector<HTMLImageElement>('img');
            return target?.dataset.imageRevealState === 'shown' || target?.dataset.imageRevealState === 'fallback';
          }, surface.selector, { timeout: 8000 });
        } catch (error) {
          const diagnostic = await image.evaluate((element) => {
            const target = element as HTMLImageElement;
            const style = getComputedStyle(target);
            const bounds = target.getBoundingClientRect();
            return {
              state: target.dataset.imageRevealState ?? null,
              imageId: target.dataset.imageRevealId ?? null,
              complete: target.complete,
              naturalWidth: target.naturalWidth,
              naturalHeight: target.naturalHeight,
              currentSrc: target.currentSrc,
              loading: target.loading,
              fetchPriority: target.fetchPriority,
              opacity: style.opacity,
              filter: style.filter,
              animationName: style.animationName,
              reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
              observerSupported: typeof IntersectionObserver === 'function',
              top: bounds.top,
              bottom: bounds.bottom,
              viewportHeight: window.innerHeight,
              scrollY: window.scrollY,
            };
          });
          assert.fail(`Visual evidence reveal did not settle for ${surface.name}/${theme}: ${JSON.stringify(diagnostic)}; ${String(error)}`);
        }
        await card.hover();
        await page.waitForFunction((selector) => {
          const target = document.querySelector<HTMLElement>(selector);
          const actions = target?.querySelector<HTMLElement>('.gallery-card-actions');
          return Boolean(actions && Number.parseFloat(getComputedStyle(actions).opacity) >= 0.99);
        }, surface.selector);
        const fileName = surface.name + '-' + theme + '.png';
        await card.screenshot({
          path: path.join(evidenceDirectory, fileName),
          animations: 'disabled',
          caret: 'hide',
          scale: 'css',
        });
        screenshots.push(fileName);
      }

      await page.goto(baseUrl + '/', { waitUntil: 'load' });
      await page.evaluate(async (selectedTheme) => {
        document.documentElement.dataset.theme = selectedTheme;
        await document.fonts.ready;
      }, theme);
      const rail = page.locator('.gallery-category-rail');
      await rail.waitFor({ state: 'visible' });
      await rail.evaluate((element) => {
        const track = element.querySelector<HTMLElement>('.gallery-category-track');
        const source = track?.querySelector<HTMLAnchorElement>('.gallery-category-chip');
        if (!track || !source) throw new Error('Category rail needs a source chip for visual evidence');
        for (let index = 0; index < 12; index += 1) {
          const clone = source.cloneNode(true) as HTMLAnchorElement;
          const label = 'Visual evidence category ' + (index + 1);
          clone.classList.remove('is-active');
          clone.removeAttribute('aria-current');
          clone.href = '#visual-evidence-category-' + index;
          clone.title = label;
          clone.setAttribute('aria-label', label);
          const text = clone.querySelector<HTMLElement>('.gallery-category-label');
          if (!text) throw new Error('Category chip needs a visible label element');
          text.textContent = label;
          track.append(clone);
        }
      });
      await page.waitForFunction(() =>
        document.querySelector<HTMLElement>('.gallery-category-rail')?.dataset.canScrollEnd === 'true',
      );
      await rail.hover();
      const railScroll = rail.locator('.gallery-category-scroll');
      const maximumScroll = await railScroll.evaluate((element) => {
        const scroll = element as HTMLElement;
        return scroll.scrollWidth - scroll.clientWidth;
      });
      assert.ok(maximumScroll > 0, 'category rail visual fixture must overflow');
      const railStates = [
        { name: 'start', position: 0, canStart: 'false', canEnd: 'true', leading: false, trailing: true },
        { name: 'middle', position: Math.round(maximumScroll / 2), canStart: 'true', canEnd: 'true', leading: true, trailing: true },
        { name: 'end', position: maximumScroll, canStart: 'true', canEnd: 'false', leading: true, trailing: false },
      ];
      for (const state of railStates) {
        await railScroll.evaluate((element, position) => {
          const scroll = element as HTMLElement;
          scroll.scrollLeft = position as number;
          scroll.dispatchEvent(new Event('scroll'));
        }, state.position);
        await page.waitForFunction((expected) => {
          const element = document.querySelector<HTMLElement>('.gallery-category-rail');
          if (!element) return false;
          const leading = Number.parseFloat(getComputedStyle(element, '::before').opacity);
          const trailing = Number.parseFloat(getComputedStyle(element, '::after').opacity);
          const leftArrow = element.querySelector<HTMLButtonElement>('[data-category-scroll="left"]');
          const rightArrow = element.querySelector<HTMLButtonElement>('[data-category-scroll="right"]');
          const leadingReady = expected.leading ? leading >= 0.99 : leading <= 0.01;
          const trailingReady = expected.trailing ? trailing >= 0.99 : trailing <= 0.01;
          const leftReady = expected.canStart === 'true'
            ? Boolean(leftArrow && !leftArrow.disabled && Number.parseFloat(getComputedStyle(leftArrow).opacity) >= 0.99)
            : Boolean(leftArrow?.disabled);
          const rightReady = expected.canEnd === 'true'
            ? Boolean(rightArrow && !rightArrow.disabled && Number.parseFloat(getComputedStyle(rightArrow).opacity) >= 0.99)
            : Boolean(rightArrow?.disabled);
          return element.dataset.canScrollStart === expected.canStart &&
            element.dataset.canScrollEnd === expected.canEnd &&
            leadingReady && trailingReady && leftReady && rightReady;
        }, state);
        const fileName = 'category-rail-' + state.name + '-' + theme + '.png';
        await rail.screenshot({
          path: path.join(evidenceDirectory, fileName),
          animations: 'disabled',
          caret: 'hide',
          scale: 'css',
        });
        screenshots.push(fileName);
      }
    }
  } finally {
    await browser.close();
  }
  assert.equal(screenshots.length, 12, 'six image-card and six category-rail captures must cover both themes');
  await fs.writeFile(
    path.join(evidenceDirectory, 'README.txt'),
    [
      'Folio gallery and category-rail visual evidence',
      'Desktop viewport: 1440 × 900 CSS pixels; device scale factor: 1',
      'Themes: light and dark',
      'Card surfaces: Gallery, Project Collection, project suggestions; thumbnails are captured after the 320ms blur/fade reveal and layered hover elevation settle.',
      'Reveal is decoded-image gated, near-viewport only, one-time per stable image identity, and staggered left-to-right in bounded visual rows (120ms maximum).',
      'Category rail: start, middle and end overflow states in both themes, with aligned arrow controls and edge veils visible.',
      'Rail captures use a deterministic local-only overflow fixture; cloned categories are not persisted or sent to the server.',
      'Touch arrow size and swipe behavior are verified by the Chromium runtime assertions at 390 × 844; these screenshots are desktop captures.',
      'These CI captures support visual comparison; they do not constitute owner visual, physical-touch, keyboard-only or screen-reader acceptance.',
      '',
      ...screenshots,
    ].join('\n'),
    'utf8',
  );
}
