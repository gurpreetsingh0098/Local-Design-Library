import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

test('one canonical Folio product roadmap is linked from repository entry points', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const agents = read('AGENTS.md');
  const readme = read('README.md');

  assert.match(roadmap, /## 2\. Canonical product redesign plan — Phases 0–6/);
  assert.match(agents, /docs\/roadmap\/MASTER-ROADMAP\.md/);
  assert.match(readme, /docs\/roadmap\/MASTER-ROADMAP\.md/);
  assert.match(roadmap, /## 3\. Docker-only deployment and production-readiness workstream/);
  assert.match(roadmap, /## 4\. TypeScript migration plan/);
  assert.match(roadmap, /## 5\. Repository quality and test-quality plan/);
});

test('verified main baseline records inspector navigation and the superseding fade-only motion decision', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const checkpoint = read('docs/DEVELOPMENT-CHECKPOINT.md');

  assert.match(roadmap, /Repository baseline:\*\* `main` at `32c200355c9171132257fd6f1f8e1952d43b5c34`/);
  assert.match(roadmap, /PR #395[\s\S]*?7a53d42b315479425b68fabaa762a2381111cb84/);
  assert.match(roadmap, /inspector full-ID neighbor lookup is \*\*RESOLVED — VERIFIED in PR #387\*\*/);
  assert.match(checkpoint, /Latest verified main:\*\* `32c200355c9171132257fd6f1f8e1952d43b5c34`/);
  assert.match(checkpoint, /P1-INSPECTOR-SHARED-TRANSITION/);
  assert.match(checkpoint, /P1-INSPECTOR-MORPH-QUALITY[\s\S]*?PR #398[\s\S]*?MERGED — VERIFIED/);
  assert.match(roadmap, /PR #398[\s\S]*?d2adaaa23660a7e2ebff5b232f984a480d44b56d/);
  assert.match(checkpoint, /P1-INSPECTOR-FADE[\s\S]*?PR #399[\s\S]*?MERGED — VERIFIED/);
  assert.match(roadmap, /Owner-approved inspector motion change — MERGED — VERIFIED[\s\S]*?353a8fb9ae95f3cf292f52601c0ec9f47e90a970[\s\S]*?180ms opacity-only ease-in-out fade/);
  assert.match(checkpoint, /P1-INSPECTOR-KEYSET[\s\S]*?COMPLETED — VERIFIED[\s\S]*?PR #387/);
});

test('latest coordinator close-outs record the inspector runtime correction and Phase 6 sidebar touch targets', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const checkpoint = read('docs/DEVELOPMENT-CHECKPOINT.md');

  assert.match(checkpoint, /P1-INSPECTOR-THUMBNAIL-FAILURE-ORDERING[\s\S]*?PR #410[\s\S]*?COMPLETED — VERIFIED[\s\S]*?15117185194d3f33d7b0c6fc93fbc16a80270e80/);
  assert.match(checkpoint, /P6-SIDEBAR-PROJECT-TOUCH-TARGETS[\s\S]*?PR #409[\s\S]*?COMPLETED — VERIFIED[\s\S]*?6ed333a7f302bd66337dab8ae6274de324cb5d37/);
  assert.match(roadmap, /Phase 6 coarse-pointer sidebar project controls — MERGED — VERIFIED[\s\S]*?PR #409[\s\S]*?6ed333a7f302bd66337dab8ae6274de324cb5d37/);
  assert.match(roadmap, /PR #410's test-only inspector thumbnail-failure ordering correction/);
});

test('smart global search foundations are tracked separately from the not-yet-integrated combobox UI', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const plan = read('docs/superpowers/plans/2026-12-07-folio-smart-search-combobox.md');

  assert.match(roadmap, /Smart global-search combobox — IN PROGRESS \(foundation packets; UI integration not started\)/);
  assert.match(roadmap, /PR #402[\s\S]*?PR #403[\s\S]*?p95 32\.98ms[\s\S]*?100k\/500k/);
  assert.match(plan, /\*\*Status:\*\* IN PROGRESS — FOUNDATION PACKETS \(UI NOT INTEGRATED\)/);
  assert.match(plan, /separate from redesign Phase 6/);
  assert.match(plan, /PR #402[\s\S]*?all passed on this exact head/);
  assert.match(plan, /PR #403/);
  assert.match(plan, /runtime workflow rerun attempt 2/);
  assert.match(plan, /p95 32\.98ms/);
  assert.match(plan, /100k\/500k/);
  assert.match(plan, /Steps 3–5 — NOT STARTED/);
  assert.match(plan, /up to 20 saved searches/);
  assert.match(plan, /up to 8 recent queries/);
  assert.match(plan, /Only query text is saved/);
  assert.match(plan, /Do not add AI\/LLM calls/);
});

test('Phase 5 uses automated acceptance and Phase 6 is not blocked by human sign-off', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const acceptance = read('docs/superpowers/acceptance/2026-11-25-folio-phase-5-manual-acceptance.md');
  const continuity = read('docs/DEVELOPMENT-CONTINUITY.md');
  const agents = read('AGENTS.md');

  assert.ok(roadmap.includes('Master redesign Phase 5:** implementation slices merged; use existing automated Chromium'));
  assert.ok(roadmap.includes('Master redesign Phase 6:** in progress — all five approved cross-phase visual refinements are now merged and verified'));
  assert.ok(roadmap.split('\n').some((line) => line.startsWith('- **Approved cross-phase visual refinement — MERGED — VERIFIED:** [thumbnail Blur Fade and layered elevation]')));
  assert.ok(!roadmap.includes('Status: VERIFIED — NOT MERGED — PR #331'));
  assert.match(roadmap, /Master redesign Phase 6:\*\* in progress — all five approved cross-phase visual refinements are now merged and verified/);
  assert.ok(roadmap.includes('thumbnail Blur Fade and layered elevation'));
  assert.match(acceptance, /REFERENCE ONLY — automated PR gates are authoritative/);
  assert.ok(acceptance.includes('Optional owner observations (not a gate)'));
  assert.match(acceptance, /must not block a PR, merge or Phase 6/);
  assert.match(continuity, /AI-led implementation, review and automated verification/);
  assert.match(continuity, /They do not block a PR, merge or phase transition/);
  assert.match(agents, /Human review is not a routine gate/);
  assert.doesNotMatch(roadmap, /Do not begin Phase 6 before.*manual/i);
  assert.match(roadmap, /Cross-phase QA tranche/);
});

test('approved Phase 6 visual plans follow the colour-swatch-first priority', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const swatches = read('docs/superpowers/plans/2026-12-07-folio-circular-color-swatch-system.md');
  const radio = read('docs/superpowers/plans/2026-12-07-folio-radio-selection-motion.md');
  const checkbox = read('docs/superpowers/plans/2026-12-07-folio-checkbox-selection-motion.md');
  const carousel = read('docs/superpowers/plans/2026-12-07-folio-category-carousel-refinement.md');
  const imageReveal = read('docs/superpowers/plans/2026-12-07-folio-image-reveal-and-elevation.md');

  assert.ok(roadmap.includes('### Phase 6 implementation order'));
  assert.match(roadmap, /category-chip carousel alignment and edge treatment/);
  assert.ok(roadmap.includes("PR #329"));
  assert.match(roadmap, /category-chip carousel alignment and edge treatment/);
  assert.match(carousel, /\*\*Status:\*\* MERGED — VERIFIED/);
  assert.ok(imageReveal.includes('**Status:** MERGED — VERIFIED'));
  assert.ok(roadmap.split('\n').some((line) => line.startsWith('**Status: MERGED — VERIFIED — PR #325.** [Circular colour swatches and inline selection')));
  assert.ok(!roadmap.includes('Status: IN PROGRESS — IMPLEMENTATION ON `feat/phase-6-circular-swatches-20261207`'));
  assert.match(roadmap, /Phase 4 production Button adapter pilot — STOPPED — NOT ACCEPTED/);
  assert.ok(roadmap.includes("PR #331"));
  assert.match(radio, /\*\*Status:\*\* MERGED — VERIFIED/);
  assert.match(checkbox, /\*\*Status:\*\* MERGED — VERIFIED/);
  assert.ok(roadmap.includes('1. Circular colour swatches'));
  for (const plan of [swatches, radio, checkbox, carousel, imageReveal]) {
    assert.match(plan, /no human sign-off is required|human sign-off.*not required|non-blocking/i);
    assert.doesNotMatch(plan, /Phase 5 manual acceptance gate is complete and reviewed/i);
  }
});

test('Architecture Workstream A4 records Linux verification and the outstanding Windows host gate', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const checkpoint = read('docs/DEVELOPMENT-CHECKPOINT.md');

  assert.match(roadmap, /Architecture Workstream A4 — Linux implementation verified; Windows host acceptance pending/);
  assert.match(roadmap, /Keep #277 draft until this gate is recorded/);
  assert.match(roadmap, /b9776d0f2611bca2921ea3b56896a7c07b6edf5a/);
  assert.match(checkpoint, /PR #277 remains OPEN \/ DRAFT/);
  assert.match(checkpoint, /owner-run Windows Docker Desktop file-watcher acceptance/);
});

test('Phase 4 production Button adoption remains gated after the failed Web Awesome accessibility pilot', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const pilot = read('docs/superpowers/plans/2026-12-07-folio-phase4-button-pilot.md');

  assert.match(roadmap, /tests-only real-app Nunjucks\/HTMX \+ React renderer-contract baseline merged in \[PR #341\]/);
  assert.match(pilot, /real-app renderer-contract baseline MERGED in PR #341/);
  assert.match(pilot, /PR #341 was merged on 2026-12-08/);
  assert.doesNotMatch(pilot, /PR #341 remains draft|draft PR #341/);
  assert.match(roadmap, /Phase 4 production Button adapter pilot — STOPPED — NOT ACCEPTED/);
  assert.match(roadmap, /PR #405.*closed unmerged/);
  assert.match(roadmap, /issue #407/);
  assert.match(roadmap, /actual focusable button.*aria-expanded/);
  assert.match(roadmap, /native-backed controls/);
  assert.match(pilot, /production adapter pilot remains NOT STARTED/);
});

test('Phase 4 recovery checkpoint reconciles integrated foundation slices and retained source drafts', () => {
  const checkpoint = read('docs/DEVELOPMENT-CHECKPOINT.md');

  assert.match(checkpoint, /P4-T6-ASSURANCE[\s\S]*?COMPLETED[\s\S]*?PR #376 merged/);
  assert.match(checkpoint, /P4-RECOVERY-SET[\s\S]*?PR #378/);
  assert.match(checkpoint, /P4-BACKUP-CONTRACTS[\s\S]*?PR #380/);
  assert.match(checkpoint, /P4-SETTINGS-VIEWS[\s\S]*?PR #381/);
  assert.match(checkpoint, /Keep pruning disabled/);
  assert.match(checkpoint, /no independent workers are claimed or marked running/);
});

test('Docker-only production readiness is a first-class master-roadmap workstream', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const docker = read('docs/deployment/docker.md');
  const dockerPlan = read('docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md');
  const compose = read('compose.yaml');
  const worker = read('scripts/index-worker.ts');
  const typescript = read('docs/superpowers/plans/2026-11-24-typescript-migration-audit-and-phases.md');

  assert.match(roadmap, /## 3\. Docker-only deployment and production-readiness workstream/);
  assert.match(roadmap, /Docker Compose is the only supported application deployment path/);
  assert.match(roadmap, /\| 0 \| Audit existing runtime paths and establish Docker-only policy \| \*\*Complete\*\*/);
  assert.match(roadmap, /\| 1 \| Complete production Docker runtime with an indexing\/visual-analysis worker \| \*\*Implementation merged; local backup\/restore acceptance owner-reported complete\*\*/);
  assert.ok(roadmap.includes('| 2 | Retire native Windows and shared-hosting deployment paths | **Merged** | PR #177 merged on 2026-12-02'));
  assert.match(roadmap, /PR #176 merged on 2026-12-02/);
  assert.match(roadmap, /owner confirmed successful backup and restore of the MariaDB catalog and original image folders using the previously supplied commands/);
  assert.doesNotMatch(roadmap, /local Docker-host restore drill remains \*\*Not run\*\*/);
  assert.match(docker, /## Original image-library backup and restore/);
  assert.match(docker, /Robocopy/);
  assert.match(docker, /rsync/);
  assert.ok(roadmap.includes("| 3 | Production network and secret boundary | **Tasks 1–3 MERGED — VERIFIED"));
  assert.ok(roadmap.includes("| 4 | Data durability and recovery | **IN PROGRESS — Tasks 1–6 MERGED — VERIFIED; Task 7 management surface PARTIALLY IMPLEMENTED — PR #412 DRAFT; operator recovery acceptance remains open**"));
  assert.ok(roadmap.includes("PR #412"));
  assert.ok(roadmap.includes("a21e584ba2052fc72398e9fbbcc920e91f40da93"));
  assert.ok(roadmap.includes("34be6874ecb91ca3a5ea7de77297096f5332d2a8"));
  assert.ok(roadmap.includes("five-component"));
  assert.ok(roadmap.includes("Automatic host-pending verification remains Database-only"));
  assert.match(roadmap, /oldest-first bounded scheduled-ID query/i);
  assert.ok(roadmap.includes("Website-triggered live restore stays blocked"));
  assert.ok(roadmap.includes("no-Docker-socket design"));

  assert.match(roadmap, /\| 5 \| Reproducible image build and release \| \*\*Planned\*\*/);
  assert.match(roadmap, /\| 6 \| Operations and streamlined development workflow \| \*\*Planned\*\*/);
  assert.match(roadmap, /Public production-readiness exit gate/);
  assert.match(roadmap, /one-time legacy catalog cutover/i);
  assert.match(roadmap, /owner separately confirmed the one-time legacy catalog cutover complete on 2026-12-04/);
  assert.match(roadmap, /one-time Windows catalog exporter, SQLite importer and source-path remapper were retired/i);
  assert.match(dockerPlan, /Phase 2 — Retire native Windows and shared-hosting deployment/);
  assert.ok(dockerPlan.includes('Implementation merged in PR #177 on 2026-12-02'));
  assert.ok(dockerPlan.includes('Phase 0 baseline'));
  assert.ok(dockerPlan.includes('P0 — resolved'));
  assert.ok(dockerPlan.includes('Phase 3 — Production network and secret boundary'));
  const ingressAdr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  assert.ok(ingressAdr);
  assert.ok(ingressAdr.includes('uid`, `gid` and `mode` fields'));
  assert.ok(ingressAdr.includes('source file\'s Linux owner, group, mode and ACL govern access'));
  assert.ok(read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md'));
  assert.match(docker, /Docker Compose is the only supported way to run or deploy Folio/);
  assert.match(docker, /indexing worker/);
  assert.match(compose, /^  worker:/m);
  assert.match(worker, /SIGTERM/);
  assert.match(roadmap, /TypeScript migration:\*\* implementation Phases 0–7 are merged/);
  assert.match(roadmap, /historical implementation plan's status header and residual checklist were reconciled in PR #192/);
  assert.doesNotMatch(roadmap, /Update the old status header/);
  assert.match(typescript, /Audit Phase 0 and implementation Phases 1–7 are complete and merged/);
  assert.doesNotMatch(roadmap, /there is no remaining Docker deployment implementation phase/i);
});

test('historical phase records agree with merged implementation status', () => {
  const gallery = read('docs/superpowers/plans/2026-11-25-folio-phase-3-gallery-filters-density.md');
  const quality = read('docs/development/repository-quality-gates.md');
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');

  assert.match(gallery, /\[x\] Run the full check and inspect generated synchronization/);
  assert.match(gallery, /\[x\] Open and merge PR #95/);
  assert.match(quality, /Phase 3 \(testing quality\) remains an incremental workstream/);
  assert.match(roadmap, /Phase 3 remains an incremental testing-quality workstream/);
  assert.match(roadmap, /gallery plan's implementation tasks and PR record are already marked complete against PR #95/);
  assert.doesNotMatch(roadmap, /unchecked verification.*boxes are stale/);
});

test('Phase 3 plan keeps ingress ports and the exact proxy trust boundary consistent', () => {
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  assert.match(plan, /Caddy host ports 80\/443 bind to loopback by default/);
  assert.match(plan, /127\.0\.0\.1:80/);
  assert.match(plan, /127\.0\.0\.1:443/);
  assert.doesNotMatch(plan, /\b(?:8080|8443)\b/);
  assert.match(plan, /FOLIO_PROXY_SUBNET.*network addressing only.*not an Express trust range/i);
  assert.match(plan, /TRUST_PROXY.*exact.*FOLIO_PROXY_IP/);
  assert.doesNotMatch(plan, /proxy IP\/subnet/i);
  assert.match(plan, /Commit Task 3/);
  assert.doesNotMatch(plan, /Task 4/);
});

test('Phase 3 secret guidance distinguishes Linux permissions from Windows Docker Desktop ACLs', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  assert.match(adr, /Linux with Docker Engine/);
  assert.match(adr, /Windows with Docker Desktop using Linux containers/);
  assert.match(adr, /do not assume a Linux container UID\/GID maps to a Windows account/i);
  assert.match(adr, /Docker Desktop check is a host-specific acceptance item/);
  assert.match(plan, /separate Docker Desktop for Windows acceptance check/i);
  assert.match(plan, /do not assume Linux UIDs\/GIDs map to Windows accounts/i);
});

test('Phase 3 ingress plan covers forwarded-header spoofing and Caddy hardening', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  for (const header of ['X-Forwarded-For', 'X-Forwarded-Host', 'X-Forwarded-Proto']) {
    assert.ok(plan.includes(header), `missing ${header} spoofing coverage`);
  }
  assert.match(plan, /disposable echo upstream/);
  assert.match(plan, /backend-only peer/);
  assert.match(plan, /unconfigured Host/);
  assert.match(adr, /Run it as a non-root numeric UID\/GID/);
  assert.match(adr, /read-only root filesystem/);
  assert.match(adr, /drop all Linux capabilities/);
  assert.match(adr, /NET_BIND_SERVICE/);
  assert.match(plan, /no Docker socket/);
  assert.match(plan, /no admin API publication/);
});


test('Phase 3 ingress address configuration fails closed for invalid or unsafe IPv4 values', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  assert.match(plan, /strict IPv4 CIDR/);
  assert.match(plan, /valid IPv4 address/);
  assert.match(plan, /gateway or Caddy IP outside the subnet/);
  assert.match(plan, /neither equal to the network nor broadcast address/);
  assert.match(plan, /Caddy IP equal to the configured gateway/);
  assert.match(plan, /host, VPN and existing Docker routes/);
  assert.match(plan, /malformed IPv4\/CIDR values/);
  assert.match(adr, /IPv4 CIDR/);
  assert.match(adr, /reject malformed values/);
  assert.match(adr, /Caddy address equal to the gateway/);
});


test('Phase 3 secret handling requires production file secrets and limits maintenance credential exposure', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  assert.match(plan, /production requires the file form and rejects direct environment values/i);
  assert.match(plan, /strict UTF-8/);
  assert.match(plan, /reject empty or multi-line values/);
  assert.match(plan, /conflict when both forms are present/i);
  assert.match(plan, /MARIADB_ROOT_PASSWORD_FILE/);
  assert.match(plan, /short-lived MariaDB client option file/);
  assert.match(plan, /mode `0700`\/`0600`/);
  assert.match(plan, /`--defaults-file=<path>` as the first argument/);
  assert.match(plan, /Do not use `MYSQL_PWD`/);
  assert.match(plan, /not passed as an argument or `MYSQL_PWD` environment variable/);
  assert.match(adr, /direct secret environment values are rejected/i);
  assert.match(adr, /temporary permission-restricted client option file on tmpfs/);
  assert.match(adr, /avoid both password command-line arguments and `MYSQL_PWD`/);
});


test('Phase 3 Compose defaults and TLS ingress bind proxy trust to Secure cookies', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  assert.ok(plan.includes('SESSION_COOKIE_SECURE: "${SESSION_COOKIE_SECURE:-false}"'));
  assert.ok(plan.includes('TRUST_PROXY: "${TRUST_PROXY:-false}"'));
  assert.ok(plan.includes('FOLIO_PROXY_IP: "${FOLIO_PROXY_IP:-10.255.240.2}"'));
  assert.match(plan, /\.env\.example.*SESSION_COOKIE_SECURE=false.*TRUST_PROXY=false.*FOLIO_PROXY_IP/s);
  assert.ok(plan.includes('loopback HTTP: `TRUST_PROXY=false`, `SESSION_COOKIE_SECURE=false`'));
  assert.ok(plan.includes('Caddy TLS ingress: `TRUST_PROXY` equals the exact static `FOLIO_PROXY_IP`'));
  assert.match(plan, /reject every mismatched pair/i);
  assert.match(plan, /proxy trust and cookie security fail closed as one configuration/);
  assert.match(plan, /mismatched combinations fail before the app listens/);
  assert.match(adr, /supported pairs are loopback HTTP/);
  assert.match(adr, /App startup rejects mismatched or partial configurations/);
});


test('Phase 3 ingress network keeps ACME egress available and documents the app egress limit', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  assert.match(plan, /ingress bridge must retain outbound DNS\/HTTPS connectivity/);
  assert.match(plan, /do not set Compose.*internal: true.*on it/);
  assert.match(plan, /app is dual-homed on ingress and backend, so it can still use the non-internal ingress network/);
  assert.match(plan, /public ACME reachability is a separate operator acceptance check/);
  assert.match(adr, /ingress network must remain a normal externally connected bridge/);
  assert.match(adr, /this Phase 3 topology does not provide outbound Internet isolation for the app/);
});


test('Docker readiness Phase 4 protects Caddy certificate and local CA private state', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const dockerPlan = read('docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md');
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const phase3Plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');

  assert.ok(roadmap.includes("| 4 | Data durability and recovery | **IN PROGRESS — Tasks 1–6 MERGED — VERIFIED; Task 7 management surface PARTIALLY IMPLEMENTED — PR #412 DRAFT; operator recovery acceptance remains open**"));
  assert.match(roadmap, /Caddy volume recovery/);
  assert.match(dockerPlan, /Caddy's persistent `\/data` and `\/config` volumes/);
  assert.match(dockerPlan, /managed certificate private keys and the local CA root key/i);
  assert.match(dockerPlan, /encrypt the archive at rest and restrict access/i);
  assert.match(dockerPlan, /restore Caddy `\/data` and `\/config` before enabling ingress/i);
  assert.match(dockerPlan, /client re-trust procedure/i);
  assert.match(adr, /Caddy `\/data` contains managed certificate private keys and the local CA root private key/i);
  assert.match(phase3Plan, /Caddy `\/data` is sensitive key storage, not a disposable cache/i);
});


test('Phase 3 ingress IPAM pins an explicit gateway distinct from the Caddy address', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');

  assert.match(plan, /FOLIO_PROXY_GATEWAY=10\.255\.240\.1/);
  assert.match(plan, /FOLIO_PROXY_SUBNET=10\.255\.240\.0\/24/);
  assert.match(plan, /FOLIO_PROXY_IP=10\.255\.240\.2/);
  assert.match(plan, /gateway must be explicit in Compose/);
  assert.match(plan, /gateway and Caddy IP to be distinct usable addresses inside the subnet/);
  assert.match(plan, /gateway omission/);
  assert.match(adr, /explicit valid IPv4 gateway/);
  assert.match(adr, /do not rely on Docker's gateway auto-selection/);
  assert.match(adr, /Caddy address equal to the gateway/);
  assert.match(roadmap, /explicit IPv4 IPAM validation, service-scoped secrets, exact proxy\/cookie pairing, ACME egress/);
  assert.match(roadmap, /local-CA client trust procedures/);
});


test('Phase 3 local Caddy CA is trusted by clients, not installed by the container', () => {
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md');
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');

  assert.match(plan, /global `skip_install_trust` option/);
  assert.match(plan, /export only `root\.crt`/);
  assert.ok(plan.includes('docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt')) ;
  assert.match(plan, /certutil -hashfile .* SHA256/);
  assert.ok(plan.includes('certutil -addstore -f "ROOT"'));
  assert.ok(plan.includes('sudo update-ca-certificates'));
  assert.ok(plan.includes('/data/caddy/pki/authorities/local/root.key'));
  assert.match(plan, /verify its SHA-256 fingerprint/);
  assert.match(plan, /Never copy or distribute `root\.key`/);
  assert.match(plan, /host\/browser\/client trust store/);
  assert.match(plan, /Public ACME certificates do not require local-root trust installation/);
  assert.match(plan, /Windows \(elevated terminal\): `certutil -addstore/);
  assert.match(plan, /Linux: `sudo install -m 0644/);
  assert.match(adr, /global `skip_install_trust` option/);
  assert.match(adr, /Never export or distribute `root\.key`/);
  assert.match(roadmap, /local-CA client trust procedures/);
});


test('Master roadmap baseline and Phase 3 implementation gate match current design decisions', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const readiness = read('docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md');
  const adr = read('docs/decisions/ADR-001-docker-ingress-and-file-secrets.md');

  assert.match(roadmap, /Repository baseline:\*\* `main` at `[0-9a-f]{40}`/);
  assert.match(roadmap, /Task 1 — file-backed credentials: MERGED — VERIFIED by Linux CI/);
  assert.match(roadmap, /Phase 3 Tasks 2–3.*MERGED — VERIFIED in PR #301/);
  assert.match(roadmap, /Phase 3 Tasks 2–3.*operator procedures/);
  assert.match(roadmap, /Complete Docker readiness Phase 4 — data durability and recovery/);
  assert.ok(roadmap.includes("| 3 | Production network and secret boundary | **Tasks 1–3 MERGED — VERIFIED"));
  assert.match(readiness, /Phase 3 Tasks 1–3 are MERGED — VERIFIED in PRs #299 and #301/);
  assert.match(readiness, /Task 2 — isolated Caddy ingress.*MERGED — VERIFIED/);
  assert.match(readiness, /Task 3 — operator setup, rotation and recovery.*MERGED — VERIFIED/);
  assert.match(readiness, /Keep public\/LAN ingress disabled/);
  assert.match(readiness, /operator exports only `root\.crt`/);
  assert.match(readiness, /Never export `root\.key`/);
  assert.match(adr, /^## Status\n\nAccepted/m);
  assert.match(adr, /Accepted by the owner on 2026-12-06/);
});


test('testing-quality documentation excludes retired native Windows manager tests and workflows', () => {
  const audit = read('docs/development/test-quality-audit.md');
  const quality = read('docs/development/repository-quality-gates.md');

  assert.match(audit, /native Windows manager\/build retirement was completed in PR #177/);
  assert.doesNotMatch(audit, /tests\/folio-manager-update\.test\.ts/);
  assert.doesNotMatch(audit, /optional (?:native )?Folio Manager (?:companion|build|utility)/i);
  assert.match(quality, /native Windows Folio Manager build\/runtime workflow was retired in PR #177/);
  assert.doesNotMatch(quality, /\| `Folio Manager Build` \|/);
  assert.doesNotMatch(quality, /Folio Manager workflow runs/);
  assert.doesNotMatch(quality, /optional Folio Manager build remains/i);
});

test('TypeScript migration completion does not retain retired Windows or owner-only Phase 5 gates', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const audit = read('docs/superpowers/plans/2026-11-24-typescript-migration-audit-and-phases.md');
  const migration = read('docs/superpowers/plans/2026-11-24-typescript-migration.md');

  assert.match(audit, /No unfinished TypeScript conversion remains/);
  assert.match(audit, /superseded by Docker-only runtime retirement in PR #177/);
  assert.match(migration, /Implementation Phases 1–7 are complete and merged/);
  assert.match(migration, /Docker readiness Phase 1/);
  assert.match(migration, /product-level automated acceptance/);
  assert.doesNotMatch(migration, /^- \[ \].*(?:MariaDB-backed scan|Windows folder-picker|Start\.bat|live desktop\/mobile browser|full local deployment)/m);
  assert.match(roadmap, /TypeScript migration:\*\* implementation Phases 0–7 are merged/);
});

test('Docker readiness Phase 4 starts after the Phase 3 prerequisites are verified', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const readiness = read('docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md');
  const plan = read('docs/superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md');

  assert.ok(roadmap.includes("| 4 | Data durability and recovery | **IN PROGRESS — Tasks 1–6 MERGED — VERIFIED; Task 7 management surface PARTIALLY IMPLEMENTED — PR #412 DRAFT; operator recovery acceptance remains open**"));
  assert.match(roadmap, /Phase 4 implementation plan/);
  assert.match(readiness, /Phase 4 implementation plan/);
  assert.match(plan, /Phase 3 dependency is satisfied/i);
  assert.match(plan, /Phase 4 remains in progress/i);
  assert.match(plan, /age encryption/i);
  assert.match(plan, /source image library.*independently/i);
  assert.match(plan, /Caddy.*\/data.*\/config/i);
  assert.match(plan, /Docker socket/i);
  const settingsPlan = read('docs/superpowers/plans/2026-12-06-folio-settings-backup-restore.md');
  const verifierAdr = read('docs/decisions/ADR-003-one-shot-backup-integrity-verifier.md');
  assert.match(settingsPlan, /## Task 8: Add isolated authenticated integrity verification/);
  assert.match(settingsPlan, /ADR-003.*ACCEPTED/);
  assert.match(settingsPlan, /ADR-004.*ACCEPTED/);
  assert.match(settingsPlan, /host-scheduled automatic verification/i);
  assert.match(verifierAdr, /^## Status\n\nAccepted/m);
  assert.match(verifierAdr, /dedicated, one-shot backup verifier/i);
  assert.match(verifierAdr, /ADR-004 subsequently accepts a 15-minute host-scheduled polling trigger/i);
  assert.match(verifierAdr, /Windows Docker Desktop \+ Task Scheduler acceptance remains an owner-run gate/i);
  assert.match(verifierAdr, /integrity only/i);
  assert.match(roadmap, /Scheduled database integrity verification — Linux host-scheduled runtime VERIFIED; Windows owner-host acceptance open/);
  assert.match(roadmap, /ADR-004[\s\S]*?15-minute Linux systemd \/ Windows Task Scheduler poll/i);
  assert.match(plan, /thumbnail.*regenerable/i);
  assert.match(plan, /retention.*disabled by default/i);
});


test('gallery toolbar and sidebar-control refresh is registered as a cross-phase plan', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const plan = read('docs/superpowers/plans/2026-12-03-folio-gallery-toolbar-sidebar-control-refresh.md');

  assert.match(roadmap, /Cross-phase refinement: gallery toolbar and sidebar controls/);
  assert.match(roadmap, /MERGED — VERIFIED in PR #229/);
  assert.match(plan, /\*\*Status:\*\* MERGED — VERIFIED in PR #229/);
  assert.match(plan, /not a new Folio master redesign phase/);
  assert.match(plan, /Remove the separate Grid toggle, `local-design-library-gallery-layout` preference/);
  assert.match(plan, /Roomy\/Balanced\/Compact remains the three-option density control and keeps `local-design-library-density`/);
  assert.match(plan, /Retain a top-bar menu trigger/);
  assert.match(plan, /Coarse-pointer\/touch targets remain at least 44px/);
  assert.match(plan, /Filters disclosure trigger deliberately remains 40px on desktop/);
  assert.match(plan, /92px track for coarse-pointer desktop/);
  assert.match(plan, /86px for fine pointers/);
  assert.match(plan, /Build-and-sync run/);
  assert.match(plan, /Reset clearing filter groups while retaining search, category and sort/);
});


test('gallery controls and anchored card project-picker redesign is recorded as merged', () => {
  const roadmap = read('docs/roadmap/MASTER-ROADMAP.md');
  const plan = read('docs/superpowers/plans/2026-12-03-folio-gallery-controls-and-project-picker-redesign.md');
  assert.match(roadmap, /Cross-phase refinement: gallery controls and anchored project picker/);
  assert.match(roadmap, /MERGED — VERIFIED in \[PR #232\]/);
  assert.match(roadmap, /PR #230 is closed as superseded and must not be reused/);
  assert.match(plan, /\*\*Status:\*\* MERGED — VERIFIED in PR #232 as squash commit/);
  assert.match(plan, /implementation in this plan was delivered and merged through PR #232/);
  assert.match(plan, /Roomy, Balanced and Compact/);
  assert.match(plan, /exactly one horizontal row/);
  assert.match(plan, /must not open the image inspector/);
  assert.match(plan, /showPopover\(\{ source: trigger \}\)/);
  assert.match(plan, /--line-strong/);
  assert.match(plan, /prefers-reduced-motion/);
  assert.match(plan, /application CI #47194452591/);
  assert.match(plan, /MariaDB\/Chromium \+ Docker Compose runtime #47194452933/);
  assert.match(plan, /full-history secret scan #47194452641/);
});
