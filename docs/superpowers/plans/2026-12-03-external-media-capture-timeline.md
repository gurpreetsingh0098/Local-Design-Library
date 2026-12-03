# External media capture and Timeline — implementation plan

**Status (2026-12-03):** Stage 0 is documented and Stage 1 link-only capture is shipped in PR #212 (`0eb2b90`). The exact PR head passed application CI, MariaDB/Chromium, Docker Compose runtime and full-history secret scan. Stage 2 provider resolution and embeds have not started and remain gated; Stages 3–4 are not shipped.
**Owner of scope:** Separate External Media Capture workstream. This is not a new Folio redesign phase and must not be renumbered as Phase 7.
**Prerequisites:** [Master roadmap](../../roadmap/MASTER-ROADMAP.md), [design specification](../specs/2026-12-03-external-media-capture-timeline-design.md), [PRODUCT.md](../../../PRODUCT.md), [Docker readiness plan](../../roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md), [ADR-001](../../decisions/ADR-001-docker-ingress-and-file-secrets.md).

## Goal

Provide a safe, local-first way to save public Instagram, Threads and YouTube links, view them in a media-led chronological Timeline and remove them without touching originals or the source platforms. The main outcome is an Instagram-like visual wall composed of official provider-rendered embeds and useful fallback cards—not locally downloaded copies of third-party audiovisual content.

## Architecture decisions

### Separate capture domain

Create a dedicated capture domain (proposed src/captures/, types/capture.ts, views/timeline*.html and focused tests/capture-*.test.ts). Keep the existing local-library catalogue untouched:

- Do not create synthetic sources or images rows for remote posts.
- Do not reuse the project_images relation, whose foreign key is explicitly to local images.
- Use a dedicated captures table with a provider-scoped unique canonical identity. Store the canonical source URL, normalized provider/video/post identity, local capture timestamp, optional permitted metadata, resolution state and retry timestamps.
- Use constrained status values such as pending, ready, unavailable and error. Keep optional source publish time distinct from captured_at.
- Store only explicitly whitelisted metadata that the provider currently permits. Do not persist full provider responses, arbitrary media URLs, raw executable embed HTML, cookies, access tokens or downloaded platform media.
- A claimable capture status/retry timestamp may serve as the small first queue. If concurrency/retry semantics outgrow that model, introduce a dedicated job table rather than reusing scan_queue.
- Add migrations through the existing initializeDatabase contract in src/database/database.ts, with idempotent initialization and explicit tests. Keep the schema contract compatible with MariaDB 11.4 and the repository's existing mysql2 RowDataPacket / ResultSetHeader typing; avoid any shims.

### Route and UI boundaries

Proposed routes:
- GET /timeline — paginated timeline wall and empty/error states.
- POST /captures — validate, canonicalize and enqueue one supported public URL.
- POST /captures/:captureId/remove — CSRF-protected, confirmed permanent removal of one Folio capture.
- POST /captures/:captureId/retry — retry a failed/unavailable resolver only where the provider supports re-resolution and rate limits allow it.

Use the existing authenticated Express/Nunjucks/HTMX conventions and shared notification system. The link form must show validation errors beside the field. Removal uses the shared confirmation dialog, then the shared notification system for success/failure. Use server-rendered fragments and progressive enhancement; do not add a new frontend framework or state store.

The initial navigation placement is a distinct Timeline destination, not an expansion of Browse categories. The timeline should contain an Add link affordance and a stable masonry wall. Keep the local library route, filters, image inspector and project flows unchanged.

### Provider adapters

Define a typed provider contract with pure parsing/canonicalization and a separate resolver boundary. Initial adapters:
- **Instagram:** current Meta Instagram oEmbed for public post URLs. Its response currently documents HTML/provider/type/version/width, not reusable thumbnail/author fields.
- **Threads:** current Meta Threads oEmbed for public post URLs. Confirm the exact endpoint and payload shape against live Meta documentation during Stage 2; do not guess by copying Instagram's path.
- **YouTube:** canonicalize watch, youtu.be, Shorts and verified live-video paths to a video ID and construct the normal official embed player reference. The first release does not need a server-side video downloader or YouTube Data API.

Provider JSON/HTML is untrusted input. Each adapter returns a typed record with safe scalar fields and a constrained embed descriptor; a local renderer creates the approved provider embed. If the current official response cannot be converted without executing arbitrary HTML or allowing an unreviewed host, keep the source link and mark the preview unavailable. Never fetch a user-supplied media URL or a media URL found in the response.

### Worker and outbound network

