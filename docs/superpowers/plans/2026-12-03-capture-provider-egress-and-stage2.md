# External media Stage 2 — provider contracts and restricted egress

**Status:** Proposed design/implementation plan only. Do not add provider HTTP calls, embeds, worker containers or network changes until ADR-002 is explicitly accepted and the Docker-host egress checks below are satisfied.

**Workstream:** External media capture and Timeline. This is not another Folio redesign phase and must not be renumbered as Phase 7.

**Prerequisites:**
- Stage 1 capture and link-only Timeline shipped in PR #212 (0eb2b90).
- [ADR-002 — Restricted provider egress](../../decisions/ADR-002-capture-provider-egress.md) explicitly accepted by the repository owner.
- [ADR-001 — Docker ingress and file-backed secrets](../../decisions/ADR-001-docker-ingress-and-file-secrets.md) reviewed and accepted where Docker Phase 3 network/secret changes are required.
- Current official provider contract/policy review completed on the day of implementation.
- The supported Docker host can enforce the proposed egress boundary. If not, Stage 2 remains disabled.

## Goal

Resolve supported public Instagram and Threads post embeds in a dedicated isolated worker, and present official provider embeds without scraping, arbitrary URL fetching or local media downloads. Keep YouTube as link-only until all applicable YouTube player and Made For Kids policy obligations are satisfied.

## Research baseline — 2026-12-03

Re-check these primary sources immediately before implementation; provider behavior, quotas, policies and API versioning can change.

### Meta / Instagram / Threads

