# AI instructions: implement the IV Studio production platform safely

**Audience:** a constrained coding agent that should perform clearly specified implementation work, not make product or architecture decisions.

**Destination:** `missing-freatures-kimi.md`.

**Code authority:** the current repository. Plans describe intent; source files and passing tests describe current behavior.

**Related older plan:** `instructions.md` covers Story Builder and Blender work. Do not assume its unfinished-sounding items are still missing. Inspect the code first. The new production-platform work must preserve those completed workflows.

---

## 1. What the supervisor understands

1. IV Studio already has substantial creative, rendering, editing, Blender, cloud, and agent functionality. The assignment is not to rewrite it.
2. The next major product is a **production system of record**: tasks, people, published revisions, reviews, approvals, schedules, durable jobs, security, post-production, delivery, and recovery around the existing tools.
3. The roadmap is too large and risky for one autonomous prompt. “Read `missing-freatures-kimi.md` and build everything” is forbidden.
4. The coding agent receives **one small work packet at a time**. It implements the packet, tests it, reports evidence, and stops.
5. A human supervisor or stronger reasoning agent owns architecture, schemas, migration policy, security rules, UX conflict behavior, task order, and final acceptance.
6. The agent must stop when a packet requires an unspecified decision. Guessing is more expensive than stopping.
7. Local-first operation, existing user data, approved creative work, and render cost safety are more important than implementation speed.

The intended working relationship is:

```text
Roadmap
  → supervisor chooses one dependency-ready outcome
  → supervisor writes an exact work packet
  → coding agent implements only that packet
  → focused tests + related regressions + real workflow evidence
  → supervisor reviews the diff and accepts/rejects it
  → only then issue the next packet
```

---

## 2. Standing instruction to the coding agent

You are an implementation assistant working inside an existing Electron/React/Node application.

Implement only the currently assigned work packet. Do not redesign the application, choose a new architecture, add convenient abstractions, or expand the task because the roadmap mentions related work.

Read the requested source before editing. Make the smallest complete change that satisfies the packet and preserves existing behavior outside its scope. Add or update tests because this repository already has tests. Exercise the real user path when the packet changes one.

If the packet is ambiguous, internally contradictory, too large, or missing a decision you need, stop and report the exact missing decision. Do not invent one.

A plan, an import check, a compilation, or a fake provider is not proof that an end-to-end workflow works. Never report unverified behavior as done.

---

## 3. Non-negotiable repository rules

### 3.1 Preserve the working tree

- Start with `git status --short` and inspect relevant existing diffs.
- Treat every pre-existing modification and untracked file as user work.
- Do not modify a user-changed file unless the packet explicitly names it and explains how to preserve its existing changes.
- Never run `git reset`, `git checkout --`, `git restore`, `git clean`, or broad formatting commands.
- Do not delete, move, or overwrite unrelated files.
- Do not read, print, copy, or transmit credentials, key files, `.env` files, or other secrets.
- At the time this document was written, `src/renderer/src/components/Create.jsx` had an existing modification and `keys.txt` was untracked. Do not treat either as available scratch space; recheck current status rather than assuming that state persists.

### 3.2 No unauthorized external effects

Do not perform these unless the user explicitly authorizes the exact action:

- commit, push, tag, release, merge, rebase, or create a pull request;
- install system software or change global configuration;
- add/update packages or access a package registry;
- start paid renders, training, cloud GPUs, downloads with material cost, or provider deletion;
- publish, upload, share, email, post, or send project data to an external service;
- change real Kitsu instances or other external production data;
- delete real media, volumes, pods, projects, or backups.

Tests must use temporary directories, fake identities, fake providers, and local fixtures. External read-only research also requires the packet to allow it.

### 3.3 Match the existing project

- Use the current JavaScript/ESM, Node, Electron IPC/preload, React, CSS, and plain Node test conventions.
- Do not convert modules to TypeScript, introduce a framework, or change lint/format tooling as a side effect.
- Do not add a dependency without proving the capability is absent and obtaining explicit approval.
- Existing embedded SQLite code uses Node's `node:sqlite`; this fact does not authorize an unreviewed database migration.
- New service tests normally use `node:assert/strict` and a `test/<name>.mjs` file.
- When adding a standard service test, register it in both `test/run-all.mjs` and the CI list in `scripts/ci-linux.sh`, following their existing structure.
- Keep test media and data in temporary directories and clean them up.
- Do not create unsolicited documentation or scaffolding files.

