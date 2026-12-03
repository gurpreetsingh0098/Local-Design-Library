# External media capture and Timeline — implementation plan

**Status (2026-12-03):** Stage 0 is documented and Stage 1 link-only capture shipped in PR #212 (`0eb2b90`). PR #216 followed with an accessibility correction to the Timeline URL field's mutually exclusive help/error description and MariaDB/Chromium regression coverage; all four required latest-head gates passed on that PR head. Stage 2 provider resolution and embeds have not started and remain gated; Stages 3–4 are not shipped.
**Owner of scope:** Separate External Media Capture workstream. This is not a new Folio redesign phase and must not be renumbered as Phase 7.
**Prerequisites:** [Master roadmap](../../roadmap/MASTER-ROADMAP.md), [design specification](../specs/2026-12-03-external-media-capture-timeline-design.md), [PRODUCT.md](../../../PRODUCT.md), [Docker readiness plan](../../roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md), [ADR-001](../../decisions/ADR-001-docker-ingress-and-file-secrets.md), and the proposed [ADR-002 — Restricted provider egress](../../decisions/ADR-002-capture-provider-egress.md). The focused [Stage 2 egress implementation plan](2026-12-03-capture-provider-egress-and-stage2.md) owns the network/provider prerequisites.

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

Do not add external API fetching to the existing image-indexing worker: it mounts /library and scans the user's read-only source files. Stage 2 uses a separate capture-worker container with no /library mount, Docker socket, published port, host namespaces or external-network attachment; it runs non-root with a read-only root filesystem, dropped capabilities, no-new-privileges, bounded resources and graceful shutdown. Give it a database principal limited to capture records only.

The proposed ADR-002 network has an internal-only capture_internal network for the database, capture worker and egress gateway, plus a separate non-internal capture_egress network attached only to the gateway. The capture worker is attached only to capture_internal and has no direct internet route. The egress gateway is default-deny, allows only exact reviewed HTTPS provider hosts on port 443, validates DNS results at connection time, rejects special/private IPv4 and IPv6 destinations, and disables redirects. A Docker bridge alone is not a domain allowlist; prove the gateway policy and host-level egress enforcement on each supported Docker host.

The current Compose topology does not yet provide this reviewed per-service egress boundary. Stage 2 remains blocked until ADR-002 is explicitly accepted, applicable ADR-001 / Docker readiness Phase 3 changes are accepted, and egress denial is verified. Use only fixed provider API paths and parameters; never fetch the canonical source URL. Stage 1 remains fully functional as link-only without any outbound provider request.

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

**Status: blocked pending explicit ADR-002 acceptance and egress verification.**

1. Re-verify Meta's current Instagram and Threads oEmbed endpoints, request/response schemas, public/private behavior, tokenless rate limits and permitted metadata retention from live primary documentation. The exact Threads endpoint path is unresolved; do not infer it from Instagram or generic Meta oEmbed documentation.
2. Re-verify YouTube's current IFrame player contract and Developer Policies. Resolve the Made For Kids status lookup obligation for every embedded video before enabling the player; keep YouTube link-only if the obligation cannot be met.
3. Accept and implement [ADR-002 — Restricted provider egress](../../decisions/ADR-002-capture-provider-egress.md) and the focused [Stage 2 egress plan](2026-12-03-capture-provider-egress-and-stage2.md). Review/accept ADR-001 and Docker readiness Phase 3 where the deployment/network changes depend on them.
4. Add the dedicated, least-privilege capture worker and a default-deny egress gateway only after the approved internal-network topology, database permissions, host egress enforcement and direct-egress denial tests are in place. The worker has no /library mount and cannot use any non-internal network.
5. Add provider adapters with fixed HTTPS origins, fixed endpoint paths and strict parameter sets. Re-parse each canonical capture URL, pass only that URL as the documented source-url parameter, never fetch the source URL, never forward user cookies and disable redirects.
6. Apply bounded queue depth/concurrency, strict response byte/time limits, conservative per-endpoint rate limits, Retry-After handling and capped exponential backoff with jitter.
7. Convert provider responses into typed, validated descriptors. Never inject raw provider HTML; use a strict provider-specific sanitizer/renderer and minimal CSP origins. If safe rendering is uncertain or the provider is unavailable, show the canonical source link.
8. Use the official YouTube player only, with no autoplay and deliberate click-to-load. Keep the player browser-hosted; never download/cache thumbnails, streams or audiovisual files.
9. Preserve the Stage 1 link-only fallback, source link and Remove action for private, deleted, region-blocked, rate-limited, malformed or unsupported posts.

**Exit:** Exact official provider contracts and current policy obligations are verified; the capture worker cannot reach the internet directly or access /library; only the approved gateway can reach fixed provider origins; the browser uses a minimal tested CSP; no arbitrary URL fetch, redirect, raw HTML injection or media download occurs; and all provider failures preserve usable link-only cards. All required current-head repository gates pass. Manual device/accessibility review remains separate.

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
- Keep Stage 2 blocked until current provider contracts/policies are re-verified, ADR-002 is explicitly accepted, and ADR-001 / Docker readiness Phase 3 is accepted where applicable. Follow the focused [Stage 2 egress plan](2026-12-03-capture-provider-egress-and-stage2.md); do not silently treat either ADR as accepted.
- Implement Stages 3 and 4 as follow-on PRs, with each delivery independently testable and reversible.
