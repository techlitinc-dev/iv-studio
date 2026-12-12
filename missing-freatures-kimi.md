# Missing features: an industry-standard AI movie production system

**Purpose:** turn IV Studio from a powerful local AI filmmaking application into a reliable production platform for solo directors, studios, vendors, and clients.

**Reference:** [CGWire Kitsu](https://github.com/cgwire/kitsu) and its [production-management documentation](https://kitsu.cg-wire.com/). Kitsu is the benchmark for the production control plane, not a reason to discard IV Studio's creative and rendering tools.

**Audit basis:** static review of the current checkout, including the services and UI named below, the existing `gaps.md` and `production.md` plans, and Kitsu's current public documentation. “Present” means a useful implementation was found; it does not mean the feature has passed production load, security, or failure testing. No GPU render or multi-user deployment was exercised for this audit.

---

## 1. Executive decision

IV Studio does **not** primarily need more models, prompt presets, or generation buttons. It needs a **production system of record** around the tools it already has.

The product should become:

> A local-first AI studio in which every screenplay, asset, shot, task, take, review, approval, render, edit, cost, and delivery is a linked, versioned artifact; people and agents work under explicit permissions; and any approved film can be reproduced, audited, restored, and delivered.

The main product gap is the difference between these two statements:

- **Today:** “This local shot has renders and a status.”
- **Target:** “This shot has department tasks, assigned owners, dated estimates, immutable published revisions, timecoded feedback, authorized approvals, a selected take, downstream edit dependencies, and a complete cost and provenance history.”

Kitsu's important lesson is not its page layout. It is the connection between **production hierarchy + task pipeline + published versions + reviews + people + schedule + reporting**. IV Studio should adopt that model while retaining its differentiators: local generation, recurring AI characters, structured shot direction, previs, model orchestration, MCP agents, and cloud rendering.

### Recommended strategy

1. **Build the missing production backbone before adding creative surface area.**
2. **Keep the desktop app and local/own-cloud rendering.** Do not turn the product into a hosted-only service.
3. **Use a modular monolith, not a fleet of microservices.** Separate the control plane, media workers, and render workers only where process isolation is actually needed.
4. **Align native entities with Kitsu and provide a Kitsu adapter.** For the fastest team deployment, Kitsu may initially be the shared server of record; the native collaboration service can follow without changing the desktop domain model again.
5. **Treat agent action confirmation and creative approval as different things.** An “Allow” click authorizes an operation; it must not silently approve a screenplay, asset, take, cut, or delivery.

---

## 2. What already exists and must be preserved

| Existing capability | Evidence | Why it matters |
|---|---|---|
| Film hierarchy, screenplay parsing, cast, locations, props, scenes, shots, acts, prompt history, storyboard state, and rough cuts | `src/service/productions.js:540`, `src/service/productions.js:677` | This is the starting production model; extend it rather than creating a separate team-only model. |
| Story Builder with scene/shot/beat editing, operations, storyboard images, animatics, review PDF, and preproduction import | `src/renderer/src/components/StoryBuilder.jsx:187`, `src/service/storyOperations.js`, `src/service/preproduction.js` | A substantial structured creative workspace already exists. Older documents that describe it as merely planned are stale. |
| Optimistic revision checking for Story Builder operations | `src/service/productions.js:989` | This is the right conflict-prevention pattern; it must cover every mutation, not only story operations. |
| Shot contracts, timed beats, staging, continuity checks, prompt validation, preflight, and take review | `src/service/contract.js`, `src/service/beats.js`, `src/service/staging.js`, `src/service/preflight.js:14`, `src/service/review.js` | These are stronger creative controls than a generic task tracker provides. |
| Recurring characters, voices, LoRAs/RefMods, image/video/music/sound generation | `src/service/studio.js`, `src/service/characters.js`, `src/service/voices.js`, `src/service/images.js` | Preserve the reusable character and voice work; evolve it into versioned production assets. |
| Takes, rankings, comparison, picks, finishes, prompt/run history, and render metadata | `src/service/studio.js`, `src/service/ranking.js`, `src/renderer/src/components/Compare.jsx` | The take model is a strong basis for published preview revisions. |
| Shot marks and derived states | `src/service/shotstatus.js:9` | Useful overall shot health, but not a substitute for multiple department tasks. |
| Breakdown, stripboard, day-out-of-days, and shot scheduling | `src/service/breakdown.js:56`, `src/renderer/src/components/FilmPlan.jsx:14` | Preproduction planning is present; resource, task, and capacity semantics are incomplete. |
| Persistent overnight queue with resume, retry, cancellation, parallel lanes, and stall detection | `src/service/renderqueue.js:24` | A useful single-operator queue to migrate onto durable job semantics. |
| Local, RunPod, Modal, and Comfy Cloud execution; pricing and spend controls | `src/service/cloud.js`, `src/service/runpod.js`, `src/service/cloudspend.js`, `src/service/spending.js` | Provider integration and cost awareness are valuable foundations. |
| Timeline editor, MP4 export, loudness, markers, and NLE interchange | `src/service/edits.js`, `src/service/interchange.js` | Keep the editor; add first-class editorial revisions, review, finishing, and delivery around it. |
| Dailies reel and notes | `src/service/dailies.js:20` | Extend this into shared playlists, review sessions, and recorded decisions. |
| MCP tools, agent activity, operation approvals, and edit undo | `src/mcp/server.js`, `src/service/activity.js`, `src/service/agentchat.js` | Strong automation foundation, but it needs authenticated identities, scopes, and durable audit policy. |
| Preproduction packages and Blender/3D handoffs | `src/service/preproduction.js`, `src/service/blender.js`, `src/service/scenebuilder.js` | Preserve portable artifacts and stable IDs through every integration. |
| Transactional SQLite precedent for the local Hivemind workspace | `src/service/iv-workspace.js`, `docs/iv-workspace.md` | The project already has an embedded-database pattern to learn from; Hivemind itself is not a multi-user production service. |
| Broad automated service test suite | `test/run-all.mjs` | Keep these tests and add concurrency, migration, fault-injection, security, and full workflow gates. |
| Terms, consent checks in selected workflows, licence displays, and documented safeguard gaps | `docs/SAFEGUARDS.md` | Convert scattered checks into a consistent rights and policy framework without pretending local software can guarantee legal compliance. |

---

## 3. Kitsu benchmark translated into IV Studio requirements

| Kitsu capability | IV Studio today | Required outcome |
|---|---|---|
| Productions, episodes, sequences, assets, shots, and edits | Film/act/scene/shot is present; series fields, characters, locations, and edits exist in separate shapes | One normalized hierarchy with first-class assets and edits, stable UUIDs, typed relationships, and configurable production templates. |
| Task types, departments, statuses, and status automation | One overall shot mark plus derived render state | Multiple tasks per asset/shot/edit, configurable pipeline and statuses, department ownership, and audited transitions. |
| Assignments and “My Tasks” | No production user/assignment model found | People, teams, vendors, assignments, workload views, notifications, and a personal work queue. |
| Published preview revisions | Takes and render versions exist, but are not one general publication model for all work | Immutable revisions attached to a task, with media, source files, comment, status, author, and exact inputs. |
| Review comments, drawings, frame tags, approvals, and checklists | AI review, compare, dailies, and markers exist; no complete shared review record found | Persistent human/AI review threads tied to an exact revision and frame/time range, annotations, decisions, and checklists. |
| Studio/client playlists | Dailies are generated files; Story Explorer has playback sequencing | Saved review playlists with ordered revision items, audience scope, access expiry, comments, and final decisions. |
| Edits as trackable production entities | Timeline JSON and exports exist | Edit revisions and edit-level tasks, reviews, approvals, shot-timing reconciliation, picture lock, and delivery lineage. |
| Schedules, bids, actual durations, quotas, and lateness | Shot dates, stripboard, DOOD, progress, and GPU estimates exist | Task estimates, dependencies, working calendars, resource capacity, actual effort, critical path, forecast, and variance. |
| Role-based access for artists, supervisors, managers, vendors, and clients | Local desktop permissions and agent Allow cards | Server-enforced roles and project/department/task scope; restricted client/vendor views; no hidden-data leakage through APIs or search. |
| Authentication, OIDC, MFA, and logs | No production account system; local OS-user boundary | OIDC/SSO, optional local accounts, MFA for hosted deployments, sessions, service accounts, audit events, and access logs. |
| Shared database, API, and change events | Electron IPC and local MCP; JSON stores; local event notifications | Versioned REST API, websocket events, webhooks, SDKs, transactional storage, idempotent writes, and integration mapping. |
| Reporting and studio overview | Production progress and spend meters exist | Cross-production dashboard, bottleneck/retake analysis, cost per approved minute, capacity, schedule risk, and exportable reports. |

Kitsu references for these requirements are listed in section 15.

---

## 4. Priority summary

- **P0 — trustworthy production core:** without it, more generation creates more unmanageable work.
- **P1 — professional team release:** required for real collaboration, review, post, and delivery.
- **P2 — scale and advanced specialization:** valuable after the core is proven, not excuses to delay the core.

| Priority | Missing or incomplete capability | Release consequence if omitted |
|---|---|---|
| P0 | Transactional production store, migrations, backups, restore verification | Committed work can be lost or overwritten; upgrades remain risky. |
| P0 | Universal revision, lineage, stale-dependency, and approval model | Teams cannot tell which artifact was reviewed or what a change invalidates. |
| P0 | Tasks, departments, assignees, statuses, and configurable pipelines | The app tracks media better than it tracks production work. |
| P0 | Published asset/shot/edit revisions distinct from raw takes | “Latest,” “selected,” “approved,” and “delivered” remain ambiguous. |
| P0 | Durable, idempotent render jobs and reconciliation | Retries or reconnects can duplicate paid work or orphan jobs. |
| P0 | Server-side authorization and scoped agent identities | A desktop Allow card is not a multi-user security boundary. |
| P0 | Human review records tied to exact revisions and frames | Feedback cannot be reliably resolved or audited. |
| P1 | Shared server, web access, notifications, and offline synchronization | Collaboration remains limited to one workstation. |
| P1 | Content-addressed media, proxies, deduplication, retention, and archive | Large productions become slow, brittle, and path-dependent. |
| P1 | Production planning, capacity, timesheets, and consolidated cost actuals | Schedule and budget reports do not reflect real work. |
| P1 | Editorial stages, change lists, picture/sound locks, and shot/edit reconciliation | Approved work can drift during post-production. |
| P1 | Colour, sound, captions/localization, QC, and reproducible delivery packages | MP4 export alone is not a professional delivery pipeline. |
| P1 | Rights, consent, model/workflow licences, and output provenance | Commercial use and client handoff cannot be evaluated per asset. |
| P1 | Public API, webhooks, SDK, Kitsu connector, and integration monitoring | Pipeline tools cannot integrate reliably; MCP alone is insufficient. |
| P1 | Observability, support bundles, SLOs, security testing, and disaster recovery | Failures are difficult to diagnose and service quality is unknown. |
| P2 | Distributed render federation, autoscaling, spot policy, and multi-region storage | Large shared farms remain manually operated. |
| P2 | Model benchmark registry and evidence-based routing | Model/template claims remain anecdotal. |
| P2 | Advanced review: 3D/HDR, high-frame-rate, immersive, broadcast mastering | Specialized productions need external tools. |

---

## 5. Detailed missing features

### 5.1 Production domain and configurable pipelines — P0

**Current gap**

The production record is strong creatively but has no general task entity. `shotstatus.js` collapses work into `drafting`, `ready`, `rendering`, `review`, `approved`, or `locked`. A real shot can simultaneously have story, board, layout, character, generation, compositing, sound, and colour tasks in different states.

**Build**

- Organization → studio → production → optional episode → optional act/sequence → scene → shot.
- First-class `Asset`, `Edit`, `TaskType`, `TaskStatus`, `Department`, `Task`, `Assignment`, and `Checklist` entities.
- Multiple tasks per entity; each task has type, department, assignees, reviewers, status, priority, estimate, actual effort, start/due dates, dependencies, and current published revision.
- Production templates for feature, short, series, documentary, commercial, music video, and shots-only work.
- Configurable statuses mapped to canonical meanings such as `not_started`, `in_progress`, `waiting_for_review`, `changes_requested`, `approved`, and `omitted`; never infer approval from a colour or label.
- Bulk CSV import/export with validation, dry run, error report, stable external IDs, and idempotent re-import.
- Custom metadata fields with typed validation, permissions, filtering, and API support.
- Saved filters, personal “My Tasks,” department queues, and a cross-production studio overview.

**Acceptance gate**

A production manager can configure a pipeline, import 1,000 shots, assign separate generation and review tasks, and see both the overall shot health and each department's real state without editing the creative shot record.

### 5.2 Universal revisions, lineage, locks, and approvals — P0

**Current gap**

Production writes are atomic file replacements and Story Builder has an expected-revision check, but this is not a universal revision system. Prompt history is limited; takes, storyboard records, assets, and edits use different revision conventions. `Edits.save()` replaces the whole timeline without the same optimistic-concurrency contract.

**Build**

- Every mutable creative object gets `id`, `revision`, `createdBy`, `createdAt`, `updatedBy`, `updatedAt`, and `contentHash`.
- Every mutation requires `expectedRevision` and runs in a transaction. Return a conflict with a diff; never silently last-write-wins.
- Separate:
  - **working draft:** editable current state;
  - **published revision:** immutable reviewable output;
  - **selected take:** editorial choice;
  - **approved revision:** authorized creative decision;
  - **delivered revision:** included in a specific delivery.
- One dependency graph covering script → scene → shot contract → references → board/previs → compiled prompt → job → take → select → edit clip → export.
- Upstream changes mark exact dependents `stale`, explain why, and preserve old output. No automatic paid regeneration and no deletion of approved work.
- Field-level locks and intentional overrides. A lock prevents mutation through UI, bulk jobs, imports, and agents; an authorized user can create a new revision with a reason.
- Approvals record artifact ID, exact content hash, decision, approver identity, role, timestamp, comment, and invalidated dependencies.
- General undo/redo as compensating operations or draft restoration, not deletion of audit history.

**Acceptance gate**

Change one approved character's wardrobe and verify that only dependent prompts/boards/takes become stale, the old approved take still plays, no render starts, and every affected item links to the causing revision.

### 5.3 Published assets and a production asset library — P0/P1

**Current gap**

Characters are reusable and locations/props exist within productions, but there is no uniform asset/version/casting model for characters, environments, wardrobe, props, voices, looks, models, workflows, audio, and 3D files.

**Build**

- Asset types and subtypes, studio/shared library versus production-local assets, and explicit production links.
- Immutable asset versions containing files, metadata, licence/consent state, technical validation, creator, and source revision.
- Typed casting links from asset versions to scenes/shots: identity, wardrobe, environment, prop, voice, look, motion, audio, or workflow.
- Relationship rules: a face reference does not implicitly lock wardrobe; grey previs contributes motion/blocking, not final look.
- Asset tasks and approvals using the same task/review system as shots.
- Version comparison, rollback by selecting an older published version, usage search, and impact analysis before changes.
- Model, LoRA, RefMod, voice, prompt template, and ComfyUI workflow assets include cryptographic hashes and compatible engine versions.
- Content-addressed blobs with reference counts; a moved file does not change asset identity.

**Acceptance gate**

A supervisor can approve `Character/Mara v7`, recast selected shots from v6 to v7 in a reviewed change set, and later reproduce a v6 take with its original model and references.

### 5.4 Review, annotations, playlists, and client approvals — P0/P1

**Current gap**

AI take reviews, comparison, dailies files, and timeline markers exist, but no complete persistent review model was found. A generated PDF is a review document, not an interactive decision record.

**Build**

- Comments and threaded replies attached to entity + task + published revision.
- Frame-accurate or time-range comments, ink/shape/text annotations, annotated snapshots, attachments, mentions, and deep links back to the frame.
- Review checklists with required items and reviewer identity.
- Clear decisions: `commented`, `changes_requested`, `approved`, `approved_with_notes`, `withdrawn`; AI output is evidence, never an approver.
- Saved playlists referencing exact preview revisions, with drag ordering, comparison, loop, captions, and per-item decisions.
- Internal, vendor, and client audiences; client-visible comments are deliberately published, not exposed by default.
- Review sessions for dailies, scene joins, full cuts, and finals; unresolved-note and retake counts feed task status.
- Secure review links with expiry, revocation, optional password, watermark, download policy, and access log.
- Notifications for assignments, mentions, review requests, decisions, failed jobs, budget risk, and stale approvals; digest and quiet-hour controls.

**Acceptance gate**

A client can review a shared playlist without an IV Studio desktop install, annotate a frame, request changes, and later approve a new revision; the artist sees only the intended feedback and cannot alter the original client comment.

### 5.5 Identity, permissions, agent security, and audit — P0/P1

**Current gap**

The desktop sandbox and local key storage are useful, but production roles and authenticated multi-user authorization are absent. Agent activity is retained for 30 days and intentionally omits successful read operations; that is appropriate for a convenience activity feed, not a complete security audit.

**Build**

- User, group, service-account, agent, session, and API-credential identities.
- Roles comparable to Kitsu: artist, vendor, supervisor, production manager, studio manager, client; add director, editor, sound, reviewer, render operator, and read-only auditor through permissions rather than hard-coded page checks.
- Server-enforced scope by production, department, task, entity, field, action, and audience. Every list, search, export, event, and download applies the same policy.
- OIDC/SSO, secure session rotation, revocation, rate limits, MFA for hosted accounts, and optional FIDO/passkeys.
- Short-lived render-worker credentials; workers receive only the asset URLs and provider access required for a job.
- Agent permissions are separate from the launching user's broad session. An agent gets explicit tools, production scope, spend scope, and expiry.
- Approval tokens bind user, operation, resource, request hash, maximum cost, and expiry. Changing the prompt, reference, model, or cost requires a new approval.
- Immutable, append-only audit events for permission changes, exports, approvals, deletions, credential use, agent actions, and administrative reads of sensitive material. Retention is configurable and legally reviewed.
- Structured redaction so prompts, tokens, personal data, signed URLs, and media paths do not leak into ordinary logs.
- Electron hardening review: content security policy, navigation/external URL allowlists, preload surface minimization, media-protocol path authorization, upload validation, and protection against malicious project/workflow packages.
- Signed desktop releases and update metadata, with a documented rollback and incident-response process.

**Acceptance gate**

Automated tests prove that a vendor cannot discover an unassigned shot through direct API calls, search, events, playlist guesses, or file URLs, and that replaying an agent approval cannot repeat a charge.

### 5.6 Durable storage, migration, backup, and recovery — P0

**Current gap**

Most domain data is local JSON. Atomic rename reduces partial-file damage but does not provide multi-entity transactions, relational integrity, concurrent writers, schema migration history, query indexes, or routine restore verification. Some stores intentionally swallow write errors, which can hide durability failures.

**Build**

- Introduce repository interfaces around all domain stores; keep UI and domain services independent of JSON and SQL.
- Solo/offline mode: embedded SQLite in WAL mode with transactions, foreign keys, unique constraints, schema migrations, and busy handling.
- Team server: PostgreSQL with transactional domain writes and an outbox in the same transaction.
- Media is not stored as database blobs: use a content-addressed local object store and S3-compatible storage for teams.
- Versioned, reversible migrations with preflight checks, automatic pre-migration backup, and fixtures from every released schema.
- Atomic multi-entity commands for operations such as reorder scenes, apply a story change set, publish a revision, or assemble an edit.
- Visible write-failure states. Never report success when the queue, audit outbox, or project save failed.
- Scheduled encrypted backups, configurable retention, integrity checks, and a tested one-command/one-wizard restore.
- Trash/soft delete with dependency checks and retention; permanent deletion is a separate permission and audited operation.
- Archive package includes manifests, source metadata, rights records, selected sources, edit decisions, and checksums; storage-class and media-exclusion choices are explicit.

**Acceptance gate**

Kill the process during every write phase, corrupt a test backup, upgrade old fixtures, and restore onto a clean machine. The restored production must pass referential checks and reproduce its selected edit without silent media substitution.

### 5.7 Durable render execution and provider orchestration — P0/P2

**Current gap**

The overnight queue has resume and stall detection, but jobs are driven by a desktop process and provider-specific state. There is no general leased worker protocol, idempotent submission boundary, cross-machine ownership, or provider reconciliation service.

**Build**

- Job states: `draft → queued → leased → submitting → running → finalizing → succeeded`, with explicit `failed`, `cancel_requested`, `cancelled`, `blocked`, and `orphaned` paths.
- Separate durable `Job` from each `Attempt`; retain provider request ID, worker, logs, timing, input hash, output hashes, error category, and cost.
- Idempotency key derived from production/task/revision/request type plus a unique intended operation. Repeating an API call returns the existing job rather than charging again.
- Worker leases, heartbeats, lease expiry, graceful drain, dead-letter handling, bounded retry policy, and idempotent cancellation.
- Submission journal records intent before contacting a provider; reconciliation resolves the unknown state after a timeout or crash instead of blindly resubmitting.
- Exact input manifest: creative contract revision, compiled prompt, raw prompt override, workflow hash, model hashes, node-pack lock, engine version, parameters, seed, and reference blob hashes.
- Queue priority, dependencies, fair sharing, per-production/user quotas, pause/resume, and admission control based on budget and capacity.
- Provider adapters expose capabilities, limits, health, price source, data handling, supported cancellation, and reconciliation—not merely a submit function.
- Reconcile estimated cloud spend with provider usage/invoices; keep currency, credits, GPU-seconds, storage, and failed-run cost distinct.
- P2: multi-pod scheduling, spot/interruption policy, cache-aware placement, autoscaling, and multi-region execution only after single-worker correctness is proven.

**Acceptance gate**

Fault-injection tests cover crashes before submit, after provider acceptance but before recording the ID, during render, during upload, and after success before acknowledgement. No test produces an unaccounted duplicate paid render.

### 5.8 Scheduling, resources, time, and budget — P1

**Current gap**

Shot dates and DOOD are useful, but the current Gantt is shot-oriented. GPU time estimates and daily spend caps do not equal task bids, staff capacity, actual effort, committed cost, or production forecasting.

**Build**

- Task dependencies, milestones, baseline schedule, working days, holidays, time zones, and calendar exceptions.
- People, teams, vendor capacity, skills/departments, availability, assignments, and allocation conflicts.
- Estimated versus actual duration, start/due/WIP/feedback dates, retake counts, timesheets, and approval of time entries where required.
- Resource views by person, department, production, workstation, GPU pool, and provider.
- Critical path, schedule variance, blocked work, lateness reasons, remaining-work forecast, and quota in tasks/shots/frames/seconds.
- Budget lines for labour, compute, storage, licences, music, contractors, and contingency; estimated, committed, actual, and forecast-at-completion values.
- Cost rollups by production, act, scene, shot, task, asset, provider, model, and approved screen minute.
- Budget caps at multiple scopes with warning thresholds and hard-stop semantics that account for already-running jobs.
- Daily virtual call sheet and production report generated from approved tasks, required asset revisions, planned jobs, continuity notes, actual completions, failures, retakes, and spend.

**Acceptance gate**

Moving a dependent shot changes the forecast and flags resource conflicts; closing a shoot day produces a report that reconciles planned work, completed approvals, failures, labour, and provider charges.

### 5.9 Creative continuity and model governance — P0/P1/P2

**Current gap**

Shot contracts, beats, continuity checks, and preflight are present, but continuity is not yet a durable state ledger shared by every department and actual selected clips. Model behaviour is mostly represented by workflow-specific builders and user-facing guidance.

**Build**

- Persistent incoming/outgoing state for identity, hair, wardrobe, props, injuries, vehicles, geography, axis, eyeline, movement, emotion, weather, motivated light, and audio.
- Typed scene elements and user-authored continuity rules, intentional exceptions, evidence frames, and sign-off.
- Join review on actual selected clips, not only adjacent text descriptions; flag uncertainty instead of certifying unseen motion or unheard audio.
- One model-neutral creative contract and versioned model adapters. Creative fields, engine parameters, raw director text, and compiled prompt remain separate.
- A capability matrix per provider/model/mode: reference types and limits, durations, frame rates, audio, resolution, editing, cancellation, licensing, data retention, and known failure modes.
- Pinned workflow/model/node environments with a reproducible lockfile and golden graph/prompt fixtures for every supported route.
- Budgeted retake ladder: simplify → improve reference → shorten/split → clean stretch/edit → alternate model, with a human stop/approval decision.
- P2 benchmark library for identity, dialogue, motion, joins, contacts, camera moves, and audio; record pass rate, uncertainty, time, cost, and reviewer. Promote a template from experimental to validated only from evidence.
- Rights and policy checks are part of preflight and delivery, but never represented as proof that generated content is safe or lawful.

**Acceptance gate**

The same creative contract can target two models with explicit capability fallbacks, and the resulting jobs preserve enough metadata to explain every difference in the compiled requests.

### 5.10 Editorial, sound, colour, localization, and delivery — P1

**Current gap**

The editor is substantial, and FCP7 XML/FCPXML/EDL interchange exists. It still needs production-level revision and finishing workflows. The interchange timecode helper is explicitly whole-frame, non-drop; that is not sufficient for every broadcast workflow.

**Build**

- Edit as a production entity with tasks, revisions, comments, approval, distribution, and delivery settings.
- Stages: assembly → rough cut → fine cut → picture lock → sound lock → final master. Locks apply to UI, API, imports, and agents.
- Frame-accurate revision compare, change notes, change lists, and restore without destroying later branches.
- Reconcile an imported editorial revision with shot records: new/omitted shots, changed frame ranges, handles, retiming, effects, and selected source revision.
- OpenTimelineIO as the neutral interchange target where practical; retain existing XML/EDL routes and document unsupported effects. Add AAF only with a validated interoperability suite.
- Sound cue sheets, dialogue edit/ADR, foley/ambience coverage, music licensing, bus/stem model, mix revisions, intelligibility review, and sound lock.
- Colour workflow with colour-space metadata, shot matching, before/after approval, scopes, LUT/CDL provenance, and optional OCIO/ACES pipeline. Do not call simple join smoothing a final grade.
- Caption and subtitle files, language versions, title/credit management, textless masters, dialogue/music/effects stems, and loudness/channel validation.
- Delivery profiles for web, festival, broadcast, social, review, and archive; validate resolution, aspect, fps including drop-frame policy, codec, bitrate, chroma, audio, duration, captions, and file naming.
- Automated technical QC for offline media, black/frozen frames, clipping, silence, peaks/loudness, caption timing, visible placeholders, decode errors, and checksum mismatches; creative QC still requires humans.
- Reproducible master manifest linking every timeline item to its exact source and generation lineage.

**Acceptance gate**

Given a locked edit and delivery profile, IV Studio produces a master, review copy, textless version, captions, stems, QC report, checksums, and a rebuild manifest—or blocks delivery with precise unresolved items.

### 5.11 Rights, consent, provenance, and responsible AI operations — P1

**Current gap**

`docs/SAFEGUARDS.md` already records important gaps: inconsistent consent checks outside character/voice workflows, no output AI marker, no automated local content screening, and no accounts. Licence displays are not the same as enforceable production rights metadata.

**Build**

- Rights records for every input and generated asset: owner/source, licence, permitted use, territory, expiry, attribution, model-release/consent evidence, and restrictions.
- Consent records for real-person image, motion, and voice use across References, Replace, Remake, training, turnaround, and editor effects—not only selected character paths.
- Policy rules evaluated at import, preflight, publication, sharing, and delivery; ambiguous cases require review rather than an automatic “compliant” badge.
- Provenance manifest with model and workflow versions, transformations, human/authored sources, and AI-generation disclosure. Add optional C2PA signing where a valid signing identity exists; unsigned metadata must not be presented as cryptographic proof.
- Watermark and disclosure policy per delivery, with visible review-screen protection that does not silently alter a final master.
- Privacy classifications, data-residency/provider routing, retention/deletion policy, and client-specific no-training/no-retention requirements.
- Private security and abuse reporting, evidence-handling rules, takedown workflow for hosted catalogs/services, and periodic safeguard review.
- Commercial-use warning when a model, face-analysis tool, LoRA, song input, or asset has incompatible or unknown terms. Unknown means unresolved, not allowed.

**Acceptance gate**

A delivery rights report traces every shot's significant inputs and models, lists missing/expired consent or licence evidence, and blocks only the policies the production has explicitly designated as mandatory.

### 5.12 Integration, public API, and Kitsu interoperability — P1

**Current gap**

MCP is a strong agent interface, but it is not a replacement for an authenticated production API, integration SDK, webhook delivery, or server-to-server synchronization. No Kitsu connector was found.

**Build**

- Versioned OpenAPI REST API for all domain commands and paginated queries; websocket/SSE events for changes and job progress.
- Command idempotency, optimistic revisions, cursor pagination, field selection, rate limits, and problem-detail errors.
- Outbox-backed webhooks with signing, replay protection, retries, dead letters, and a delivery inspector.
- Official Python and JavaScript clients generated or contract-tested from the same schema; MCP becomes an adapter over domain commands, not a separate business-logic implementation.
- Stable event envelope: `eventId`, `eventType`, `occurredAt`, `actor`, `productionId`, `entity`, `revision`, `correlationId`, and `causationId`.
- Kitsu connector mapping productions, episodes, sequences, shots, assets, task types/statuses, tasks, people, preview revisions, comments, playlists, and edits.
- External mapping table with system, entity type, local ID, remote ID, remote revision, last synced hash, and sync state.
- Explicit conflict policies, dry-run sync, mapping report, loop prevention, retry queue, and no silent remote deletion.
- Connectors for editorial, Blender, storage, identity, notification, accounting, and asset-management systems use the same public contracts.

**Kitsu rollout recommendation**

Start with a one-way **IV Studio → Kitsu publication connector**: production structure, tasks, preview revisions, and review requests. Add Kitsu comments/status decisions back into IV Studio next. Only then support bidirectional structural edits. This proves identity and revision mapping before attempting general two-way synchronization.

**Acceptance gate**

Publish the same revision twice without duplication, change its status in Kitsu, restart IV Studio, and verify that the decision returns once, references the correct local take, and creates no sync loop.

### 5.13 Observability, administration, and supportability — P1

**Current gap**

There are useful plain-language render errors, setup progress, and activity views. A production service additionally needs consistent operational telemetry and administration.

**Build**

- Structured logs with production/task/job/attempt/request/correlation IDs and configurable redaction.
- Metrics for queue depth, oldest wait, lease expiry, success/failure, retries, render duration, output bytes, provider latency, spend, sync lag, webhook failures, and database health.
- Health versus readiness checks; provider and worker status pages; clear degradation when collaboration is offline but local work remains available.
- Searchable audit and job consoles with filtered export under appropriate permissions.
- Support bundle containing versions, sanitized configuration, migration state, recent errors, queue reconciliation, and integrity checks; media and secrets excluded by default.
- Admin tools for retention, orphan repair, requeue, credential rotation, backup/restore, licence policy, and storage lifecycle, all with dry run and audit.
- Documented SLOs and alerts for the hosted control plane. Desktop-only mode reports local durability and job health rather than pretending to offer server availability.
- Release dashboard linking app version, schema version, workflow lock, provider capabilities, migration state, and known incompatibilities.

---

## 6. Target architecture

```text
┌──────────────────────────── People and integrations ────────────────────────────┐
│ Electron Studio │ Web review/client UI │ Blender/NLE │ CLI/SDK │ MCP agents     │
└───────────────┬─────────────────────────────────────────────────────────────────┘
                │ authenticated, versioned API commands + events
┌───────────────▼─────────────────────────────────────────────────────────────────┐
│ Production control plane — modular monolith                                    │
│ Identity/policy │ Production/tasks │ Assets/revisions │ Review/playlists       │
│ Schedule/budget │ Editorial/delivery │ Rights/provenance │ Integration/sync    │
│ Command validation │ Optimistic revisions │ Audit log │ Transactional outbox   │
└───────────────┬───────────────────────────────┬─────────────────────────────────┘
                │                               │
       ┌────────▼────────┐             ┌────────▼─────────┐
       │ Metadata stores │             │ Media/object store│
       │ SQLite (solo)   │             │ Local CAS (solo)  │
       │ PostgreSQL team │             │ S3-compatible team│
       └─────────────────┘             └────────┬──────────┘
                                                │ signed, scoped media access
┌───────────────▼───────────────────────────────▼─────────────────────────────────┐
│ Durable execution plane                                                        │
│ Job/attempt ledger │ Idempotency │ Leases/heartbeats │ Reconciliation          │
│ Worker admission │ Budget/policy │ Provider adapters │ Output verification     │
└───────────────┬─────────────────────────────────────────────────────────────────┘
                │
       ┌────────▼─────────────────────────────────────────────────────┐
       │ Local ComfyUI │ RunPod │ Modal │ Comfy Cloud │ Other engines │
       └──────────────────────────────────────────────────────────────┘
```

### Architecture rules

1. **One domain command path.** Electron IPC, REST, MCP, imports, and agents call the same validated application commands. They must not implement separate mutation rules.
2. **No renderer direct database access.** The renderer requests commands and queries through a narrow API.
3. **Database transaction + outbox together.** A change event is never emitted for work that did not commit.
4. **Media addressed by hash, referenced by stable asset/file ID.** Absolute paths are a workstation mapping, not production identity.
5. **Current state in relational tables; immutable revisions and audit records for history.** Do not introduce full event sourcing unless a demonstrated requirement justifies its operational cost.
6. **Desktop remains useful offline.** Local edits use the same command validation; team synchronization waits in an outbox and shows conflicts explicitly.
7. **No automatic trust in agents or AI reviewers.** They can propose, generate, and summarize under policy; only authorized identities approve.
8. **Integration through public contracts.** Kitsu, Blender, NLEs, and agents must not reach into private JSON files.

### Solo versus team mode

| Concern | Solo/offline | Team/hosted |
|---|---|---|
| Metadata | Transactional SQLite | PostgreSQL |
| Media | Local content-addressed store | S3-compatible object store plus local caches |
| Identity | Explicit local owner; optional OS integration | OIDC/accounts, roles, service identities |
| Jobs | Local durable worker, optional own-cloud providers | Shared queue and leased workers |
| Review | Local comments/playlists and exportable review packages | Realtime shared review and secure client links |
| Sync | Optional export or delayed upload | Online by default, scoped offline outbox |
| Recovery | Verified local backup/restore | Managed backups, point-in-time recovery, restore drills |

Do not attempt transparent multi-master synchronization in the first release. Offline creation and clearly scoped draft edits are safer than arbitrary concurrent structural edits.

---

## 7. Minimum domain model

```text
Organization / Studio
  └── Production
      ├── ProductionMember / Team / PermissionGrant
      ├── Pipeline / TaskType / TaskStatus / Department
      ├── Episode? / Act? / Sequence? / Scene / Shot
      ├── Asset ── AssetVersion ── File/Blob
      ├── Task(entity=Asset|Shot|Edit|Concept, type=...)
      │     ├── Assignment / Estimate / TimeEntry / Checklist
      │     ├── Publication ── PreviewRevision ── File/Blob
      │     └── Comment / Annotation / ReviewDecision
      ├── Playlist ── PlaylistItem(exact PreviewRevision)
      ├── ScheduleItem / Dependency / Milestone / BudgetLine / CostEntry
      ├── Edit ── EditRevision ── TimelineItems ── source revisions
      ├── Job ── Attempt ── Usage/Cost/Log/Output
      ├── Approval(exact artifact hash, actor, decision)
      └── Delivery ── QCReport / RightsReport / MasterManifest

Shared across all:
Revision │ Dependency │ AuditEvent │ OutboxEvent │ ExternalMapping │ RightsRecord
```

### Required invariants

- IDs are UUIDs; display labels such as `SC03_SH07` are unique within a production but are not identity.
- A task belongs to exactly one entity and one task type.
- A publication belongs to a task and contains immutable preview/source revisions.
- An approval refers to an exact content hash; changing content requires a new decision.
- A take is not automatically a publication, and a publication is not automatically approved.
- A timeline item records its source asset/take revision and source frame range.
- A job attempt belongs to one intended job; retries never overwrite earlier attempts.
- A comment's revision, frame/time reference, author, and audience remain stable.
- Deleting an entity cannot orphan approvals, jobs, media references, or external mappings without an explicit retention decision.
- Cost values carry currency/unit and whether they are estimated, committed, provider-reported, or reconciled.

---

## 8. Status and execution semantics

### Task workflow

```text
not_started → in_progress → waiting_for_review
      ↑             │              │
      │             └→ blocked     ├→ changes_requested → in_progress
      │                            └→ approved
      └──────────── omitted/cancelled (authorized, audited)
```

Studios may rename and extend statuses, but each maps to a canonical state and allowed transitions. Publication can automatically request review; it must not automatically approve. AI checks may recommend a transition only where policy allows and must leave evidence.

### Shot health is derived, not a replacement for tasks

Show a roll-up such as `blocked`, `on_track`, `at_risk`, `ready_for_review`, `approved`, or `locked`, calculated from its tasks, dependencies, schedule, and current edit usage. Keep render activity as a separate operational indicator.

### Job reliability rules

- Validate permission, asset availability, rights policy, budget, and provider capability before queueing.
- Save the intended job and idempotency key before any external call.
- Never equate a network timeout with provider failure.
- A worker may execute only a valid, unexpired lease.
- Outputs are hashed and probed before success is committed.
- Cancellation records whether the provider stopped, the result arrived too late, or local cleanup remains.
- Reconciliation is a normal scheduled path, not an emergency script.
- Every automatic retry has a reason, cap, delay, estimated cost, and authorization rule.

---

## 9. Non-functional release requirements

These are proposed acceptance targets to validate on documented reference hardware and datasets, not claims about the current application.

### Correctness and recovery

- No acknowledged write is lost in process-kill and restart tests.
- No cross-project reference, duplicate external ID, or orphaned required media survives integrity validation.
- Old production fixtures migrate successfully and can be rolled back using the documented pre-upgrade backup.
- Backup success is never inferred from file creation; scheduled restore drills prove usability.
- No duplicate paid job in the idempotency and reconciliation fault suite.

### Scale and responsiveness

- Validate at least 100 productions, 100,000 tasks, 1 million revision/comment records, and large media catalogs using synthetic fixtures.
- A 1,500-shot production opens to a useful summary without mounting every editor or reading every media file.
- Lists use server/database pagination, stable sorting, indexes, and virtualized UI; exports run as background jobs.
- Define and measure p95 API/query/UI budgets before release; do not use “fast at any size” as an untested claim.
- Media upload, proxying, QC, archive, and exports are resumable and do not block the Electron main process.

### Security and privacy

- Threat models cover malicious users, vendors, clients, agents, workflows, imported packages, media files, and compromised workers.
- Authorization tests cover every resource access method and event channel.
- Dependency, container, installer, secret-scanning, and static-analysis checks gate releases.
- External penetration testing is required before an internet-exposed team service is called production-ready.
- Data deletion, export, retention, residency, and customer-managed key requirements are documented honestly.

### Usability and accessibility

- Beginner and expert interfaces edit the same data; advanced pipeline complexity does not leak into a simple solo workflow.
- Every pointer-based editing/review action has a keyboard equivalent and accessible name.
- Target WCAG 2.2 AA for new web and desktop production surfaces; test with assistive technology, not only contrast checks.
- Client review works on a supported browser without exposing pipeline internals or requiring a GPU.

---

## 10. Test and evaluation programme

The existing suite should remain the baseline. Add these release gates:

1. **Domain contract tests:** statuses, revisions, approvals, task rules, dependencies, rights policy, costs, and editorial locks.
2. **Concurrency tests:** two windows, two users, and an agent editing the same objects; conflicts must produce reviewable diffs.
3. **Migration/property tests:** arbitrary valid old records, interrupted migrations, invalid references, duplicate labels, and large histories.
4. **Crash/fault injection:** database, filesystem, network, provider, worker, upload, webhook, and desktop failures at every boundary.
5. **Security matrix:** every role × scope × action × resource route, including direct object references, search, exports, events, and signed URLs.
6. **Provider contract tests:** recorded responses plus live sandbox checks for submission, timeout, cancellation, reconciliation, usage, and malformed outputs.
7. **Kitsu contract tests:** mapping, pagination, rate limits, retries, conflicts, comment/revision identity, loop prevention, and schema upgrades.
8. **Media golden tests:** frame timing, non-integer frame rates, audio channels, captions, colour metadata, interchange, and decode verification.
9. **End-to-end production scenario:** import script → break down → assign → approve assets/boards → render → annotate → retake → approve → edit → lock → deliver → archive → restore.
10. **Soak and load tests:** long-running queues, stalled workers, large playlists, thousands of tasks, webhook backlog, offline reconnect, and storage pressure.
11. **AI quality benchmarks:** fixed creative contracts and reference sets, human review, uncertainty labels, provider/version/cost tracking, and regression thresholds. Quality scores never replace the human approval gate.
12. **Release verification:** run against the packaged desktop app and the actual hosted deployment, not only imported source modules.

---

## 11. Phased implementation roadmap

Phases are ordered by dependency. They are not calendar estimates.

### Phase 0 — contracts and baseline

- Freeze the terminology and canonical entity/state model.
- Inventory every JSON store, mutation path, IPC handler, MCP mutation, external ID, and media reference.
- Define OpenAPI/domain command schemas, revision rules, audit taxonomy, and migration policy.
- Add current-state performance, crash, concurrency, and packaged-app baselines.
- Choose the initial Kitsu deployment and document which system owns each entity during integration.

**Exit:** architecture decision records and executable contract tests exist; no feature depends on reading private production JSON directly.

### Phase 1 — trustworthy local core

- Move production/task/asset/revision metadata behind repositories and transactions.
- Add universal expected revisions, dependency invalidation, immutable publications, and approvals.
- Add migrations, integrity checks, backup/restore, soft delete, and support bundles.
- Refactor `Edits.save()` and other whole-document writes to the same command contract.
- Preserve all current solo workflows and import every supported old fixture.

**Exit:** a solo director can complete the full production scenario with crash recovery and no ambiguous selected/approved revision.

### Phase 2 — Kitsu-grade work management and review

- Add departments, task pipelines, assignments, statuses, checklists, My Tasks, custom metadata, and bulk import.
- Add comments, frame annotations, decisions, saved playlists, notifications, and review PDF/export generated from the same records.
- Convert existing shot marks into a migration-backed roll-up rather than deleting user history.
- Publish character/location/voice/workflow versions through the same asset model.

**Exit:** a small team can use the native desktop/shared service, or IV Studio with Kitsu as server of record, without informal spreadsheets for task and review truth.

### Phase 3 — durable AI execution and cost truth

- Implement job/attempt ledger, idempotency, worker leases, reconciliation, and provider adapter contracts.
- Migrate the existing queue without losing its resume, stall detection, ranking, or dailies features.
- Unify estimates, committed spend, provider actuals, and per-task cost rollups.
- Pin exact execution environments and complete model capability/golden test coverage.

**Exit:** fault suite proves no duplicate paid submissions and every output has complete execution lineage and cost classification.

### Phase 4 — secure collaboration and integrations

- Launch the team control plane, web review UI, OIDC/MFA, role/scope enforcement, secure links, and audit access.
- Add public REST/events/webhooks and SDKs; route MCP through the same commands.
- Deliver staged Kitsu synchronization and conflict tooling.
- Add deliberately scoped offline drafts/outbox; defer general multi-master editing.

**Exit:** authorization and security review pass, client review works without desktop access, and no integration bypasses policy or revision rules.

### Phase 5 — professional post and delivery

- Add edit-level tasks/revisions/stages, shot reconciliation, sound and colour workflows, localization, QC, delivery profiles, rights reports, and rebuild archives.
- Validate interchange and delivery against real NLE, colour, audio, festival, and client targets.

**Exit:** a finished production passes repeatable creative/technical sign-off and can be reconstructed from its archive.

### Phase 6 — scale and optimization

- Add distributed workers, autoscaling, cache-aware scheduling, storage lifecycle, advanced reporting, and evidence-based model routing only where measured scale requires them.
- Conduct load, soak, disaster-recovery, accessibility, and external security assessments before broad studio claims.

---

## 12. Definition of “industry standard” for this product

Do not use the label because the UI resembles Kitsu or because the app supports a long film. Use it when all of these are demonstrated:

- **Work is owned:** every task has a pipeline, assignee, reviewer, status, dates, and history.
- **Work is versioned:** every review and approval identifies an immutable revision.
- **Work is safe:** concurrent edits, crashes, upgrades, and restores do not silently lose or replace it.
- **Work is reviewable:** feedback is timecoded, attributed, scoped, resolvable, and connected to the next revision.
- **Work is reproducible:** selected output links to exact creative inputs, model/workflow versions, and execution parameters.
- **Work is authorized:** people, clients, vendors, workers, and agents have least-privilege access enforced outside the UI.
- **Work is operable:** queues reconcile, costs reconcile, failures are diagnosable, and backups restore.
- **Work is deliverable:** editorial locks, rights/provenance, sound, colour, captions, QC, masters, and archive are complete.
- **AI remains accountable to people:** model scores and agents assist decisions but do not become hidden approvers or unaudited spenders.

---

## 13. What not to build yet

- Another standalone prompt page or larger catalog of unstructured cinematic adjectives.
- A second task/review model used only by the web app or only by agents.
- A microservice per noun, Kubernetes requirement for solo users, or mandatory cloud account.
- Transparent bidirectional multi-master sync before stable IDs, revisions, and ownership rules exist.
- Automatic “AI approved” states based on ranking or sampled frames.
- Automatic regeneration after an upstream creative change.
- Exactly-once claims for external rendering APIs; build idempotent, reconciled, effectively-once intent instead.
- A Kitsu visual clone that copies neither its underlying task semantics nor IV Studio's local-first advantages.
- Distributed autoscaling before single-job idempotency and reconciliation pass failure testing.

---

## 14. Immediate engineering backlog

The first implementation tickets should be concrete and narrow:

1. Write the canonical entity, status, revision, approval, publication, and job schemas.
2. Introduce a `UnitOfWork`/transaction boundary and repository adapters around `Productions`, `Studio`, and `Edits`.
3. Add migration fixtures and backup/restore before changing storage.
4. Add `expectedRevision` to all mutations, including whole-edit saves and agent operations.
5. Define immutable `PreviewRevision` and migrate take/board/edit references without deleting existing output.
6. Implement `Task`, `Assignment`, `TaskType`, `TaskStatus`, and department rollups over existing shots.
7. Implement revision-bound comments/annotations and saved playlists; use existing dailies as one playlist source.
8. Add idempotency keys, job attempts, submission journaling, and reconciliation around one provider first.
9. Add authenticated application commands and policy checks before exposing any network API.
10. Build the read-only Kitsu mapping preview, then one-way publication, then status/comment return.
11. Add the full crash/concurrency/security/end-to-end release harness.
12. Only then expand the team UI, finishing pipeline, and distributed rendering.

---

## 15. Kitsu references and licence boundary

- [Kitsu repository](https://github.com/cgwire/kitsu) — collaboration platform scope and shared production database.
- [Kitsu documentation index](https://kitsu.cg-wire.com/) — team, task, production, scheduling, review, reporting, and security feature map.
- [User permission roles](https://kitsu.cg-wire.com/guides/team-management/team-roles/) — artist, vendor, supervisor, production manager, studio manager, and client scopes.
- [Publishing revisions](https://kitsu.cg-wire.com/guides/review-publishing/publish/) — task-bound, versioned preview publication.
- [Reviews and annotations](https://kitsu.cg-wire.com/guides/review-publishing/review/) — review requests, comments, drawings, frame tags, and approvals.
- [Playlists](https://kitsu.cg-wire.com/guides/review-publishing/playlist/) — curated preview revisions for internal and client review.
- [Managing edits](https://kitsu.cg-wire.com/guides/review-publishing/manage-edits/) — edits as production entities with tasks, statuses, metadata, and delivery settings.
- [Task estimates and quotas](https://kitsu.cg-wire.com/guides/scheduling/estimates/) — estimates, actual durations, team speed, and forecasting.
- [Authentication](https://kitsu.cg-wire.com/guides/privacy-security/authentication/) — TOTP/email/FIDO two-factor options and OIDC/SSO.
- [Zou/Kitsu events](https://zou.cg-wire.com/events/) — event handlers and external websocket listening; the page itself notes that this documentation is no longer maintained, so current connector behavior must be verified against the deployed API.

Kitsu is licensed under **GNU AGPL-3.0** according to its [repository licence](https://github.com/cgwire/kitsu/blob/main/LICENSE). This document uses Kitsu as a conceptual and interoperability reference, not as authorization to copy implementation. Any code reuse, linking, modification, or network deployment requires a separate licence and legal review. API interoperability should be built against documented public contracts and tested independently.