Do not add external API fetching to the existing image-indexing worker: it mounts /library and exists to scan the user's read-only source files. Stage 2 should use a separate capture-worker container with:
- no /library mount, no Docker socket, no published port and no host namespaces;
- a read-only root filesystem, bounded tmpfs, dropped capabilities, no-new-privileges, non-root execution and graceful shutdown;
- a narrowly scoped database account/permissions for capture rows only;
- egress restricted to the exact reviewed provider API origin(s), initially Meta Graph API only; YouTube media playback is loaded by the browser from the official player and is not fetched by the worker;
- bounded timeouts, response sizes, concurrency, retry/backoff and rate limits.

The current Compose topology does not yet provide a reviewed per-service egress allowlist. Stage 2 must not quietly add unrestricted public egress. Reconcile the capture worker's egress path with Docker readiness Phase 3 and ADR-001, or provide and test an equally restrictive design before making provider API calls. Stage 1 can build and test the local capture records, URL parser, add/remove flows and link-only wall without any outbound provider request.

## Stages and acceptance

### Stage 0 — Product, provider and threat-model contract

**Status: Documented in this specification and plan.**

- Confirm the distinct capture domain, Timeline route, public-content-only rule and Remove lifecycle.
- Record provider limitations: Meta oEmbed removed legacy thumbnail/author response fields; YouTube audiovisual content must not be downloaded or cached without prior written approval.
- Record the current public Meta tokenless access and quota rules; verify the precise Threads endpoint before coding.
- Establish strict URL parsing, server-side egress and embed-rendering rules.
- No application runtime, schema or product UI changes in this stage.

**Exit:** The design/specification and master roadmap agree; implementation work is split into the stages below. Any change in provider policy requires the adapter spec to be re-reviewed before code changes.

### Stage 1 — Capture records, Add link and Remove lifecycle

1. Add canonical provider URL parsing as a pure TypeScript module. Support only explicit HTTPS host/path patterns; reject credentials, unexpected ports, malformed IDs, oversized strings, unsupported schemes and unsupported hosts.
2. Add the dedicated captures table and database row contracts. Add provider-scoped canonical deduplication, local timestamps, status/retry metadata and pagination indexes. Test fresh install and upgrade/idempotent schema initialization.
3. Add CSRF-protected create and remove routes. Create must be idempotent for duplicate canonical links and must not make external HTTP calls in this stage. Remove must delete the capture and dependent Folio metadata only.
4. Add the initial /timeline view, Add link form, empty/loading/error states and link-only masonry cards. Cards show the platform, canonical source link and saved date, and have an obvious Remove action with confirmation.
5. Add keyboard/screen-reader semantics, visible focus, 44px touch targets and responsive wall geometry. Maintain existing sidebar, gallery and inspector behavior.
6. Add unit tests for URL parsing/canonical identity, invalid-host/scheme rejection and duplicate behavior; MariaDB runtime tests for create/list/remove/cascade and CSRF; Chromium interaction for add/duplicate/remove/empty state and mobile overflow. Provider requests are mocked or absent.

**Status: Complete — PR #212 merged to main as `0eb2b90`.** The shipped link-only Timeline supports supported HTTPS URLs, provider-scoped canonical deduplication, paging, CSRF-protected Add/Remove, shared Remove confirmation and an empty state. MariaDB/Chromium verifies the lifecycle and confirms `images` and `sources` counts stay unchanged. All four latest-head GitHub gates passed. Physical-device and screen-reader walkthroughs have not been run; they remain part of final manual QA.

**Exit:** Users can save supported URLs, see them on Timeline, avoid duplicates, remove them permanently, and the rest of the local image library is unchanged. All four latest-head GitHub gates pass.

### Stage 2 — Safe official provider resolution and embed contracts

1. Re-verify Meta's currently supported Instagram and Threads oEmbed endpoints, response schema, public/private behavior, tokenless rate limits and permitted metadata retention from live documentation. Do not store fields that no longer exist or are disallowed.
2. Re-verify YouTube's current IFrame player contract and Developer Policies. Keep YouTube audiovisual content entirely platform-hosted; no thumbnails, streams or video files are cached.
3. Add provider adapters with fixture-backed contract tests. Test valid, malformed, deleted, private, region-blocked, rate-limited and changed-schema responses.
4. Add the isolated capture worker only after its database permissions and domain-restricted egress design are approved and verified. The worker polls capture records, claims work safely, normalizes provider state and backs off on rate limits.
5. Convert the provider response to a typed, safe embed descriptor. Do not inject raw provider HTML; validate every origin and construct the markup through local templates. If it is not safe or unavailable, show a link-only fallback.
6. Add a consent/performance policy for third-party embeds: no autoplay; lazy-load near the viewport or on explicit activation; never break navigation or block the timeline when a provider is unavailable.

