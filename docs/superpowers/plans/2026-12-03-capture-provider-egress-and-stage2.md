# External media Stage 2 — provider contracts and restricted egress

**Status:** Proposed design/implementation plan only (research reviewed 2026-12-03). This review sharpens the YouTube Made For Kids/API-data gate and does not authorize provider HTTP calls, embeds, worker containers or network changes. Do not implement until ADR-002 is explicitly accepted and the Docker-host egress checks below are satisfied.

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

- [YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies) prohibit downloading, importing, backing up, caching or storing audiovisual copies without prior written approval. Keep all media and thumbnails provider-hosted; never scrape or extract stream URLs.
- The policy requires API Clients to look up the Made For Kids (MFK) status of every video they embed. Google's [MFK status guide](https://developers.google.com/youtube/data/guides/made_for_kids_status) specifies a YouTube Data API v3 `videos.list` lookup using the canonical video ID and `part=id,status`; read `items[].status.madeForKids`. The [video resource reference](https://developers.google.com/youtube/data/reference/rest/v3/videos) defines that Boolean as the current MFK status. For this proposed design, embed only when the response contains the requested video and `status.madeForKids === false`. A true, missing, stale or unavailable result is link-only; never infer false from an absent field or failed request.
- `videos.list` is `GET https://www.googleapis.com/youtube/v3/videos`. A public-data request uses an API key (not end-user OAuth); the [authentication guide](https://developers.google.com/youtube/data/guides/authentication) states API keys are used for public-data requests. The current [method reference](https://developers.google.com/youtube/data/reference/rest/v3/videos/list) assigns one quota unit per call. The [Data API overview](https://developers.google.com/youtube/data/getting-started) currently describes a default 10,000-unit daily allocation for other endpoints, but quotas can change and the actual API project allocation must be checked before rollout.
- If this optional lookup is approved, it adds one exact server-side destination `www.googleapis.com:443` and a `YOUTUBE_DATA_API_KEY` runtime secret. Grant that secret only to the capture worker; never to the egress gateway, app, indexing worker, browser, database or repository. Rebuild the request from the canonical 11-character video ID and fixed `/videos` path. Redact the API-key query parameter from application/proxy diagnostics. Do not allow wildcard Google domains.
- Treat the returned MFK status as non-authorized API Data when requested without user credentials. YouTube's policy allows limited non-authorized API data to be retained for no longer than 30 calendar days, after which it must be refreshed or deleted. Proposed implementation: persist only the Boolean and `checked_at`, use a 24-hour freshness window, and delete/refresh no later than 30 days. Never persist the complete API response.
- Before using YouTube API Services, meet the policy's API-client terms/privacy requirements: provide a link to YouTube's Terms of Service and state in Folio's terms that users agree to them; require agreement to a prominently accessible Folio privacy policy before API features are accessed; describe the YouTube API data collected, used and shared, and link Google's Privacy Policy. If the app does not implement these disclosures/acceptance steps, or the approved host cannot enforce the additional egress, keep YouTube link-only.
- For an MFK=true video, this proposal chooses the safe link-only fallback rather than attempting a tracking-disabled player. Any future player handling for MFK content requires a separate reviewed implementation proving tracking is off and all associated data collection is compliant.
- The policies explain that an embedded player shares basic user data with YouTube; autoplay adds playback/data sharing before user interaction. Use explicit click-to-load and autoplay disabled. [YouTube Embedded Players and Player Parameters](https://developers.google.com/youtube/player_parameters) states that an embedded player viewport must be at least 200px by 200px and documents the `origin` parameter as an additional security measure when using the IFrame API. Retain standard controls and YouTube navigation.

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

- [ ] Confirm applicability of the current YouTube Developer Policies to Folio's proposed use of the IFrame Player and Data API.
- [ ] If YouTube embeds are pursued, implement the fixed `videos.list` MFK lookup: request the canonical 11-character ID with `part=id,status` and require an explicit `status.madeForKids === false` result before creating/loading the player.
- [ ] Fail closed to a canonical link when MFK is true, missing, stale, the video is absent, or the API is unavailable, rate-limited, unauthorized or out of quota. Do not treat a failed request as a negative MFK result.
- [ ] Obtain one operator-configured API key for the Folio API Client; store it as a service-scoped runtime secret available only to the capture worker. No end-user YouTube OAuth is required for public video metadata, but no key may enter the browser, app/index worker, gateway, database, logs or Git.
- [ ] If and only if this lookup is approved, add the exact `www.googleapis.com:443` destination and fixed `/youtube/v3/videos` route to the reviewed gateway/worker contracts. Keep the Meta and YouTube destination allowlists separate and deny wildcard domains.
- [ ] Store only `status.madeForKids` and its check timestamp. Use a proposed 24-hour freshness window and refresh/delete the non-authorized API data no later than 30 calendar days; re-check the current policy on implementation.
- [ ] Before enabling any YouTube API feature, add the required Folio terms/privacy notice and acceptance: YouTube Terms link and terms statement, accessible Folio privacy policy before API feature access, YouTube API Services disclosure, data-use/sharing disclosure and Google Privacy Policy link.
- [ ] Use the official player only for videos with an explicit MFK=false result; click-to-load; autoplay disabled; player viewport at least 200px by 200px; retain standard controls and YouTube navigation. MFK=true remains link-only unless a separately reviewed tracking-disabled path is implemented.
- [ ] Do not fetch/store thumbnails, streams, audiovisual bytes or offline copies.
- [ ] If any policy, API-key, privacy/terms, quota, egress or host-enforcement obligation cannot be met, keep YouTube as a canonical link card.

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