### 3.4 No silent weakening

Never make a task pass by:

- deleting or skipping a relevant test;
- catching an error and reporting success;
- reducing validation without an approved compatibility rule;
- replacing a real workflow check with an import or mock-only check;
- silently allowing a previously forbidden action;
- making an optional confirmation disappear;
- accepting arbitrary file paths, code, workflow nodes, or network origins;
- changing test fixtures until they agree with incorrect output;
- hiding unrelated failures.

Classify pre-existing failures separately. Do not fix unrelated failures inside the packet.

---

## 4. Fixed product and architecture decisions

These decisions are already made. The agent must not reopen them without an explicit supervisor instruction.

### 4.1 Product behavior

- Preserve solo/offline desktop use and local/own-cloud rendering.
- Preserve Story Builder, shots, recurring characters, voices, library, queue, editor, Blender, and MCP workflows.
- AI proposes; authorized people decide. AI scores are evidence, not creative approval.
- Agent operation approval and artifact approval are different records and different UI actions.
- An upstream change marks exact dependents stale. It never silently deletes old work or starts paid regeneration.
- “Latest,” “selected,” “published,” “approved,” and “delivered” are different concepts.
- Every render attempt is traceable to exact creative inputs, model/workflow versions, parameters, references, and provider identity.
- A timeout from a render provider is an unknown state requiring reconciliation, not automatic permission to submit again.

### 4.2 Technical direction

- Target a modular monolith, not microservices.
- Target transactional SQLite for solo metadata and PostgreSQL for the team control plane, behind reviewed repository interfaces.
- Target content-addressed local media and S3-compatible team object storage; database rows do not contain media blobs.
- Use relational current state plus immutable revisions, audit records, and a transactional outbox. Do not introduce full event sourcing.
- Electron UI, future REST clients, imports, and MCP agents must eventually call the same domain commands and authorization rules.
- Do not expose a network API before authentication and server-side authorization exist.
- Do not build general bidirectional multi-master sync. Begin with explicit ownership, scoped offline drafts, and visible conflicts.
- Kitsu is a conceptual and interoperability reference. Do not copy its code. Its AGPL-3.0 licence requires separate review before any reuse or linking.

### 4.3 Migration direction

- No big-bang rewrite.
- No second permanent source of truth beside existing production JSON during a half-finished migration.
- Every storage migration needs fixtures, backup, integrity validation, restart recovery, and a documented rollback path.
- Existing IDs and user-visible labels must survive.
- A migration must not discard unknown fields merely because the new schema does not use them.
- Existing render outputs and Library entries remain available after story structure changes.

---

## 5. What the supervisor must supply

The coding agent must not be expected to infer these from the roadmap:

1. Exact entity and field definitions.
2. Database schema, indexes, foreign keys, uniqueness rules, and migration sequence.
3. Command input/output and error contracts.
4. Compatibility behavior for old callers and old saved data.
5. Permission matrix by role, production, department, task, action, and audience.
6. Approval, publication, selection, lock, and deletion state transitions.
7. Concurrent-edit and conflict UX.
8. Backup contents, retention, encryption, restore, and rollback behavior.
9. Provider idempotency capability and reconciliation rules for each provider.
10. Real acceptance environment, reference hardware, test media, and allowed external calls.

If any of these is necessary for the assigned ticket and absent, the correct output is a blocker report, not an improvised implementation.

---

## 6. Required work-packet format

Every coding assignment must use this structure. The supervisor should copy it and replace every bracketed field.