- [Meta Graph API v27.0 — Oembed Post](https://developers.facebook.com/docs/graph-api/reference/oembed-post/) documents GET /v27.0/oembed_post, the required canonical source url parameter, maxwidth, omitscript, useiframe and a typed response including html, provider, version and dimensions.
- The same Meta reference states that the token requirement was lifted from Meta oEmbed APIs, including Threads oEmbed and Instagram oEmbed, on 2026-06-15. Tokenless access is currently limited to 1,000 requests per endpoint per hour. Approved app tokens may have a larger quota, but do not introduce an access token unless a separate decision justifies it.
- [Meta Graph API v27.0 — Instagram Oembed](https://developers.facebook.com/docs/graph-api/reference/instagram-oembed/) identifies the Instagram endpoint as GET /v27.0/instagram_oembed, requires the url parameter, documents omitscript, and states maxwidth must be between 320 and 658. Its current returned fields are HTML, provider name/URL, type, version and width.
- Meta states legacy author_name, author_url, thumbnail_height, thumbnail_url and thumbnail_width fields were removed in 2025. Do not depend on them.
- The exact current Threads endpoint path and its request/response schema have not yet been confirmed from a Threads-specific primary reference in this review. Do not assume that oembed_post or instagram_oembed is the correct Threads path. Verify the official Threads documentation and a current contract fixture before writing the adapter.

### YouTube

- [YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies) prohibit downloading, importing, backing up, caching or storing audiovisual copies without prior written approval. Keep media fully provider-hosted.
- The same current policy document says API Clients must look up the Made For Kids status of every YouTube video embedded on their site/app. Confirm how this applies to the selected official player integration and implement the required check before enabling embeds; otherwise leave YouTube link-only.
- The policy explains that loading an embedded player shares basic user data with YouTube, and enabling autoplay causes playback and additional data collection without user interaction. Use click-to-load and autoplay disabled.
- [YouTube Embedded Players and Player Parameters](https://developers.google.com/youtube/player_parameters) states an embedded player viewport must be at least 200px by 200px and documents the origin parameter as an additional security measure when using the IFrame API. Do not autoplay or suppress standard player controls.

### Network and SSRF

- [Docker Compose networking](https://docs.docker.com/compose/how-tos/networking) documents internal: true as having no default route to external connectivity. It also warns that a service attached to both internal and non-internal networks can still reach the internet through the non-internal network.
- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) recommends allowlisting trusted destinations, validating resolved IPv4/IPv6 addresses at connection time, guarding against DNS rebinding, and disabling redirects.

## Implementation stages

### Stage 2A — accept and verify the egress boundary

- [ ] Owner explicitly reviews and accepts ADR-002; keep status Proposed until this action.
- [ ] Review/accept ADR-001 and the Docker readiness Phase 3 network/secrets decisions required by the chosen deployment.
- [ ] Verify whether the supported Docker hosts can enforce the egress gateway's outbound host/IP allowlist. Document Linux Docker Engine and Docker Desktop for Windows behavior separately.
- [ ] Add a Compose topology design with an separate internal-only capture_data (DB + worker) and capture_proxy (worker + gateway) networks, plus a dedicated external network attached only to the gateway.
- [ ] Keep capture-worker off the existing folio network and every non-internal network. It joins only capture_data and capture_proxy, both internal. The gateway joins capture_proxy and capture_egress only, so it cannot reach MariaDB. No /library volume, no published port, no Docker socket, no host mode.
- [ ] Give the capture worker a database account limited to capture records only.
- [ ] Implement a default-deny gateway allowlist for exact provider hosts on TCP 443 only. Test direct egress denial from capture-worker.
- [ ] Add DNS A/AAAA validation and address pinning, rejecting loopback, private, link-local, multicast, reserved, IPv4-mapped IPv6 and NAT64 addresses. Disable redirects and fail closed.
- [ ] Add a kill switch and observable queue/outcome metrics; preserve Stage 1 Timeline when the switch is off.

### Stage 2B — confirm and implement Meta provider adapters

- [ ] Confirm the exact Instagram and Threads paths and request parameters from current primary documentation. Save versioned, redacted response fixtures with no real post/account data.
- [ ] Use fixed endpoint origins/paths in provider adapters; only the canonical source URL is a query parameter. Never fetch the source URL itself.
- [ ] Revalidate stored records through the shared Stage 1 parser before creating a request.
- [ ] Use the tokenless documented oEmbed path where supported. No user cookies or browser authorization material.
- [ ] Enforce an initial maximum of 10 requests per endpoint per minute, bounded queue depth and concurrency, dedupe before queueing, and Retry-After/exponential-backoff handling.
- [ ] Validate HTTP status, content type, response byte limit, JSON schema, provider name, dimensions and provider URL. Reject unknown schema changes.
- [ ] Do not depend on author or thumbnail fields. Do not store media bytes. Define retention/refresh for permitted response-derived metadata before persisting it.
- [ ] Convert response to a typed provider descriptor; never pass the returned HTML to Nunjucks safe, DOM innerHTML or an unreviewed HTML sink.
- [ ] Build fixtures for public, private, removed, malformed, rate-limited, temporary error, redirect and changed-schema cases.

### Stage 2C — safe provider presentation

- [ ] Choose a provider-approved, minimal embed rendering path for Instagram and Threads. Test the exact required iframe/script origins; do not allow wildcards.
- [ ] Add minimal CSP source lists and browser tests that prove only the required provider origins load.
- [ ] Add explicit load/consent UI and keep canonical link visible in all states.
- [ ] Do not render untrusted provider HTML unless a reviewed strict sanitizer/renderer proves that scripts, event attributes, data URLs, javascript URLs, arbitrary frames and unknown origins are removed.
- [ ] Keep link-only fallback for unsupported content, private posts, quota errors, provider outages and policy-blocked content.

### Stage 2D — YouTube policy decision (may remain link-only)

- [ ] Confirm applicability of the YouTube Developer Policies to the proposed IFrame Player integration.
- [ ] Resolve the Made For Kids status lookup requirement for every embedded video. Do not assume it is optional.
- [ ] Confirm the required privacy policy, disclosure, Terms link and data-collection notice for this local app.
- [ ] Use the official player only; click-to-load; autoplay disabled; player viewport at least 200px by 200px; retain standard controls and YouTube navigation.
- [ ] Do not fetch/store thumbnails, streams, audiovisual bytes or offline copies.
- [ ] If any policy obligation cannot be met without an unapproved Data API scope, secret or broader egress origin, keep YouTube as a canonical link card.

### Stage 2E — verification and rollout

- [ ] Unit test endpoint/path construction, source URL validation, response schema, normalization and sanitization.
- [ ] Integration test with a fake local provider gateway; no live provider calls in CI.
- [ ] Docker runtime test: capture worker cannot directly resolve/reach public hosts; only the egress gateway has external networking; non-allowlisted domains/IPs/ports fail.
- [ ] Test DNS rebinding, private IPv4/IPv6, IPv4-mapped IPv6, NAT64, IP literals, credentials, redirects, unexpected certificates, timeout, oversized responses and malformed content.
- [ ] MariaDB tests cover concurrency-safe claims, deduplication, retry state, removal and retention.
- [ ] Chromium tests cover click-to-load, no autoplay, CSP, safe embed fallback, 200px minimum, responsive masonry, accessible controls and no horizontal overflow.
- [ ] Verify no local image/source/project rows, thumbnails or media files change.
- [ ] Keep egress disabled by default until Docker operator configuration and policy checks pass. Roll out behind a feature flag, with one-step disable/rollback.

## Exit criteria

Stage 2 is complete only when:

1. ADR-002 and applicable ADR-001 decisions are accepted and implemented.
2. The capture worker has no direct internet route and no access to /library; only the egress gateway can reach the fixed, reviewed provider endpoints.
3. Exact provider contracts and current policy obligations are verified for the implemented providers.
4. No raw provider HTML, arbitrary URLs, redirects, media downloads or cached audiovisual copies are used.
5. Provider failures always retain a working link-only card and Remove action.
6. All required repository CI, MariaDB/Chromium, Docker Compose and secret-scan gates pass on the latest PR head.
7. Physical-device, keyboard and screen-reader review is recorded separately; CI is not a substitute.

## Rollback

Disable the Stage 2 feature flag and stop the capture worker/egress gateway. Stage 1 link cards remain usable. Remove provider-rendered descriptors only after backup and retention review; do not modify the saved canonical link or original provider post. Revert the Stage 2 Compose changes independently of the Stage 1 captures table.
