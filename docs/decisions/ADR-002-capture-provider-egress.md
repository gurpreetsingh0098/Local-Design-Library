# ADR-002: Restricted provider egress for external-media capture

## Status

Proposed — requires explicit repository-owner acceptance before implementation.

## Date

2026-12-03

## Context

Folio Stage 1 stores validated public Instagram, Threads and YouTube links in the isolated captures table. It does not make provider requests, render third-party embeds, or download media. Stage 2 needs to resolve public Meta embed metadata and eventually show official provider embeds without turning a pasted URL into a server-side request primitive.

The current Compose topology is not a sufficient boundary:

- The app, MariaDB and indexing worker share the ordinary folio bridge network.
- The app and indexing worker can reach external networks through that bridge.
- The indexing worker has the read-only /library mount because it scans the local image catalogue.
- Adding provider HTTP calls to the app or indexing worker would mix unrelated responsibilities, expand the SSRF blast radius, and expose a service that can read the user's image library to an external-request code path.

ADR-001 addresses optional ingress and file-backed runtime secrets. It does not, by itself, implement a destination-restricted egress boundary. Docker Compose documents that internal: true removes a network's default route to external connectivity, but a service attached to both an internal and a normal bridge network can still use the latter to reach the internet. The proposed topology must therefore keep the capture worker off every non-internal network.

## Decision proposed

Do not enable provider resolution until this ADR and the related Docker network changes are explicitly accepted and verified.

### 1. Separate capture worker

Add a dedicated capture-worker service for provider resolution. It must:

- Have no /library mount, no image-folder bind mount, no Docker socket, no host networking and no published host port.
- Run as a non-root user with a read-only root filesystem, dropped Linux capabilities, no-new-privileges, bounded PIDs/resources, and only a small writable tmpfs if required.
- Use a dedicated database principal with only the minimum SELECT, INSERT and UPDATE permissions required for capture work; it must not be able to query images, sources or project tables.
- Poll and claim only capture records. Use bounded concurrency, idempotent work claims, and graceful shutdown.
- Receive only provider enums and canonical URLs already produced by the Stage 1 parser. It must never accept an arbitrary request URL, hostname, port, path, header, proxy or redirect target from a capture record.

The existing indexing worker is not to be repurposed. It remains the only worker with the read-only image-library mount.

### 2. Isolated network topology

Propose these Compose networks:

| Network | Type | Members | Purpose |
|---|---|---|---|
| folio | Existing bridge | Existing app, DB, index worker | Preserve existing local app/catalogue runtime while ADR-001 is reviewed separately |
| capture_data | Bridge, internal: true | DB, capture worker | Capture database path; no direct external default route |
| capture_proxy | Bridge, internal: true | Capture worker, egress gateway | Worker-to-gateway path; no direct external default route |
| capture_egress | Dedicated non-internal bridge | Egress gateway only | Sole Compose network with an external route for provider-resolution traffic |

The database joins its existing folio network and capture_data. The capture worker joins only capture_data and capture_proxy; both are internal networks and neither provides external connectivity. The egress gateway joins capture_proxy and capture_egress, but not folio or capture_data. This means the gateway cannot reach MariaDB at network level, and the worker has no external network attachment. The capture worker must not be dual-homed to folio, capture_egress or any other non-internal network.

This topology is only a network-separation layer. The egress gateway must also enforce a default-deny destination policy. A Docker bridge alone is not a domain allowlist.

### 3. Narrow egress gateway

Use a dedicated, pinned and hardened forward-proxy/gateway image with an explicit destination allowlist. It must:

- Accept connections only from the capture-internal network and expose no host port.
- Deny by default. Permit only HTTPS on TCP 443 to exact, provider-approved hostnames. Do not use wildcard domains such as *.facebook.com, *.instagram.com or *.googleapis.com.
- Reject IP-literal destinations, userinfo, non-HTTPS schemes, unexpected ports, malformed hostnames and unapproved destinations.
- Resolve permitted hostnames through a controlled resolver, reject loopback, private, link-local, multicast, reserved, IPv4-mapped and NAT64 destinations, and bind the connection to the validated address while preserving TLS SNI, certificate verification and the HTTP Host value. Avoid a second unchecked DNS lookup between validation and connection.
- Disable redirects. Treat any 3xx as a failed resolution and preserve the link-only card. Do not follow a redirect to a new hostname, even if it appears related.
- Enforce response-size, connection-timeout, total-timeout and concurrency limits.
- Log provider, endpoint class, outcome, latency and status code without logging secrets, cookies or unnecessary response bodies.
- Have no /library mount, database-network attachment, database credentials, Docker socket, shell/management endpoint or broad runtime privileges.