**Exit:** Public Instagram and Threads posts render through supported provider embeds, YouTube uses the official player, and provider failures preserve usable cards. Security tests prove arbitrary hosts, redirect tricks and untrusted HTML cannot cause server-side fetches or script execution. The capture worker has no access to /library.

### Stage 3 — Visual Timeline wall

1. Refine the link-only wall into an image-led masonry timeline using the real provider embed descriptors. Preserve card dimensions while media loads.
2. Render provider-owned carousels and videos inside their official embeds where the source post/player supports them. Do not promise a local image file or standalone slide assets when the public API does not expose them.
3. Show a stable date hierarchy and distinguish Saved from the original post date. Sort newest saved first by default; show original date only when explicitly supplied.
4. Add platform filter, text search, incremental pagination and empty/loading/unavailable states only where they provide clear value. Keep timeline filters separate from the local image gallery's ephemeral filters.
5. Add a full-card/open-source affordance and ensure keyboard navigation, reduced motion and touch interactions remain usable.

**Exit:** Timeline presents a responsive, visually rich wall of the user's saved public references; card media loads predictably, unavailable sources remain understandable and all controls work at 320px through desktop sizes.

### Stage 4 — Reliability, maintenance and final review

1. Add retry/refresh controls with rate-aware backoff and stale-state handling. Do not continually refresh every saved item or exceed provider quotas.
2. Test capture deletion, dependent metadata cleanup, dedupe races and process interruption. Confirm no original local image, source folder or provider-side post is changed.
3. Review CSP/frame origin restrictions, external-resource disclosure, iframe titles, focus, status announcements, keyboard removal confirmation and 44px touch targets.
4. Review performance with a large fixture set, including off-screen lazy embeds and provider failures. Ensure one unavailable provider does not stall the rest of the wall.
5. Update PRODUCT.md, DESIGN.md, README.md, AGENTS.md where project rules changed, .impeccable/surfaces/views-index-html.md and the legacy surface copy to describe only behavior that has shipped.
6. Record exact latest-head CI/MariaDB/Chromium/Docker/secret-scan results and manual review status in the PR and recurring-error ledger where warranted.

**Exit:** The Timeline is safe, removable, accessible and stable under failures. All documentation matches the shipped implementation, all four gates pass, and manual device/screen-reader checks are recorded honestly.

## Data, privacy and recovery rules

- Captures are metadata/link records, not local images. Do not include them in local image source counts, palette analysis, image scans or source-library backup claims.
- The local capture timestamp is the authoritative saved date. Do not fabricate a publication date or author.
- The first version keeps no downloaded third-party media. Deleting a capture deletes only local capture data; a provider's post remains untouched.
- Any future local-media import must be a distinct user-initiated flow for files the user is authorized to store, not a hidden side effect of saving a link.
- Keep secrets out of SQL dumps/metadata, logs, Git and browser bundles. If an API key becomes required, treat it as an operator-provided runtime secret and document its separate recovery path.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Provider changes or removes public embed access | Typed adapters, fixture contracts, link-only fallback, explicit re-verification before upgrades |
| Deprecated/missing thumbnail or author fields | Do not depend on legacy Meta fields; use provider-rendered embed and optional fields only |
| YouTube policy violation through local caching/download | No downloader, no media/thumbnail cache, official player only |
| SSRF via pasted URL or returned embed/media URL | Fixed provider API origins, strict parser, no arbitrary URL fetch, redirect/origin checks, restricted worker egress |
| XSS from provider embed HTML or captions | Normalize typed values; locally render allowlisted provider embed; encode all text; never inject raw HTML |
| Public post becomes private/deleted/blocked | Keep source URL and show unavailable card |
| Rate limits or provider outage | Deduplicate, bounded queue, retry/backoff, per-provider limits and resilient fallback |
| Capture feature leaks into local gallery/catalog semantics | Separate tables, routes, views and tests; no fake images/sources |

## Implementation sequencing

- Finish the current Gallery Phase 3 PRs (#209 and #210) without weakening their required checks.
- Stage 1 shipped separately in PR #212 against the latest main; keep future provider and media-wall stages in follow-on PRs rather than bundling them with gallery work.
- Keep Stage 2 blocked until current provider contracts/policies and the restricted outbound-egress design are verified and ADR-001 is explicitly accepted. Coordinate with the separately numbered Docker readiness Phase 3; do not silently treat ADR-001 as accepted.
- Implement Stages 3 and 4 as follow-on PRs, with each delivery independently testable and reversible.