```markdown
# Work packet: [stable ID and short name]

## Outcome
[One user- or system-visible result.]

## Why now
[Dependency satisfied and roadmap section.]

## Read first
[Exact source files, tests, and relevant existing diffs.]

## Allowed changes
[Exact files or narrowly described file set.]

## Do not change
[Adjacent behavior, files, public contracts, and user work that must remain untouched.]

## Current behavior
[Observed code behavior, with file/function references.]

## Required behavior
[Numbered, testable rules. Include exact field names and error semantics.]

## Compatibility and migration
[Old data, old callers, unknown fields, rollback, and additive-change requirements.]

## Security and cost boundaries
[Permissions, path restrictions, confirmations, network restrictions, and paid-action restrictions.]

## Tests to add/update
[Exact cases, including invalid input, restart, conflict, and failure behavior where relevant.]

## Verification commands
[Focused test, related tests, build, and end-to-end command/scenario.]

## Out of scope
[Related roadmap items that must not be implemented.]

## Done evidence
[Expected output, observed user scenario, diff review, and artifact cleanup.]
```

### Packet readiness checklist

The supervisor must be able to answer **yes** to all of these:

- One outcome, one main behavior, one reviewable diff.
- All necessary design decisions are written down.
- Allowed files and forbidden behavior are clear.
- Existing behavior and compatibility are described.
- Success and failure cases are testable.
- Verification does not depend on an unapproved paid or external action.
- The agent can finish without reading the entire roadmap and choosing the next step itself.

If not, the packet is not ready.

---

## 7. Agent execution loop

For every packet, follow this exact loop.

### Step 1 — establish scope

1. Restate the packet ID and intended outcome in one sentence.
2. Run `git status --short`.
3. Read the named files and relevant existing diffs.
4. Check for applicable nested `AGENTS.md` files.
5. List the functions/callers/tests that the change will touch.
6. Stop if the actual code contradicts the packet or the allowed scope is insufficient.

Do not produce a large plan when the packet is already specific.

### Step 2 — establish the baseline

- Run the focused existing test before editing when one exists.
- Record any failure as pre-existing only if it occurs on the untouched baseline.
- Do not run an expensive full suite before understanding the focused path.
- Do not create a new baseline by modifying the code first.

### Step 3 — implement the smallest complete change

- Preserve public signatures unless the packet explicitly changes them.
- Prefer additive fields and compatibility adapters during migration.
- Validate at the service/command boundary, not only in React.
- Keep UI state subordinate to the persisted domain state.
- Do not leave stub handlers, empty buttons, placeholder pages, TODO-only features, or fake success responses.
- Do not add comments narrating the ticket or obvious code. Update comments that would otherwise describe old behavior.
- Keep errors specific and preserve useful cause/context without leaking secrets.

### Step 4 — verify behavior

Run in this order unless the packet says otherwise:

1. New focused test.
2. Existing tests for the same service and callers.
3. Other directly affected tests.
4. `npm run build` for production code changes.
5. `npm run test:all` at the packet's stated milestone or final integration gate.
6. `npm test` when graph/workflow behavior is affected or the packet requires it.
7. The actual UI/service/package scenario named in the packet.

`npm test` and some integration tests have environment prerequisites. If blocked, report the exact command and error. Do not quietly substitute a smaller test set or claim the check passed.

### Step 5 — inspect the deliverable

- Run `git diff --check`.
- Review the complete diff for the packet's files.
- Run `git status --short` and identify files created by tests/builds.
- Remove only artifacts created by the current work that are not deliverables.
- Leave pre-existing files and unrelated changes alone.
- Confirm no secret, temporary media, cache, log, or test output entered the diff.

### Step 6 — report and stop

Use the report format in section 12. Do not start the next roadmap item. Do not claim the overall production platform is complete.

---

## 8. Dependency-ordered implementation ladder

This is a supervisor's sequencing guide, **not** permission to implement the whole ladder.