The initial server-side destination candidate is `graph.facebook.com:443` for Meta's documented Graph API oEmbed calls. The exact Threads endpoint path and request/response contract remain unconfirmed from a Threads-specific primary reference in the 2026-12-03 review. Tokenless availability does not establish a path. Do not infer `threads_oembed`, `oembed_post` or `instagram_oembed` for Threads; keep the adapter and any corresponding request disabled until Meta's exact official path, parameters and fields are verified. The gateway host allowlist is not permission to call arbitrary Graph API paths: each provider adapter owns a fixed, reviewed endpoint path and parameter set.

The official YouTube embedded player is browser-loaded only after deliberate activation; it is not fetched or proxied by the capture worker. However, YouTube's Developer Policies require an MFK status lookup for every embedded video. The proposed lookup is a separate public Data API request to `GET https://www.googleapis.com/youtube/v3/videos`, passing the canonical ID and `part=id,status` and reading `status.madeForKids`. This would add the exact destination `www.googleapis.com:443` and a separate worker-only API-key secret; neither is enabled by this ADR. Do not add that host or secret until the owner separately approves the YouTube branch of Stage 2 and the host-level egress boundary is verified.

A host-level egress firewall or equivalent operator-controlled policy should provide a second layer for the gateway container. The gateway's own ACL is not a substitute for host enforcement against a compromised gateway. If the chosen Docker host cannot enforce the agreed policy, Stage 2 remains disabled rather than silently falling back to general outbound access.

### 4. Fixed provider requests, never arbitrary URL fetches

For every provider request:

1. Re-parse the stored canonical URL with the shared Stage 1 parser.
2. Select a provider adapter from the provider enum. The adapter owns a constant HTTPS API origin, path and query-parameter allowlist.
3. Pass only the canonical public source URL as the provider's documented url parameter. Never call fetch(canonical_url), scrape the source page, download a thumbnail, or derive the request host from a user-controlled string.
4. Use GET only where the provider's documented oEmbed contract requires it; do not forward user cookies, browser headers, authorization headers or arbitrary headers.
5. Require normal TLS certificate and hostname verification. Do not disable certificate checks.
6. Disable automatic redirects and reject a 3xx response.
7. Bound response size and parse JSON against a strict schema. Treat all response fields and HTML as untrusted input.

This follows the SSRF principle of fixed allowlists, connection-time IP validation and disabled redirects. Validation must apply to the final connection and every retry, not merely to a string before DNS resolution.

### 5. Provider and content rules

**Meta / Instagram / Threads**

- Use only the currently documented public oEmbed API. Re-verify the exact endpoint, request path, fields and public/private behavior immediately before implementation.
- Meta's current Graph API v27.0 reference says token requirements were removed from Meta oEmbed APIs on 2026-06-15 and documents a tokenless limit of 1,000 requests per endpoint per hour. Its documentation also says legacy author_name, author_url and thumbnail fields are no longer returned. Do not build UI or schema contracts around those fields.
- The current Instagram oEmbed reference documents maxwidth in the 320–658 range and an omitscript parameter. Use only documented parameters and fields. Do not assume the Threads path from the Instagram or generic Post documentation.
- Use a conservative application-level queue limit (initial proposal: no more than 10 requests per endpoint per minute), deduplicate before queueing, honour Retry-After where supplied, and use capped exponential backoff with jitter for 429 and transient failures.
- Do not request, store or reuse user login cookies. Tokenless public access is preferred where the current contract supports the feature. Any future token requirement needs a separate secret, consent and provider-review decision.
- Treat returned embed HTML as untrusted. Never put the raw response into Nunjucks safe, innerHTML, or an unsanitized script/template. Parse a strict provider-specific schema, render only a tested allowlisted structure, and fall back to the canonical link if that cannot be done safely.
- Do not download or locally cache media, thumbnails, avatars or video files.

