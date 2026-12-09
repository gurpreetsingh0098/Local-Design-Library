# Image format support

Folio indexes eligible design assets independently of whether it can render a thumbnail. A decoder failure must not make a file disappear from the library.

## Registered formats

| Extensions | Detection | Preview path | Notes |
| --- | --- | --- | --- |
| \`.jpg\`, \`.jpeg\`, \`.jpe\`, \`.jfif\` | Yes | Sharp | EXIF orientation is applied to thumbnails |
| \`.png\` | Yes | Sharp | Transparency retained in WebP thumbnails |
| \`.webp\` | Yes | Sharp | Animated files use the first frame |
| \`.gif\` | Yes | Sharp | Animated files use the first frame |
| \`.avif\` | Yes | Sharp | Decoder availability follows the installed Sharp/libvips build |
| \`.tif\`, \`.tiff\` | Yes | Sharp | First page/frame is used |
| \`.svg\` | Yes | SVG through Sharp/libvips | External references, scripts, entities and embedded active content are rejected |
| \`.svgz\` | Yes | Bounded gzip decompression, then SVG renderer | Compressed and expanded input sizes are limited |
| \`.bmp\`, \`.dib\`, \`.rle\` | Yes | Folio BMP decoder, then Sharp | Supports common palette, true-colour, RLE4/RLE8 and bitfield variants; embedded JPEG/PNG and uncommon compression modes are not currently handled |
| \`.ai\`, \`.ait\` | Yes | Conditional PDF-compatible content path | A preview is attempted only when a PDF-compatible representation exists and the installed image engine can render it |

## Preview states

- \`pending\`: discovered and awaiting thumbnail generation.
- \`ready\`: a WebP thumbnail has been generated.
- \`unsupported\`: the file is indexed, but no compatible renderer is available for it.
- \`failed\`: a renderer was attempted but rejected the content or the file exceeded safety limits.

A preview failure is stored on the image record; it does not fail the folder scan or remove the asset from the gallery. The gallery receives a generated SVG placeholder for unsupported or failed previews. The original source file is never modified.

## Rendering boundaries

- Raster output is capped at 1280 × 1280 while preserving aspect ratio.
- Sharp rejects decoder warnings as well as errors for file-backed inputs (`failOn: 'warning'`); malformed/truncated content fails preview or analysis without removing the discovered source from the library.
- A process-wide FIFO limiter allows at most two Sharp decode/transform operations at once; libvips uses one thread per image operation. Metadata inspection, thumbnail generation and colour sampling share this budget.
- The Docker Compose indexing worker is capped at 2 CPU cores and 2 GiB of memory; its memory-plus-swap limit is also 2 GiB. Its read-only library mount and existing container security boundaries remain unchanged.
- Image decoding has a 50-megapixel input limit.
- BMP source files are limited to 256 MiB for preview decoding.
- SVG/SVGZ source files are limited to 16 MiB compressed or uncompressed, with a 32 MiB maximum expanded SVG.
- PDF-compatible Illustrator files are limited to 64 MiB for the conditional preview attempt.
- TIFF and animated formats use their first page/frame; multi-page navigation is not part of this implementation.
- \`.ai\` and \`.ait\` are not converted to another editable format. When the conditional renderer cannot create a preview, the original remains available from the file action.

## Adding a format

Register its extension, MIME type and renderer in \`image-formats.js\`. Add the decoder or adapter behind \`inspectForIndex\` and \`createThumbnail\`, then add tests for valid, malformed, boundary-size and unsupported variants. Keep discovery independent from thumbnail success, and do not invoke external resource loading while rendering vector/document formats.
