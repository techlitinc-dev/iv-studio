# Gap-repair instructions for the coding agent

**Source audit:** `kimi-gaps.md`.

**General working rules:** follow `ai-instructions.md` as well as this document. If the two disagree about scope, the narrower instruction wins.

**Mission:** repair the currently identified broken links, workflows, and verification gates without turning the work into a platform rewrite.

**Execution model:** one numbered work packet at a time. Implement, verify, report, and stop. Do not attempt to fix every gap from one prompt.

---

## 1. What this work is

The current application builds, but the audit found runtime and workflow defects that bundling does not catch:

- renderer and preload disagree about the Muse API;
- Director graph construction loses character LoRAs;
- the guide's resource filename is wrong;
- imported storyboard images receive a false stale state;
- selected production context is lost during navigation;
- Activity cannot open everything it records;
- storage lacks complete stale-write protection;
- several tests are broken, stale, skipped, or missing important assertions.

The agent's job is to make each advertised workflow **correct and verified**, not merely make its button respond.

The current source may have changed since the audit. Before every packet, confirm that the cited code and failure still exist. If they do not, do not recreate the old bug or apply the patch blindly; report what changed and verify the intended behavior instead.

---

## 2. Absolute rules

### 2.1 Preserve user work

- Start with `git status --short` and inspect relevant existing diffs.
- `src/renderer/src/components/Create.jsx` contained user work during the audit. Do not modify it unless the active packet explicitly permits that file. Preserve every existing hunk.
- Do not touch `keys.txt` or any credential/secret file.
- Never reset, clean, restore, reformat, or delete unrelated work.
- Do not commit, push, release, install system software, start cloud resources, or make paid/external calls without explicit user authorization.

### 2.2 Do not weaken evidence

Never fix a failure by:

- deleting or skipping the test;
- changing a correct assertion to match incorrect output;
- catching an exception and doing nothing;
- replacing the real path with a mock and claiming end-to-end success;
- weakening graph/link/reference validation;
- removing a confirmation or cost check;
- marking a stale asset current without a migration/contract reason;
- renaming application resources merely to agree with a stale test;
- increasing a content limit solely because the current copy exceeds it.

Test repairs must make the test a **better check of the intended behavior**.

### 2.3 Keep changes narrow

- Use existing JavaScript/ESM, React, Electron, Node, and test idioms.
- Add no dependency without explicit approval.
- Do not introduce TypeScript, a state framework, a database library, an API framework, or a new lint/format setup.
- Do not create unrelated abstractions or documentation files.
- New standard tests must be registered in both `test/run-all.mjs` and `scripts/ci-linux.sh` when they belong in the ordinary offline suite.
- Update comments that would otherwise describe the old behavior.
- Remove test artifacts created by the work; leave pre-existing files alone.

### 2.4 Preserve production safety

- Do not run a real render, training job, cloud startup, update, download with material cost, or external synchronization unless the packet explicitly allows it and the user has authorized any spend.
- Do not contact a real Kitsu, RunPod, Modal, Comfy, or customer production instance for these repairs.
- Use temporary directories and fake/local providers for ordinary tests.
- A real external/hardware check that cannot be performed must be listed as unverified.

---

## 3. Evidence labels remain meaningful

Use the audit's categories when reporting:

- **Confirmed defect:** direct source contract, filesystem, test, or reproduction evidence.
- **Current-host failure:** observed here, but not automatically generalized to every platform.
- **Risk:** dangerous implementation exists, but the triggering user failure was not observed.
- **Test defect:** the test is syntactically invalid, stale, or internally inconsistent.
- **Unverified:** the required real environment was not exercised.

Do not turn a risk into a claim that user data was actually lost. Do not turn a broken test double into proof that real Blender is broken.

---

## 4. Required repair workflow

For every packet:

1. **Confirm scope:** read the audit item, named code, callers, tests, and current diff.
2. **Reproduce first:** run the existing failing test or add a focused regression test that fails for the stated reason.
3. **Capture the baseline:** record the exact failure. If it is already fixed, verify and report rather than editing unnecessarily.
4. **Implement the minimum complete repair:** preserve unrelated behavior and public contracts unless the packet changes them.
5. **Run focused and related tests:** include negative and restart/conflict cases where relevant.
6. **Build:** run `npm run build` after production code changes.
7. **Exercise the actual path:** use the real UI/service/package scenario required by the packet. Unit tests alone are insufficient for a user-facing workflow.
8. **Inspect the result:** run `git diff --check`, review the full diff, and run `git status --short`.
9. **Report and stop:** use section 14. Do not choose the next ticket autonomously.