**YouTube**

- Use only the official embedded player in the browser; no stream extraction, thumbnail fetching, audiovisual caching or offline playback.
- Before any embed is enabled, call the public YouTube Data API v3 `videos.list` endpoint with the validated 11-character ID and `part=id,status`; require an explicit `status.madeForKids === false` response. A true, missing, stale or unavailable result is link-only. This is a proposed fail-closed rule, not a live integration.
- The current API reference assigns `videos.list` a quota cost of one unit. Public-data access uses an API key rather than end-user OAuth. Any future key must be a single operator-provided, capture-worker-only runtime secret, separate from the egress gateway and all browser/application services. The additional exact gateway host would be `www.googleapis.com:443`; do not allow it until the owner explicitly approves the MFK lookup and the host firewall test passes.
- Treat MFK status obtained without user credentials as Non-Authorized API Data: store no more than the Boolean and check timestamp, propose a 24-hour freshness window, and refresh or delete before 30 calendar days. Do not retain complete API responses or use a stale status to load a player.
- YouTube's policies require a privacy policy before API-client feature access and require a YouTube Terms link plus a terms statement. The privacy policy must be accessible, explain YouTube API use and data collection/use/sharing, and link Google's Privacy Policy. If Folio does not implement these acceptance/disclosure requirements, keep YouTube link-only.
- For MFK=true videos, retain link-only behavior in this proposal. Do not attempt to load a tracking-enabled player; a different MFK-player strategy requires separate review proving tracking and data collection meet YouTube policy.
- Do not autoplay. Use click-to-load, autoplay disabled, preserve standard player controls and YouTube navigation. Respect the documented 200px by 200px minimum player viewport; use 480px by 270px for 16:9 when layout permits.

### 6. Browser embed boundary

Provider embeds run in the user's browser and are separate from server-side provider resolution. Before showing embeds:

- Add only the minimum exact provider origins to CSP frame-src, script-src, connect-src and img-src required by the tested integration; no broad wildcard and no blanket https:.
- Construct YouTube iframe URLs only from the validated 11-character video ID and a fixed player origin. Set autoplay to false/zero, use lazy loading, an accessible title and the minimum required allow capabilities. If the IFrame API is used, set the documented origin parameter to the Folio origin.
- Do not insert provider-returned HTML directly. Use a strict sanitizer/renderer with fixtures for unexpected tags, event attributes, URL schemes, protocols, origins and script payloads. If safe embedding is uncertain, show the canonical source link.
- Preserve a link-only state for private, deleted, region-blocked, rate-limited, malformed or temporarily unavailable posts.

### 7. Operational controls

- Provide a feature-level kill switch that stops capture resolution and leaves Stage 1 links accessible.
- Use bounded queue depth, worker concurrency, API budgets, response sizes, timeouts and retry counts.
- Track success/failure counts, provider 429s, rejected destinations, redirect attempts, latency and queue age. Do not log raw provider embed HTML or unnecessary post content.
- Keep provider data retention limited to what the current provider contract permits. Record a fetch timestamp and define a refresh/expiry policy before storing any response-derived data.
- Ensure removal deletes response-derived metadata as well as the capture record, while leaving the source post untouched.

## Threat model

| Threat | Control |
|---|---|
| SSRF from pasted URL or database tampering | Canonical parser, fixed provider enum, constant API origins/paths, no source-page fetch |
| DNS rebinding or internal-address resolution | Controlled DNS, A/AAAA validation, IP pinning at connection time, deny special ranges |
| Redirect to an internal or unapproved host | Redirects disabled; all 3xx responses fail closed |
| Compromised worker reaching arbitrary services | Worker on internal-only network, no external interface, proxy-only connectivity, no /library mount |
| Compromised gateway abusing its external interface | Minimal pinned proxy, exact allowlist, host-level egress firewall, no database-network attachment, credentials or data mounts |
| XSS via provider embed HTML | Strict typed response parsing, provider-specific sanitizer/renderer, CSP, link-only fallback |
| Provider quota exhaustion | Deduplication, per-endpoint rate limiter, bounded queue, 429-aware backoff |
| Privacy leakage on page load | Click-to-load YouTube player, no autoplay, explicit disclosure, minimal browser CSP |
| Accidental local media ingestion | No image/source FK, no library mount, no media requests or filesystem writes |

