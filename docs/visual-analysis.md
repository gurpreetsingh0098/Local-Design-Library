# Visual analysis

Folio computes image palettes in a bounded background worker. Gallery and inspector requests never decode source images to build palette data.

## Derived data

`image_visual_analysis` stores one analysis state per indexed image. The source modification timestamp, source size, and analysis version identify whether the stored result is current. `image_palette_colors` stores up to five representative colours per image, with their sRGB HEX value, OKLab coordinates, coverage in basis points, and a coarse 12-bit OKLab bucket.

Both tables reference `images` with cascading deletes. The source files remain read-only; palette data is stored only in MariaDB.

## Sampling and palette extraction

The worker uses the existing safe format registry and image decoders. It respects source path containment, symbolic-link checks, SVG safety validation, input-byte limits, and the 50-megapixel decode ceiling. It applies EXIF rotation, reads the first frame/page, resizes to fit within 96 × 96 pixels, and preserves alpha.

Fully transparent pixels are ignored. Partially transparent pixels contribute proportionally to their alpha. Pixels are converted from sRGB to OKLab, grouped into deterministic perceptual bins, and clustered into up to five representative colours. The palette is ranked by pixel coverage.

The OKLab bucket is only a coarse lookup accelerator. A later colour search must still compare exact OKLab distance against the user's tolerance.

## Worker lifecycle

The worker processes a small batch (five images by default; configurable with `VISUAL_ANALYSIS_BATCH_SIZE`) while holding a MariaDB named lock. It selects images with missing, stale, pending, or expired-running analysis. An image is considered current only when its source size, modification timestamp, and analysis version match the indexed row.

Failed images keep a safe, user-readable error rather than raw filesystem details. Failed items are retried after 24 hours; abandoned running items are eligible again after 15 minutes. Images deleted from the catalog automatically lose their analysis and palette rows.

The local app runs indexing and visual analysis as background work after startup. The shared-hosting `scripts/index-batch.js` cron entry processes one image-index batch and one visual-analysis batch per invocation.