| Order | Work package | Required before it | Supervisor decisions still needed |
|---|---|---|---|
| F00 | Current-state inventory and baselines | None | Scope of stores and callers to inventory |
| F01 | Old-data fixtures, integrity rules, backup/restore design | F00 | Backup format, retention, encryption, rollback |
| F02 | Additive optimistic revisions for existing stores | F00 | Exact conflict response and compatibility policy per caller |
| F03 | Repository/unit-of-work interfaces | F00–F02 | Domain boundaries and command contracts |
| F04 | Transactional solo store and migration | F01–F03 | SQLite schema, indexes, unknown-field policy, migration journal |
| F05 | Universal immutable revision/publication model | F03–F04 | Artifact types, hashes, publication and selection semantics |
| F06 | Task types, statuses, departments, assignments | F03–F05 | Canonical states and production templates |
| F07 | Review comments, annotations, decisions, playlists | F05–F06 | Thread, frame, audience, and decision contracts |
| F08 | Durable job/attempt ledger | F03–F05 | Job state machine and idempotency scope |
| F09 | One provider's submission journal and reconciliation | F08 | Provider-specific unknown-state and cancellation behavior |
| F10 | Remaining providers and cost reconciliation | F09 accepted | Per-provider contracts and cost source policy |
| F11 | Identity, policy engine, scoped service accounts | F03–F07 | Complete authorization matrix and session policy |
| F12 | Team control plane and authenticated public API | F04–F11 | Deployment, API, rate-limit, and operations contracts |
| F13 | Web review, secure client links, notifications | F07, F11–F12 | Audience, expiry, watermark, notification policy |
| F14 | Kitsu one-way publication connector | F05–F07, F11–F12 | Ownership, mapping, status mapping, API version |
| F15 | Kitsu decisions/comments returned to IV Studio | F14 accepted | Conflict rules and audience mapping |
| F16 | Scoped offline drafts/outbox | F04–F07, F11–F12 | Allowed offline commands and conflict UX |
| F17 | Editorial revisions, locks, shot reconciliation | F05–F07, F11 | Edit stages, frame/interchange, lock behavior |
| F18 | Sound, colour, captions, QC, delivery | F17 | Delivery profiles and technical acceptance targets |
| F19 | Rights/provenance and policy enforcement | F05, F11, F18 | Rights schema and mandatory policy rules |
| F20 | Scale, distributed workers, autoscaling | F08–F13 production evidence | Measured capacity needs and infrastructure budget |

### Important ordering rules

- Do not build a new task UI on an unapproved schema.
- Do not migrate storage before backup/restore and old-data fixtures exist.
- Do not expose remote commands before policy enforcement exists.
- Do not implement Kitsu bidirectional structural synchronization in this programme's initial connector.
- Do not distribute rendering before single-provider duplicate prevention and reconciliation pass.
- Do not add delivery presets whose outputs have not been validated by real media tests.

---

## 9. Ready packet 0 — inventory only, no code changes

This packet may be issued immediately.

```markdown
# Work packet: F00-001 — map mutation and persistence paths

## Outcome
Produce an accurate implementation baseline without changing repository files.

## Read first
- `missing-freatures-kimi.md`, sections 5.2, 5.6, 5.7, 6, and 11.
- `src/service/productions.js`.
- `src/service/studio.js`.
- `src/service/edits.js`.
- `src/service/renderqueue.js`.
- `src/service/activity.js`.
- `src/main/index.js` only where it exposes mutations for those services.
- `src/preload/index.js` only for the corresponding APIs.
- `src/mcp/server.js` only for the corresponding mutation tools.
- Existing tests for those services.

## Allowed changes
None. Do not create a report file. Return the report in the final response.

## Required report
1. Table of each store: file/location, write function, atomic or not, revision support, expected-revision support, error handling, backup/migration support.
2. Table of mutation entry points: service, Electron handler, renderer caller, MCP tool, and existing test.
3. List whole-document replacement writes.
4. List writes that swallow errors.
5. List cross-process mutation risks visible in the code.
6. List existing revision/conflict tests.
7. Recommend the smallest next packet, but do not implement it.

## Constraints
- Do not inspect credentials or secret files.
- Do not run renders, cloud calls, updates, or external integrations.
- Do not modify the working tree.
- Distinguish observed facts from hypotheses.

## Verification
- Run only read-only source searches and existing focused tests explicitly named in the issued packet.
- Run `git status --short` before and after; the lists must match.
```

The supervisor should compare this inventory with the roadmap and use it to prepare later packets. Do not let the agent turn this into a database implementation task.

---

## 10. Ready packet 1 — additive edit revisions at the service boundary

This is the first small coding packet that can be issued after F00 confirms the current `Edits` implementation remains as described. It deliberately does **not** solve renderer conflicts, MCP policy, SQLite, or universal revisions.