## Alternatives considered

### Fetch provider links directly from the app or indexing worker

Rejected. The app is the user-facing web process, and the indexing worker has read access to the entire configured image library. Adding external fetch behavior to either increases the blast radius and couples unrelated work.

### Give a new capture worker a normal bridge network

Rejected. An ordinary bridge has external connectivity. It does not provide destination filtering, even if application code currently uses only a fixed host.

### Attach the capture worker to both internal and external networks

Rejected. Compose explicitly warns that a service attached to an internal and non-internal network can still reach the internet through the non-internal one.

### Fetch arbitrary URLs after a hostname regex check

Rejected. User-controlled hostnames, redirects, DNS rebinding, IP-literal encodings and unchecked second DNS lookups are a classic SSRF boundary failure.

### Scrape provider HTML or download images/video

Rejected. This bypasses supported provider contracts, adds unpredictable markup and creates policy/copyright and local-storage risks.

### Keep Stage 1 link-only indefinitely

Accepted fallback. If provider terms, egress enforcement or safe embed rendering cannot be verified, leave Stage 1 working and do not activate Stage 2.

## Consequences

- Stage 2 adds an independently deployable capture worker and egress gateway, Compose network changes, a restricted database principal, provider contract fixtures, embed CSP and more operational controls.
- The added boundary makes the trust path explicit but is not a substitute for Docker-host firewall verification or the separate application ingress/secrets work in ADR-001.
- Provider outages, rate limits, private posts and policy changes degrade to usable link-only cards.
- The current app and indexing-worker egress posture remains governed by Docker readiness Phase 3 / ADR-001; this ADR does not claim to solve their existing general bridge egress.
- Until this ADR is explicitly accepted and the acceptance checks below pass, Stage 2 implementation and all provider network calls remain blocked.

## Review and acceptance

The repository owner must explicitly accept this ADR after reviewing:

- [ ] The capture worker has no /library mount, host network, published port, Docker socket or non-internal network attachment; it joins only capture_data and capture_proxy, both internal.
- [ ] Compose tests prove the capture worker can reach MariaDB only over capture_data, the egress gateway only over capture_proxy, cannot reach the gateway's database path, and cannot connect directly to public IPs.
- [ ] Gateway tests cover exact-host allowlists, blocked ports, IP literals, private/reserved IPv4 and IPv6, DNS rebinding, redirect responses, timeout and response-size limits.
- [ ] Host firewall / egress enforcement for the gateway is documented and tested on the supported Docker hosts.
- [ ] A separate least-privilege capture database principal cannot query or modify image, source or project records.
- [ ] Exact official Instagram and Threads endpoint paths, request schemas, quotas and data-retention rules are verified from current primary documentation; the Threads path must not be inferred from generic oEmbed or Instagram references.
- [ ] If YouTube lookup is enabled, the owner accepts the additional `www.googleapis.com:443` egress origin and a worker-only Data API key; the fixed `videos.list` request and fail-closed MFK behavior are tested.
- [ ] YouTube MFK status storage is bounded to the approved refresh/expiry policy and never exceeds the 30-calendar-day Non-Authorized API Data limit; removal deletes the capture's derived status.
- [ ] Folio's YouTube API-client privacy policy, terms agreement, YouTube Terms link, Google Privacy Policy link and user-facing disclosure are implemented before YouTube API features are available.
- [ ] MFK=true, unknown, stale, inaccessible, rate-limited or quota-exhausted YouTube videos remain link-only unless a separately reviewed compliant player path is accepted.
- [ ] Provider embed output never reaches an unsafe HTML sink; sanitizer/CSP fixtures cover malicious and malformed payloads.
- [ ] The link-only fallback and capture deletion behavior remain available if any provider is blocked or disabled.
- [ ] Docker readiness ADR-001 is separately reviewed and accepted where its Phase 3 network/secrets changes are prerequisites.

**Acceptance does not authorize public ingress, broaden the existing app's outbound access, or permit media downloading.**