A red test that correctly reproduces a product bug is not a broken test. Fix the product, not the assertion.

---

## 5. Repair order and dependencies

| Order | Packet | Audit item | Release dependency |
|---|---|---|---|
| 1 | TEST-SIZZLE-001 | Broken Sizzle test syntax | Independent test repair |
| 2 | TEST-NAMES-001 | Stale node-pack names in nodepacks/cloudprep | Independent test repair |
| 3 | TEST-MAC-001 | Internally inconsistent Mac updater assertion | Independent test repair |
| 4 | MUSE-GRAPH-001 | GAP-02: character LoRAs overwritten | Must land before enabling Director UI |
| 5 | MUSE-API-001 | GAP-01: wrong renderer namespace | Do not release without MUSE-GRAPH-001 |
| 6 | GUIDE-PATH-001 | GAP-03: missing guide target | Independent user-facing repair |
| 7 | PREPROD-STATE-001 | GAP-04: imported storyboard stale state | Needs the package-style decision in section 10 |
| 8 | CREATE-CONTEXT-001 | GAP-07: stale film context in current Create work | Required before exposing Create's Director entry |
| 9 | MUSE-TRUTH-001 | GAP-08: misleading automatic-save-back claim | Minimum repair is truthful wording; full sync is separate |
| 10 | BLENDER-NAV-001 | GAP-05: selected film lost | Independent navigation repair |
| 11 | ACTIVITY-LINKS-001 | GAP-06: unsupported Activity destinations | Needs destination mapping in section 10 |
| 12 | SCENE-WEBGL-001 | GAP-10: current-host WebGL failure | Requires real headless render evidence |
| 13 | QUEUE-SAVE-001 | GAP-12: non-atomic/silent queue saves | Split atomic persistence and error UX if needed |
| 14 | GPT-BUNDLE-001 | GAP-13: Node filesystem import in renderer dependency graph | Packaging risk; verify Settings in packaged app |
| 15 | TEST-BLENDER-001 | Broken Blender test double | Does not replace real Blender verification |
| 16 | TOUR-COPY-001 | Tour text exceeds the project rule | Independent content repair |
| 17 | STORE-CONFLICT-001 | GAP-09: stale whole-record overwrites | Blocked until the transaction contract in section 10 exists |
| 18 | RELEASE-GATE-001 | All remaining skips and full verification | Last, after accepted repairs |

### Critical ordering note

Do not make the Director button work and then stop. That would expose a graph that loses character LoRAs. A Director repair is releasable only when:

```text
Correct renderer API
  + character/speed LoRAs preserved
  + correct film/scene context
  + truthful persistence claims
  + graph and UI regression tests
  + real compatible ComfyUI validation, or an explicit unverified limitation
```

---

## 6. Ready packet: TEST-SIZZLE-001

### Outcome

Restore the existing Sizzle first-cut test suite without changing application behavior.

### Evidence

`test/sizzle-cut.mjs:58` contains `'DD'S Techlit AI Solutions'`, causing a syntax error before any test runs. `src/service/sizzlecut.js` passes syntax checking.

### Allowed changes

- `test/sizzle-cut.mjs` only.

### Required change

Correct the string literal using the existing JavaScript style. Do not change expected first-cut output or remove assertions.

### Verify

```bash
node --check test/sizzle-cut.mjs
node test/sizzle-cut.mjs
```

If a real assertion then fails, stop and report it. Do not adjust application code or expected values in this packet.

---

## 7. Ready packet: TEST-NAMES-001

### Outcome

Make node-pack tests verify the current manifest instead of an obsolete hard-coded product name.

### Evidence

- Tests expect `ComfyUI-Techlit-Studio` at `test/nodepacks.mjs:43` and `test/cloudprep.mjs:199`.
- The manifest declares `ComfyUI-IV-Studio` at `resources/models.json:1706`.
- The bundled resource exists at `resources/comfy-nodes/ComfyUI-IV-Studio`.

### Allowed changes

- `test/nodepacks.mjs`.
- `test/cloudprep.mjs`.

### Required behavior

1. Locate IV Studio's pack through its current manifest entry, using its stable classes/role where practical.
2. Verify the entry's declared directory and bundled source agree and exist.
3. Verify missing-node detection selects that pack.
4. Verify the RunPod bundle contains the manifest-selected IV pack and Viggle pack.
5. Do not rename the application directory or manifest to satisfy old test text.
6. Keep the assertions strong enough to catch a missing bundled pack.

### Verify

```bash
node test/nodepacks.mjs
node test/cloudprep.mjs
```