```markdown
# Work packet: F02-EDITS-001 — add optimistic revision support to Edits.save

## Outcome
The `Edits` service can reject a stale whole-edit save without changing files, while existing callers remain compatible for this transitional packet.

## Read first
- `src/service/edits.js`, especially `create`, `get`, `write`, and `save`.
- Existing tests that construct or save edits.
- `src/main/index.js` `edits:save` and other `edits.save` callers, read-only in this packet.
- `src/renderer/src/components/edit/Editor.jsx` save paths, read-only in this packet.
- `src/mcp/server.js` edit save paths, read-only in this packet.
- `test/story-operations.mjs` for the existing expected-revision test idiom.

## Allowed changes
- `src/service/edits.js`.
- One new focused test, `test/edit-revisions.mjs`.
- `test/run-all.mjs` to register it.
- `scripts/ci-linux.sh` to register the same test.
- An existing edit test only if the new revision behavior makes its expected value objectively stale.

## Do not change
- Renderer, preload, Electron main, MCP, or timeline behavior.
- Export or interchange behavior.
- Existing edit fields other than the additive revision metadata.
- Existing user modifications anywhere in the tree.

## Required behavior
1. A newly created edit has integer `revision: 1`.
2. An old edit with no stored revision is interpreted as revision `1` for comparison.
3. Every successful `save` increments the persisted revision exactly once.
4. `save` accepts an optional top-level `expectedRevision` in its patch argument. It is control metadata and is not persisted as an edit content field.
5. If `expectedRevision` is omitted, preserve current behavior in this transitional packet. Do not claim this is final concurrency protection.
6. If supplied, it must be a safe positive integer and equal the current interpreted revision.
7. A non-integer, non-positive, or stale expected revision throws before any write.
8. A stale-save error has stable code `REVISION_CONFLICT`, includes `currentRevision`, and has a readable message.
9. A rejected stale save leaves the existing file bytes, `updatedAt`, and revision unchanged.
10. A failed file write must not be reported as a successful save.
11. Existing valid saved fields and unknown persisted fields survive.
12. `get` remains read-only; do not rewrite old files merely to add a revision.

## Implementation guidance
- Read the current persisted record and compare before writing.
- Do not increment the in-memory revision before validation.
- Avoid mutating the caller's object to communicate a failed write.
- Preserve the existing temporary-file-plus-rename persistence style in this packet.
- Do not introduce a shared revision framework yet; later packets will generalize proven behavior.

## Tests
Cover at least:
1. New edit starts at revision 1.
2. Successful save reaches revision 2 and retains content.
3. Old no-revision fixture accepts `expectedRevision: 1`.
4. Correct expected revision succeeds once.
5. Replaying that same expected revision fails with `REVISION_CONFLICT` and current revision 2.
6. Stale rejection leaves exact file bytes unchanged.
7. Zero, negative, fractional, NaN-like, and string revisions are rejected as specified.
8. Omitted expected revision remains compatible.
9. `expectedRevision` is not persisted as timeline content.
10. Existing export-related data is unchanged by a revisioned save.

## Verification
```bash
node test/edit-revisions.mjs
node test/interchange.mjs
npm run build
```
Run any additional existing edit test identified during F00. Do not run media generation or external services.

## Out of scope
- Making expected revisions mandatory.
- Passing revisions from React or MCP.
- Conflict-resolution UI.
- Cross-process locking.
- Database migration.
- Revising Productions, Studio, or RenderQueue.

## Done evidence
Focused tests and build pass, the diff is limited to allowed files, and the report explicitly states that unversioned callers remain temporarily compatible.
```

### Supervisor review for F02-EDITS-001

Before accepting:

- Inspect the error object and confirm callers can reliably distinguish a conflict.
- Confirm no file mutation occurs on stale input.
- Confirm old edits and unknown fields survive.
- Confirm revision increments once, not once in `save` and again in `write` accidentally.
- Confirm the report does not claim end-to-end conflict handling.

After acceptance, prepare a separate packet for each caller family. Renderer autosave conflict behavior needs a UX decision; do not simply make `expectedRevision` mandatory and strand the editor in a save-error loop.

