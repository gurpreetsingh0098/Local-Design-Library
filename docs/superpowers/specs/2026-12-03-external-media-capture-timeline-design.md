# External media capture and visual Timeline

**Status (2026-12-03):** Active workstream. Stage 1 link-only capture shipped in PR #212 (`0eb2b90`). Provider resolution, embeds and the media-led Timeline wall remain gated by current provider-policy and network-safety review. This is not a new Folio redesign phase.

## Intent

Let the library owner save public Instagram, Threads and YouTube URLs into Folio, revisit them in a visual, time-ordered Timeline, and remove saved captures cleanly. The experience should feel like a media wall rather than a plain bookmark list: provider-owned post embeds can show Instagram/Threads images, carousels and videos, while YouTube videos use the official player.

A capture is a saved reference to content hosted by another platform. It is not a copy of that platform's media and it is not an image discovered in the user's mounted local library.

## Product decisions

1. **Keep captures separate from the local image catalogue.** The existing sources, images, scan queue and project_images model represents read-only folders mounted at /library. A social post must not be inserted as a fake local image, create a source folder, or change local gallery counts, filters, indexing or palette analysis.
2. **Make Timeline a first-class, separate view.** A dedicated /timeline page owns saved external links. It uses an image-led masonry wall, platform identity, capture date and an explicit source link. It does not replace the local-library homepage or mix remote posts into the local image gallery.
3. **Render media at its source; do not download it.** Instagram and Threads use their current official public-post embed mechanisms. YouTube uses the standard official embedded player. Media remains hosted and controlled by the platform. The visual wall is therefore a wall of provider-rendered content, not an offline media archive.
4. **Removal is a real lifecycle action.** Every saved card has an accessible Remove action. Confirm permanent removal, then delete only Folio-owned capture records and any Folio-owned derived data. Do not issue a delete request to the platform and never touch /library files.
5. **Public content only.** The first release does not authenticate to social accounts, use browser cookies, bypass private profiles, scrape private pages, defeat access controls, or fetch arbitrary media URLs from user input or provider payloads.
6. **Do not invent unavailable metadata.** The saved date is always known locally. Original publish time, author and caption appear only when returned through the current approved provider response. If a post is private, deleted, region-blocked, unsupported or temporarily unavailable, show a useful link-only fallback and preserve the source URL.

## Supported provider behavior and policy boundaries

### Instagram and Threads