The cloud test's Python gate may remain skipped when its documented runtime is unavailable; report that separately.

---

## 8. Ready packet: TEST-MAC-001

### Outcome

Correct the updater test's internally inconsistent expectation without changing updater code.

### Evidence

`test/mac-update.mjs:65` supplies `Techlit Studio.zip` but expects an `IV Studio.zip` URL. `feedUrls()` correctly URL-encodes its argument at `src/service/macupdate.js:51`–56.

### Allowed changes

- `test/mac-update.mjs` only.

### Required change

Assert the URL-encoded form of the exact supplied filename. Add a second assertion with the actual current product filename if useful. Do not change `macupdate.js`.

### Verify

```bash
node test/mac-update.mjs
```

Any later failure must be reported independently, not patched over in this packet.

---

## 9. Ready packet: MUSE-GRAPH-001

### Outcome

Preserve every requested character LoRA while applying the intended speed LoRA in the Director graph.

### Read first

- `src/service/muse.js`.
- `test/muse.mjs`.
- `test/run-all.mjs`.
- `scripts/ci-linux.sh`.
- The pinned workflow fixture only if already available locally; do not fetch or execute a remote workflow for this packet.

### Allowed changes

- `src/service/muse.js`.
- `test/muse.mjs`.
- `test/run-all.mjs`.
- `scripts/ci-linux.sh`.

### Required regression test first

Extend the complete `buildSceneWorkflow` test so it fails on the current code. Use one original speed loader and at least two character LoRAs. Assert:

1. Exactly the intended original loader receives `DMAD_LORA`.
2. Both requested character filenames survive exactly once.
3. Their strength values survive.
4. Loader order and all input/output links remain valid.
5. Node and link IDs remain unique.
6. The Director receives the model output from the end of the intended chain.
7. The timeline and references still match the request.

Do not settle for counting loader nodes.

### Implementation requirement

Track the original speed loader explicitly, or apply its setting before chaining character loaders. Do not loop over the final mixed loader collection and overwrite every loader.

### Verify

```bash
node test/muse.mjs
npm run build
```

Run the complete offline suite only when the other known red tests are being addressed; otherwise report the known baseline separately.

### Out of scope

- Renderer/preload namespace repair.
- Starting ComfyUI or rendering.
- Remote workflow persistence.
- RefMod support. The existing honest RefMod limitation must remain visible.

### Done evidence

The new regression test fails on the unfixed implementation and passes on the fix, with the before/after loader lists included in the report.

---

## 10. Packets requiring an explicit supervisor decision

The following are not safe “just patch it” tasks. The supervisor must supply the listed decision in the work packet.

### 10.1 PREPROD-STATE-001 — imported storyboard compatibility

The current test expects imported images with matching fingerprints to be ready, but native freshness also requires the current `STORYBOARD_STYLE`.

The supervisor must decide how an external package proves style/compiler compatibility. Options include:

- a versioned storyboard-style field exported and imported with each image;
- a documented migration for packages produced by known IV Studio versions;
- an explicit external-review state with a use path that does not falsely claim content staleness.

Do not simply add `style: STORYBOARD_STYLE` to every arbitrary imported image to make the test green. That can falsely certify an incompatible prompt/image contract.

The eventual packet must cover import, approval, direct-video use, animatic use, export/re-import, and older packages. No paid regeneration is allowed for verification.

### 10.2 ACTIVITY-LINKS-001 — destination registry

Do not blindly map `characterId` to `openCharacter`: the current `openCharacter` path is for character training, not an arbitrary saved character.

The supervisor must provide a destination for each currently recorded reference:

- `jobId`;
- `characterId`;
- `batchId`;
- `trainingId`;
- `sizzleId`;
- `rebuildId`;
- `shinobiId`.

For each, specify whether to open an exact entity, its parent, a filtered page, a local report, or deliberately show no link. Also define behavior when the entity was deleted. Then implement one shared typed registry used by ActivityLog, App, and the popped-out chat, with tests for every mapping.

### 10.3 STORE-CONFLICT-001 — transaction and conflict contract

Do not patch this with a UI timestamp comparison.

The supervisor must supply:

- which writes are transactional commands;
- expected-revision inputs and error objects;
- whole-document versus field/operation update rules;
- behavior for renderer autosave, MCP edits, undo, and restore;
- conflict UI and recovery behavior;
- two-process locking or database compare-and-swap design;
- migration and backup requirements.

Tests must use two real processes, not only two objects in one event loop. This work follows the production-backbone design in `missing-freatures-kimi.md`; it is not a small bug fix.

### 10.4 MUSE-SYNC-001 — real remote-to-local synchronization