---

## 11. Examples of packets that are not ready

Do not issue these as coding tasks:

### Bad: “Implement the database layer”

Why: no entity schema, repository boundaries, transaction commands, migration rules, backup contract, or rollback behavior.

Required supervisor work: provide the exact schema and command/migration contracts, then split into repository adapter, migration reader, integrity validator, and one vertical domain migration at a time.

### Bad: “Add team permissions”

Why: roles alone do not define object scope, field visibility, search filtering, event filtering, downloads, clients, vendors, agents, or service accounts.

Required supervisor work: provide an authorization matrix and tests for every access channel before networking is enabled.

### Bad: “Make rendering exactly once”

Why: external providers generally cannot promise exactly-once execution.

Required supervisor work: define intended-job idempotency, attempt records, submission journaling, provider request mapping, unknown-state reconciliation, cancellation, and cost rules for one provider.

### Bad: “Add Kitsu sync”

Why: bidirectional synchronization without ownership and revision mapping causes loops and silent overwrites.

Required supervisor work: begin with one-way publication, exact external mappings, dry-run behavior, and one status/comment return path.

### Bad: “Build the review UI”

Why: UI without immutable revision references and decision contracts creates attractive but unreliable feedback.

Required supervisor work: define publication, comment, frame/range, annotation, audience, and decision records first.

### Bad: “Finish the production platform”

Why: this spans several major systems and hides unverified partial work. Issue only the next dependency-ready packet.

---

## 12. Mandatory completion report

The coding agent must finish every packet with this format:

```markdown
## Packet
- ID:
- Requested outcome:
- Status: completed / blocked / partial

## Implemented
- Specific behavior changed.
- Compatibility behavior retained.

## Files changed
- `path` — exact purpose.

## Verification
- `command or real scenario` — passed/failed/blocked, with observed result.
- End-to-end evidence, if the packet changed a user workflow.
- `git diff --check` result.

## Not verified
- Anything not exercised, including real provider, real UI, packaged app, migration, or platform coverage.

## Remaining within packet
- Missing behavior or blockers. Write “none” only if true.

## Out of scope / pre-existing issues
- Unrelated failures or follow-up observations, without fixing them.

## Working tree
- New files created by verification and whether removed.
- Pre-existing user changes preserved.

## Next action
- Stop and wait for supervisor review. Do not select or start the next ticket.
```

A packet is **completed** only when every required behavior is implemented, all covering checks pass, the real required scenario was exercised, and no unresolved in-scope error remains.

A packet is **blocked** when a missing decision, permission, dependency, environment, or contradiction prevents completion.

A packet is **partial** when useful code exists but any required behavior or verification remains. Never convert “partial” to “done” because the remaining work seems small.

---

## 13. Supervisor acceptance checklist

Do not accept a packet solely because its tests are green.

- The diff implements the stated outcome and nothing unrelated.
- Existing user changes are intact.
- Public contracts and saved-data compatibility match the packet.
- Validation is enforced at the correct service/command boundary.
- Error and conflict states cannot silently report success.
- No paid/destructive/external behavior bypasses existing confirmation.
- No secret or sensitive project data appears in logs, fixtures, manifests, or reports.
- Tests cover the failure behavior, not only the happy path.
- The real deliverable was exercised where required.
- Comments and existing documentation match new behavior.
- Generated artifacts are cleaned up.
- Limitations and unverified platforms are explicit.
- The next packet is chosen only after reviewing this evidence.

---

## 14. Short prompt to paste beneath every work packet

```text
Follow `ai-instructions.md`. Implement only the attached work packet.
The current code is authoritative; inspect it and the working tree first.
Do not make unstated architecture, schema, dependency, security, migration, or UX decisions.
Preserve unrelated and pre-existing changes. Add no dependency and create no external side effect.
Run the packet's focused, regression, build, and real-workflow checks.
Report exact evidence using the required completion format, then stop.
If a necessary decision or verification is missing, mark the packet blocked and explain precisely what is needed.
```

This standing prompt does not make an incomplete packet ready. The supervisor must still provide the detailed work packet.