Use Meta's current official oEmbed APIs for public posts. Meta's current Graph API documentation says tokenless access applies to both Threads oEmbed and Instagram oEmbed from 15 June 2026, with a limit of 1,000 calls per endpoint per hour for tokenless use. The same documentation says author_name, author_url and the legacy thumbnail fields were removed from oEmbed responses from 3 November 2025. See [Meta Graph API — oEmbed Post](https://developers.facebook.com/docs/graph-api/reference/oembed-post/) and [Meta Graph API — Instagram oEmbed](https://developers.facebook.com/docs/graph-api/reference/instagram-oembed).

The current Instagram oEmbed reference documents html, provider_name, provider_url, type, version and width; it requires a public post URL. Do not build the card layout around thumbnail_url, author_name or other removed response fields. Verify the current Threads endpoint and response schema against Meta's live documentation when implementing the adapter; do not infer a URL or response contract from Instagram's endpoint name.

Treat returned embed markup as untrusted data even when it comes from the official API. The adapter must convert the provider response into a small typed record and a locally authored safe embed representation. Do not store or directly execute arbitrary returned HTML, scripts, inline event handlers, srcdoc, or arbitrary iframe URLs. Allow only explicitly reviewed provider origins and the minimum markup/attributes required by the current official embed contract. If a response cannot be safely represented, render a normal source link instead.

The provider owns the embedded post's media rendering. A public carousel or video can appear inside the official embed when that post and embed remain available; Folio must not assume the API supplies a reusable image, thumbnail or individual attachment URL.

### YouTube

Parse supported public YouTube watch, short-link, Shorts and (if verified) live-video URL shapes into a canonical video ID. Display the video through the official YouTube IFrame player, using the normal embed endpoint and player behavior. See [YouTube embedded player parameters](https://developers.google.com/youtube/player_parameters).

Do not use yt-dlp, page scraping, hidden endpoints, browser cookies, direct media-file URLs or third-party downloaders. YouTube's [API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) prohibit downloading, importing, backing up, caching or storing copies of YouTube audiovisual content without prior written approval, and prohibit offline playback. Do not cache YouTube thumbnails as local image files, strip player controls/branding/ads, autoplay, or otherwise alter the standard player. A YouTube card is a player/link card, not a locally stored video.

The first link-only implementation does not need the YouTube Data API. Before enabling an embedded video, the current YouTube Developer Policies require the API Client to look up that video's Made For Kids status. Google's [official guide](https://developers.google.com/youtube/data/guides/made_for_kids_status) specifies a Data API v3 `videos.list` request with the canonical video ID and `part=id,status`, then reading `status.madeForKids`. For the proposed fail-closed behavior, only an explicit `false` permits an embed; true, missing, stale or unavailable results remain link-only. The public-data request needs an operator-configured API key and adds the exact `www.googleapis.com:443` egress destination. The key must remain server-side and worker-scoped. Treat the resulting MFK status as Non-Authorized API Data, retain only the Boolean and check time, and refresh/delete within the policy's 30-calendar-day maximum (the Stage 2 plan proposes a 24-hour freshness window). Before using YouTube API Services, Folio must also meet the required YouTube Terms and privacy-policy notice/acceptance obligations. Keep YouTube link-only if the Data API secret, additional egress, privacy/terms flow or compliant MFK handling is not approved and implemented.

## Timeline interaction model

- An Add link action accepts one URL at a time and identifies the supported provider before saving.
- Validate and canonicalize only known public URL patterns for the supported providers. Reject unknown hosts, non-HTTPS schemes, credentials embedded in URLs, unexpected ports, malformed or oversized values, and unsupported URL forms.
- Duplicate saves resolve to the existing capture based on a provider-scoped canonical identity; they do not create duplicate wall cards.
- The default timeline order is newest saved first (captured_at). Show an original publish date separately only when the provider explicitly supplies it. Never pretend a capture date is a publish date.
- The wall uses responsive masonry cards with reserved media space, lazy loading, stable layout and no autoplay. Third-party embeds should load only when near the visible viewport or after an explicit user action, using the provider's supported mechanism.
- Each card shows provider identity, a safe source link, saved date, available metadata and an obvious Remove action. Provider content may render an image, carousel or video inside its own official embed. A link-only fallback remains useful when embedding is unavailable.
- Removing a capture requires confirmation and deletes the capture record and its dependent Folio metadata. It must not delete or alter anything on Instagram, Threads, YouTube or inside /library.
- The first release does not add captures to project_images. Linking captures to projects is a later, separately scoped relationship so local image-project assumptions remain intact.

## Security, privacy and reliability constraints

- Never fetch a user-supplied URL as a generic server-side URL. Parse it first, then call only a fixed provider API origin through an adapter. Do not follow arbitrary redirects; validate any redirect and every origin before continuing.
- Do not trust media, embed or thumbnail URLs returned inside provider JSON/HTML. Never fetch those URLs server-side. A browser embed may load only the reviewed provider origin required by the official player/embed contract.
- Bound request time, response bytes, redirect count, concurrent work, retries and provider rate. Apply application-level rate limits and deduplicate before making provider API calls.
- Run provider resolution in a separate least-privilege capture worker, without a /library mount and without access to the image-indexing filesystem. Give it only the database permissions and fixed outbound provider access that it requires. Do not extend the existing index worker's privileges to external content retrieval.
- Coordinate outbound network restrictions with Docker readiness Phase 3 / ADR-001 and proposed [ADR-002 — Restricted provider egress](../../decisions/ADR-002-capture-provider-egress.md). The capture worker must have no direct external route, no /library mount and access only to fixed provider origins through an approved gateway. Stage 2 remains disabled until ADR-002 is explicitly accepted and tested. Do not broaden internet egress or expose the app publicly as an incidental part of this feature.
- Enforce authentication and CSRF protection for create, retry, refresh and remove actions. Render metadata and user-entered notes as text, never raw HTML.
- Lazy embeds must have meaningful accessible titles and keyboard-reachable controls. Keep visible loading, unavailable and error states; provide a source link even when the embed fails.
- Keep provider tokens/API keys out of the browser, logs, database rows and repository. Tokenless Meta access is preferred for the first public-post implementation where the current policy permits it.
- Provider rules and API versions change. Re-check each provider's current policy, endpoint, response schema, rate limits and permitted retention immediately before implementing or changing an adapter.

## Non-goals for the first release

- Downloading or mirroring Instagram, Threads or YouTube videos, images, carousels or thumbnails into Folio.
- Capturing private posts, using account sessions/cookies, scraping platform pages, or bypassing login/region/age restrictions.
- Broad arbitrary-URL bookmarking or general-purpose web scraping.
- Treating remote embeds as local images or including them in local folder scans, palette search, source counts or local filesystem backups.
- Project membership for captures, comments, reactions, social publishing, automatic background refresh of every saved item, or third-party cloud storage.

## Approval and implementation gates

This design is approved as the working product direction under the user's request to prioritize link capture and a visual Timeline. Stage 1 link-only capture is shipped. Stage 2 provider resolution and embeds remain blocked pending explicit owner acceptance of [ADR-002 — Restricted provider egress](../../decisions/ADR-002-capture-provider-egress.md), acceptance of applicable ADR-001 / Docker readiness Phase 3 changes, host-level egress verification and provider-specific policy checks. See the [Stage 2 egress plan](../plans/2026-12-03-capture-provider-egress-and-stage2.md). Do not enable provider calls before these gates. Retain the source-link fallback whenever a provider will not expose media through its supported embed path.