The minimum MUSE-TRUTH-001 repair is to remove the false automatic-save-back wording and describe remote persistence accurately.

Actual synchronization is a separate feature requiring:

- remote revision/content-hash discovery;
- local and remote modification timestamps that are not trusted as logical clocks;
- conflict detection and review;
- local/remote write ownership;
- restart and offline recovery;
- behavior when Rebuild would overwrite canvas edits;
- real compatible cloud/ComfyUI acceptance.

Do not add a polling loop or overwrite behavior without that contract.

### 10.5 GUIDE-ERRORS-001 — visible failure behavior

The filename repair is mechanical. Error UX needs one explicit choice because `TourHost` and `AboutCard` currently do not share the same notification prop path.

Choose either:

- thread the existing `notify` callback deliberately through App → TourHost and Settings → AboutCard; or
- use a main-process error dialog through a testable handler boundary.

Do not leave empty catches and do not create an unhandled rejection. Test missing resource, copy failure, and PDF-viewer failure with the chosen path.

### 10.6 SCENE-WEBGL-001 — supported fallback matrix

The current host fails to create WebGL in the spawned headless browser. The supervisor must identify supported browser/platform combinations and acceptable software-rendering flags before the agent changes launch arguments.

The final acceptance must produce real PNG frames and an MP4, attach it to the correct shot, and clean up the browser/server/work directory. Electron's SwiftShader settings do not automatically apply to this spawned browser.

---

## 11. Additional focused packet specifications

### 11.1 MUSE-API-001 — repair renderer/preload agreement

**Prerequisite:** MUSE-GRAPH-001 accepted.

**Allowed files:** `src/preload/index.js`, `src/renderer/src/components/Director.jsx`, and, only with explicit preservation of its existing diff, `src/renderer/src/components/Create.jsx`; focused contract tests and suite registration.

**Required behavior:**

- Choose the existing `cloud.openMuse`/`cloud.museSaved` API or add a documented top-level alias. Do not leave divergent names.
- Director saved-state checks and open/rebuild calls reach the intended main channels with film ID, scene ID, and regen flag.
- Create's new call reaches the same contract.
- A static contract test compares renderer member calls with actual preload exports and fails on the original Muse mismatch.
- No other renderer API behavior changes.

**Verification:** service/contract tests, build, and actual UI calls with main/provider side effects faked at the authorized boundary. A real cloud opening remains unverified unless explicitly authorized.

### 11.2 CREATE-CONTEXT-001 — remove stale film context

**Prerequisite:** the current Create change still exists and the user permits editing that file.

**Required behavior:**

- Film A → standalone shot clears A's context.
- Film A → film B cannot show or open A.
- Continue/frames/new-template transitions do not inherit film context.
- A scene reorder cannot redirect the button through an old array index.
- Film/scene/shot identity uses stable IDs carried by the original handoff, not only display positions.
- Existing Create user changes remain intact.

Add transition tests and exercise the actual UI. Do not fix only the visible notice while leaving `openMuse` bound to stale state.

### 11.3 MUSE-TRUTH-001 — make persistence wording truthful

Until real synchronization exists, replace claims that canvas edits automatically save back to the app with an accurate description of remote saved-workflow reuse and local rebuild behavior.

Keep the existing warning that Rebuild overwrites canvas edits. Do not claim local synchronization, revision detection, or conflict handling. Check both Director and current Create text. This wording repair does not make the full remote workflow verified.

### 11.4 GUIDE-PATH-001 — repair the resource target

Use the actual bundled guide as the canonical resource unless the supervisor deliberately chooses a rename. The main handler's source path must exist in source and packaged resource layouts.

Add an automated resource-existence check that reads the same configured filename rather than duplicating an unrelated string where practical. Verify both Tour and Settings entry points. Error visibility remains GUIDE-ERRORS-001 unless both packets are explicitly combined.

### 11.5 BLENDER-NAV-001 — preserve navigation intent

Implement an explicit `openBlender({ filmId, sceneId })`-style intent through App and Blender. Do not rely on the production list's first row.

Required tests:

- Film B is selected when film A sorts first.
- Story Builder and Look Dev supply their current film.
- A supplied scene is selected when the destination supports scene focus.
- Direct menu navigation without an intent retains documented behavior.
- Missing/deleted target IDs show a recoverable message rather than a blank page.

Do not change Blender export content in this packet.

### 11.6 QUEUE-SAVE-001 — durable queue state

Use temporary-file-plus-rename persistence consistent with the other stores. A failed save must become visible through the queue's state/error path; do not silently continue while claiming resume is safe.

Test:

- normal state round trip;
- process interruption between temporary write and rename;
- simulated write/rename failure;
- disk-full/permission-style errors through injected filesystem operations;
- no duplicate renders during recovery.

If error propagation requires changing long-running queue control, split that into a separately designed packet rather than throwing an unhandled asynchronous error.

### 11.7 GPT-BUNDLE-001 — remove the browser/Node coupling

Separate pure GPT model metadata from the Node filesystem/API implementation using the smallest module boundary. Settings must import only browser-safe metadata; the main/service path retains the real API implementation.

Verify the original build warning is gone, Settings model choices still work, `node test/gptimages.mjs` passes, and the packaged Settings page is exercised. Do not change model IDs or prices in this packet.

### 11.8 TEST-BLENDER-001 — repair the test double honestly

Supply the `mathutils` names and minimal behavior required by the code under test. Do not remove builder assertions or replace the workflow with a screenshot/mock success claim.

Run the Python storyboard test and the parent `node test/storyboard.mjs`. Report separately that this remains a fake-Blender unit test; only real Blender can establish actual compatibility.

### 11.9 TOUR-COPY-001 — satisfy the content rule

Shorten the Create “What happens” tour copy to the existing 260-character limit while preserving the essential guidance. Do not increase the limit or remove the test. Run `node test/tours.mjs` and inspect the actual tour card at supported window sizes.

---

## 12. Release gate: RELEASE-GATE-001

Do not call the repair programme complete until the accepted changes pass the checks relevant to their actual paths.

### Required source checks

```bash
npm run build
npm run test:all
```

Run focused tests before these. `npm test` is not graph verification when it prints a skip. For graph-related changes, run graph parity with `IV_STUDIO_WORKFLOWS` pointing to the actual GUI-export fixtures and record the result.

### Required real scenarios

- Director open/saved/rebuild calls reach the intended scene, with no wrong-context transition.
- Built Director graphs retain all intended LoRAs and references.
- Real compatible ComfyUI execution if claimed; otherwise mark it unverified.
- Guide opens from both UI locations in source and packaged layouts.
- Imported storyboard images complete the approved package contract without false staleness.
- Blender opens film B when film A sorts first.
- Every supported Activity destination works in embedded and popped-out chat.
- Scene Builder produces and attaches real media on the supported fallback configuration.
- Queue save failures and restarts do not silently lose recovery state or duplicate renders.
- Two actual processes cannot silently overwrite each other's accepted production/edit changes after the storage work.

### Reporting skips

List every skipped Python, real Blender, real GPU, real provider, packaged-app, and Windows/macOS check. A skipped gate is not a passed gate.

---

## 13. Common failure responses

### “The build passed, so I fixed the runtime issue”

Incorrect. Build again after the fix, but also call the actual renderer/preload/service path.

### “The old test expected another name, so I renamed the app resource”

Incorrect unless the user explicitly requested a product rename. Repair stale test lookup and preserve current resource identity.

### “I stamped every imported image with the current style”

Not acceptable without the compatibility decision. That hides the contract problem rather than solving it.

### “I made Director open, so the workflow is fixed”

Incorrect. The graph must also preserve character LoRAs, correct scene identity, truthful persistence, and actual execution evidence.

### “I added a catch so the queue keeps running”

Not sufficient. The user needs an explicit durable-error state; a failed save cannot be presented as recoverable.

### “Two service instances in one process passed”

Not sufficient for the storage race. Use two actual processes and force interleaving.

### “Real Blender/ComfyUI was unavailable, so the fake test proves it”

Incorrect. Report the real path as unverified.

---

## 14. Mandatory report format

```markdown
## Packet
- ID:
- Audit gap:
- Status: completed / blocked / partial

## Reproduction
- Exact failing command/scenario before the fix:
- Observed failure:
- New regression test failed before the fix: yes/no/not applicable, with evidence

## Repair
- Exact behavior changed:
- Compatibility preserved:

## Files changed
- `path` — purpose

## Verification
- Each exact command/scenario and observed result:
- Build result:
- Real UI/media/provider/package result, where required:
- `git diff --check` result:

## Not verified
- Every unavailable real platform/provider/runtime:

## Remaining
- In-scope issues, or “none”:
- Pre-existing/unrelated failures, kept separate:

## Working tree
- Existing user changes preserved:
- Generated artifacts removed:
- Files changed outside packet scope, with explanation; expected answer is none:

## Next action
- Stop and wait for supervisor review.
```

Do not mark a packet completed while its covering tests are red, its actual required scenario is unexercised, or its implementation contains placeholders. Do not claim the entire audit is resolved after one packet.
