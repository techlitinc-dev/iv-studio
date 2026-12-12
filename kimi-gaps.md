## Current broken links, workflows, and verification gaps

**Purpose:** record defects found by inspecting and exercising the current IV Studio checkout. This is a bug audit, not another feature roadmap.

**Scope:** local source, current uncommitted `Create.jsx` work, production build, offline regression suite, documentation/resource links, renderer-to-preload calls, and selected workflow hand offs. No application code was changed during this audit.

## 1. Executive summary

Yes. The current checkout contains confirmed broken workflows.

The most important are:

1. **Director/Muse is unreachable from its UI because renderer and preload disagree on the API namespace.**
2. **When the Director graph is built, its speed-LoRA pass overwrites the chained character LoRAs.** The resulting workflow does not preserve the advertised character setup.
3. **The bundled PDF guide has a filename mismatch and fails to open. Both callers suppress the error.**
4. **Imported preproduction storyboard images are immediately marked stale because import omits the current style marker.** The normal use/approval path then rejects them.
5. **Story Builder and Look Dev lose the selected film when opening Blender.** Blender independently chooses the first project in its list.
6. **Current JSON stores do not provide cross-process compare-and-swap protection.** A stale whole-record write can overwrite another writer's changes.
7. **Scene Builder's real headless render fails on the current Linux host with `Error creating WebGL context`.**
8. **The standard regression suite is red: 115 of 123 tests passed and 8 failed.** Several failures are broken/stale tests rather than demonstrated product defects; all are itemized below.

The build itself succeeds. A successful build does not catch the runtime API and workflow mismatches described here.

### Severity used here

- **Critical:** can lose work or silently produce a materially wrong production asset.
- **High:** an advertised main workflow cannot complete or its output lacks a required input.
- **Medium:** navigation, review, recovery, or platform behavior is unreliable.
- **Low:** content quality or diagnostics problem with an easy workaround.
- **Risk:** code-level weakness confirmed, but the triggering user failure was not observed in this audit.

---

## 2. Verification baseline

| Check | Result | Meaning |
|---|---|---|
| `npm run build` | **Passed** | Main, MCP, preload, and renderer bundles were produced. |
| `npm run test:all` | **Failed: 115/123 passed** | Eight failing test files: `tours`, `sizzle-cut`, `nodepacks`, `mac-update`, `storyboard`, `preproduction`, `scenebuilder`, `cloudprep`. |
| `npm test` | **Exited successfully without running parity checks** | Printed `skip: set IV_STUDIO_WORKFLOWS to the folder with the GUI exports`. This is not graph verification. |
| Python/aiohttp gate tests | **Skipped** | No suitable Python with aiohttp was found by the runner. |
| Relative Markdown links | **21 checked; no missing target** | Covered 25 top-level, `docs/`, and `blender/` documents; not a complete external-link crawl. |
| Preload calls versus main handlers | **622 unique literal calls checked; none lacked a main handler** | This checks IPC channel names only, not renderer namespace/member correctness. |
| Renderer member calls versus preload exports | **Three mismatches found, all Muse** | `muse.openMuse` in Create and Director; `muse.museSaved` in Director. No other literal member mismatch was found by this static check. |
| Tour targets | **Selectors and requested tour IDs passed** | The separate tour-copy length rule failed. |
| Selected external links | **Reachable when checked** | The newsletter page, repository skill page, and pinned Muse workflow URL responded. This does not certify every external URL. |

No real NVIDIA render, ComfyUI job, real Blender installation, Windows/Mac package, RunPod/Modal account, or paid service was exercised. Findings requiring those environments remain explicitly unverified below.

---

## 3. Confirmed product defects

### GAP-01 — Director workflow UI calls a nonexistent preload namespace

**Severity:** High
**Confidence:** Confirmed by exact source-contract mismatch.

**Evidence**

- Director calls `window.ivstudio.muse.museSaved(...)` at `src/renderer/src/components/Director.jsx:102` and `window.ivstudio.muse.openMuse(...)` at `src/renderer/src/components/Director.jsx:108`.
- The current uncommitted Create work also calls `window.ivstudio.muse.openMuse(...)` at `src/renderer/src/components/Create.jsx:215`.
- Preload exposes these as `cloud.openMuse` and `cloud.museSaved` at `src/preload/index.js:329`–330, inside the `cloud` object that begins at line 299.
- There is no top-level `muse` object exposed by preload.

**User impact**

- Director cannot check saved workflow state through this call.
- Clicking **Director workflow** reaches `undefined` instead of the `muse:open` main handler.
- The new Create button has the same failure.
- The production build passes because JavaScript does not validate this runtime property access during bundling.

**Required repair**

Choose one canonical API namespace and make renderer/preload agree. Add a renderer-to-preload contract test that exercises the actual exposed object, not only matching IPC strings. Test both opening and saved-state checks from Director and the new Create entry point.

---

### GAP-02 — Director graph construction overwrites character LoRAs with the speed LoRA

**Severity:** Critical
**Confidence:** Confirmed by a pure graph-building reproduction.

**Evidence**

`buildSceneWorkflow()` performs operations in this order at `src/service/muse.js:103`–106:

```text
chainLoras(graph, bundle.loras)
setSpeedLora(graph, bundle.speedLora)
patchDirector(...)
```

`setSpeedLora()` then loops over **every** `LoraLoaderModelOnly` node and replaces its first widget with `DMAD_LORA` (`src/service/muse.js:52`–55). That includes the character LoRA nodes just added by `chainLoras()`.

A reproduction using one character LoRA produced two loaders with these values:

```text
[
  "loras/MiniMax H3/Turbo/minimax_h3_DMAD_4step_full_lora_avg_rank_39_bf16.safetensors",
  "loras/MiniMax H3/Turbo/minimax_h3_DMAD_4step_full_lora_avg_rank_39_bf16.safetensors"
]
```

The requested `loras/tess.safetensors` character loader no longer existed.

**Why the test suite missed it**

- `test/muse.mjs` passes.
- Its combined `buildSceneWorkflow` test checks the loader count and the first loader's speed LoRA, but never checks that the added character LoRA survives (`test/muse.mjs:95`–106).
- `muse.mjs` is also absent from both `test/run-all.mjs` and the main loop in `scripts/ci-linux.sh`.

**User impact**

The generated Director graph claims to include cast LoRAs but silently discards them. Character identity can therefore be wrong even when the UI says the faces, previz, voices, and LoRAs were attached.

**Required repair**

Track the original speed-loader node ID and change only that loader, or apply its speed setting before adding character loaders. Add a regression test asserting every requested character LoRA, its strength, graph order, and link integrity after the complete build. Register Muse tests in the standard and CI suites. Validate the final graph in a real compatible ComfyUI before calling the workflow verified.

---

### GAP-03 — The PDF guide points at a file that does not exist, and errors are hidden

**Severity:** High
**Confidence:** Confirmed by path existence checks.

**Evidence**

- Main opens `resources/guide/Techlit Studio Guide.pdf` at `src/main/index.js:4134`–4141.
- The repository actually contains `resources/guide/IV Studio Guide.pdf`.
- The requested path is absent; the actual file exists.
- Both UI callers discard the rejection with an empty catch:
  - `src/renderer/src/components/Tour.jsx:192`
  - `src/renderer/src/components/Settings.jsx:1195`

**User impact**

**The full guide (PDF)** and **The guide (PDF)** do not open the bundled document. The user receives no explanation.

**Required repair**

Use one canonical resource name or rename the resource deliberately, then test the main handler against the real resource tree. Show a notification on failure instead of swallowing it. Include a packaged-app check because the code intentionally copies the guide out of packed/AppImage resources before opening it.

---

### GAP-04 — Imported storyboard images are immediately stale and cannot be used normally

**Severity:** High
**Confidence:** Confirmed by `test/preproduction.mjs` and an instrumented import reproduction.

**Evidence**

- Import creates storyboard records at `src/service/preproduction.js:582`–594 without a `style` field.
- Native generation writes `style: STORYBOARD_STYLE` at `src/service/storyboard.js:255`.
- The current style is `4` (`src/service/storyboard.js:9`).
- Freshness requires both a matching fingerprint and current style at `src/service/storyboard.js:64` and `src/service/storyboard.js:170`; a missing style defaults to `1`.
- `approve()` rejects the stale record at `src/service/storyboard.js:283`, and `useImage()` calls that approval first at lines 296–298.

The instrumented import showed equal stored/current fingerprints while the public board still returned `status: "stale"`:

```text
stored="f3b1c3bd89d9328b" current="f3b1c3bd89d9328b" status="stale"
```

The mismatch is therefore the omitted style/version metadata, not changed story content.

**User impact**

An imported package can pass validation, copy its media, and create an editable film, yet all imported beat images appear stale. Approval/use can demand regeneration, undermining the portable preproduction workflow and potentially incurring unnecessary render cost.

**Required repair**

Define an explicit package-to-native storyboard style migration. Do not blindly stamp arbitrary external pixels as the current native style without a contract decision; either preserve a compatible external style deliberately or import with an honest review state that does not falsely imply the story changed. Test approval, direct-video handoff, animatic use, and re-export after import.

---

### GAP-05 — Story Builder/Look Dev to Blender loses the selected film

**Severity:** Medium
**Confidence:** Confirmed by the navigation and destination state logic.

**Evidence**

- Story Builder's **Export to Blender** calls only `go('blender')` at `src/renderer/src/components/StoryBuilder.jsx:420`.
- Look Dev's Blender button does the same at `src/renderer/src/components/LookDev.jsx:691`.
- App's shared `go` is only `setPage` in the context at `src/renderer/src/App.jsx:606`; it carries no film or scene intent.
- Blender maintains its own `filmId` and, on mount, selects `list[0]` when empty (`src/renderer/src/components/Blender.jsx:63`–68).

**User impact**

With multiple films, the destination can show a different film from the one the user was editing. The handoff appears to work but requires the user to notice and correct the selection. Scene/beat context is also lost.

**Required repair**

Add a typed navigation intent such as `openBlender({ filmId, sceneId })`, pass it through App, and initialize Blender from it. Test with at least two films where the edited film is not first in the production list. Apply the same review to other generic Blender back/links where context is expected.

---

### GAP-06 — Activity records entities that its Open action cannot open

**Severity:** Medium
**Confidence:** Confirmed by comparing the producer and consumer reference lists.

**Evidence**

- Activity records `jobId`, `projectId`, `editId`, `filmId`, `sequenceId`, `imageId`, `songId`, `voiceId`, `lineId`, `characterId`, `batchId`, `trainingId`, `sizzleId`, `rebuildId`, and `shinobiId` at `src/service/activity.js:38`.
- `ActivityLog`'s `OPENS` supports only edit, shot project, film, sequence, images, music, lines, and voices at `src/renderer/src/components/ActivityLog.jsx:24`–33.
- App's `openRef` has no destination for job, character, batch, training, sizzle, rebuild, or Shinobi references (`src/renderer/src/App.jsx:640`–648).

**User impact**

Successful agent entries whose only useful reference is one of the unsupported types have no **Open** link, despite the Activity feature promising a link to what the agent touched. This is especially visible for training, batch, Sizzle, Rebuild, Shinobi, and character operations.

**Required repair**

Define a typed entity-link registry shared by activity production, ActivityLog, App, and the popped-out chat. Either support every recorded entity or deliberately omit unsupported references from the link contract. Test both embedded and popped-out chat navigation.

---

### GAP-07 — Current Create work can retain a previous film's Director context

**Severity:** Medium
**Confidence:** Confirmed by state-transition inspection; applies to the current uncommitted `Create.jsx` change.

**Evidence**

- `filmCtx` is introduced at `src/renderer/src/components/Create.jsx:209`.
- It is set only in the `incomingRun.from === 'film'` branch at lines 536–542.
- Other incoming-run types, a fresh form, and the no-incoming-run path do not clear it.
- The notice and button render whenever `filmCtx` is truthy at lines 808–817.
- Scene identity is recovered through the current array position `p.scenes[scene - 1]`, rather than a stable scene ID carried by the handoff.

**User impact**

After opening a film shot, a later non-film or fresh shot can still display and invoke the previous film's Director workflow. A reordered/changed scene list can also make index-based recovery select the wrong scene. GAP-01 currently prevents the call from working, but fixing only the namespace would expose this wrong-context behavior.

**Required repair**

Clear film context on every non-film/new-shot transition, carry stable film/scene/shot IDs in the original handoff, and resolve by ID. Add state-transition tests: film A → standalone shot, film A → film B, and scene reorder before opening Director.

---

### GAP-08 — Muse's advertised automatic save-back is not implemented as a local round trip

**Severity:** High
**Confidence:** Confirmed by the available save/read paths; no remote-to-local watcher was found.

**Evidence**

- Director tells the user that canvas edits “save back to the app automatically” at `src/renderer/src/components/Director.jsx:155`; the current Create text makes a similar claim.
- Main can open the remote saved flow at `src/main/index.js:2186`–2194.
- Main writes local and remote copies only while building the flow at lines 2270–2276.
- `muse:saved` checks only the local file at line 2278.
- No subscription, watcher, polling loop, or remote-revision import updates the local JSON after a user edits the canvas.

**Nuance**

Reopening can reuse the **remote** saved flow, so cloud-side persistence may work. That is not the claimed synchronized local round trip. Local metadata and conflict handling do not reflect later remote edits.

**User impact**

Users can believe the app's saved scene workflow contains their canvas edits when its local copy does not. Rebuilding can overwrite canvas work; the UI warns about that, but there is no revision comparison to show what changed.

**Required repair**

Either remove the automatic-save-back claim and describe remote-only persistence accurately, or implement versioned remote-to-local synchronization with hashes, conflict handling, restart recovery, and tests. Do not silently overwrite a locally rebuilt flow or a remotely edited one.

---

### GAP-09 — Current stores permit stale whole-record overwrites across clients/processes

**Severity:** Critical risk with a reproduced stale-write primitive
**Confidence:** The missing guard and stale-write behavior are confirmed; an actual user race was not observed.

**Evidence**

- `Productions.write()` increments a revision and replaces the JSON file, but accepts no expected revision (`src/service/productions.js:667`–675).
- `Productions.patch()` reads and writes without a revision precondition at lines 982–988.
- Only the Story Builder `operate()` path checks `expectedRevision` (`src/service/productions.js:989`–995).
- `Edits.save()` replaces the whole edit without any expected-revision check (`src/service/edits.js:121`–125).
- Edit saves arrive from the renderer, main-process operations, and the separate MCP server. The editor has external-change reload behavior, but no persisted compare-and-swap guard.

A two-client reproduction read the same production, let A change the story, then let B write its stale snapshot with a new logline. The final record was:

```json
{
  "story": "Before",
  "logline": "Written by B",
  "revision": 2,
  "firstWriteSurvived": false
}
```

**User impact**

Concurrent app/MCP/window activity can lose creative changes while still appearing successfully saved. Atomic rename prevents a partially written JSON document; it does not prevent this logical lost update.

**Required repair**

Do not fix this with another local UI-only check. Add transactional compare-and-swap at the persistence/command boundary, with conflict errors and reviewable recovery for every writer. Cover two service instances and two actual processes, including renderer autosave racing an MCP edit. This belongs to the production-backbone work in `missing-freatures-kimi.md`, but the current risk should be documented now.

---

### GAP-10 — Scene Builder's real headless render fails on the current Linux host

**Severity:** High on this host; platform/environment scope must be retained
**Confidence:** Confirmed by the real headless-browser branch of `test/scenebuilder.mjs`.

**Observed error**

```text
Error: Error creating WebGL context.
  at window.setup (.../app.js)
  at SceneBuilder.render (src/service/scenebuilder.js:397)
```

**Evidence**

- The test found a browser and entered the real render path at `test/scenebuilder.mjs:143`–152.
- Scene Builder launches an external headless browser at `src/service/scenebuilder.js:375` with `--ignore-gpu-blocklist` and `--enable-webgl`, but no explicit software-WebGL fallback.
- Electron's own SwiftShader switches in `src/main/index.js` do not automatically configure this separately spawned browser.

**User impact**

Scene Builder rendering and the attach-guidance workflow fail before producing media on this host. This may be fixable through browser launch configuration, but the report should not assume all Linux machines fail identically.

**Required repair**

Add a tested headless software-rendering fallback for supported Chrome/Chromium/Edge configurations. Verify actual PNG frames, MP4 creation, attach-to-shot, and cleanup. If a supported browser cannot provide a suitable context, show a setup-specific message rather than a generic page failure.

---

## 4. Test failures that do not currently prove a product defect

These failures still need repair because they make the standard suite unreliable and hide regressions.

| Test | Confirmed cause | Product conclusion |
|---|---|---|
| `tours` | The Create tour's “What happens” copy is 321 characters against the project's 260-character rule (`src/renderer/src/tours.js:55`, `test/tours.mjs:28`). | Content-quality gate failure, not a missing target. The selector checks passed. Shorten or deliberately revise the rule. |
| `sizzle-cut` | The test file itself has an unescaped apostrophe in `name: 'DD'S Techlit AI Solutions'` at `test/sizzle-cut.mjs:58`. Node throws before running tests. `src/service/sizzlecut.js` passes `node --check`. | Sizzle's first-cut tests are not running; no product failure is proven by this error. |
| `nodepacks` | The test expects `ComfyUI-Techlit-Studio`, while the manifest and bundled directory are `ComfyUI-IV-Studio` (`test/nodepacks.mjs:43`, `resources/models.json:1706`–1709). | Stale test expectation. The actual manifest/bundle names agree. |
| `mac-update` | The test calls `file('Techlit Studio.zip')` but expects a URL for `IV Studio.zip` (`test/mac-update.mjs:65`). The implementation correctly encodes the supplied name at `src/service/macupdate.js:51`–56. | Broken test assertion, not evidence of a bad updater URL. |
| `storyboard` Python portion | The fake `mathutils` supplies only `Vector`, while `previz_build.py` imports `Matrix`, `Quaternion`, and `Vector` (`test/blender_storyboard.py:128`–131, `resources/blender/previz_build.py:25`). | Broken test double. Real Blender compatibility remains unverified here. |
| `cloudprep` | The RunPod bundle assertion expects the old `ComfyUI-Techlit-Studio` name (`test/cloudprep.mjs:199`), while the bundle builder uses the manifest's current name (`src/service/runpod.js:189`). | Stale test expectation. Real pod startup was not exercised. |

### Consequence

`npm run test:all` cannot currently serve as a clean release gate. Fix product defects and test defects separately, then rerun the complete suite. Do not mark stale tests as expected failures merely to obtain a green run.

---

## 5. Additional reliability and verification gaps

### GAP-11 — The default test command can succeed without testing graph parity

**Severity:** Medium verification gap

`npm test` runs only `node test/graph-parity.mjs`. Without `IV_STUDIO_WORKFLOWS`, it prints a skip and exits zero. A developer or automated job can therefore report success without comparing any graph. CI/release documentation should make this state visibly “skipped,” and a release gate should require the real fixture path when graph parity is claimed.

### GAP-12 — Queue persistence is neither atomic nor allowed to report its own failure

**Severity:** Risk

`RenderQueue.save()` writes directly to the final JSON file and catches every error without reporting it (`src/service/renderqueue.js:67`–71). A disk-full/permission failure can leave the visible queue running without durable resume state; a process crash during the write can damage that state. The queue's resume feature is useful, but its persistence boundary is weaker than the production and edit stores' temporary-file-plus-rename pattern.

Use atomic persistence and expose a durable-error state. Add write-failure and crash-during-save tests. Do not silently continue an expensive overnight run while claiming its recovery state is saved.

### GAP-13 — Browser bundling warning around GPT Image constants

**Severity:** Risk, not a confirmed broken workflow

The build reports that `node:fs` was externalized for browser compatibility because `src/renderer/src/components/Settings.jsx:16` imports `GPT_MODELS` from `src/service/gptimages.js`, whose API implementation imports filesystem code at line 6.

Settings currently needs only model constants, and no failing Settings path was observed. Nevertheless, browser code should not depend on a module containing Node-only implementation. Move pure model metadata into a browser-safe module or expose it through the existing settings/status boundary. Add a packaged-window smoke test before treating the warning as harmless.

### GAP-14 — Important runtime and platform paths remain unverified

The following are not certified by the green portions of the suite:

- Real Director graph execution in ComfyUI, including all reference slots and LoRA behavior.
- Real Blender storyboard/VSE execution; the Python test currently fails before reaching its assertions.
- Real paid/local generation and finishing paths.
- Real RunPod/Modal startup, upload, workflow save, and reconciliation.
- Real Windows and macOS install/update behavior.
- A complete Electron UI run covering every navigation/handoff path.
- Every external hyperlink in documentation, model catalogs, credits, and setup pages.

These should be reported as **not verified**, not as working and not as broken without evidence.

---

## 6. What appears intact within this audit's limits

- The production build completes.
- All 622 unique literal preload IPC calls have corresponding literal main-process handlers.
- The only renderer member mismatches found by the static API scan were the three Muse accesses described above.
- All 21 checked relative Markdown links resolve to existing local targets.
- Tour IDs and selectors referenced by the current components were found.
- The sampled newsletter, repository skill, and pinned Muse workflow URLs responded.
- The actual bundled node-pack directory names agree with the current manifest; the failing assertions use an older name.
- The Muse graph test passes, demonstrating why its current assertions are insufficient rather than proving the final graph is correct.

These are narrow positive results. They do not negate the confirmed failures above.

---

## 7. Recommended repair order

### First: stop wrong or unreachable Director output

1. Fix GAP-01's renderer/preload namespace mismatch.
2. Fix GAP-02's LoRA overwrite and strengthen/register its tests.
3. Resolve GAP-08's save-back claim or implement the real synchronized round trip.
4. Fix GAP-07's stale film context before exposing the new Create button.

### Second: restore broken user handoffs

5. Fix GAP-03's guide resource and show errors.
6. Fix GAP-04's imported storyboard state migration.
7. Carry film/scene identity through Blender navigation (GAP-05).
8. Complete or deliberately constrain Activity links (GAP-06).

### Third: protect work and restore meaningful gates

9. Design and implement transactional conflict protection for GAP-09; include real multi-process tests.
10. Add a supported Scene Builder software-WebGL path for GAP-10.
11. Repair the stale/broken tests in section 4 without weakening assertions.
12. Make queue-save failures visible and atomic (GAP-12).
13. Require graph fixtures for any release that claims graph parity and record skipped external/hardware checks explicitly.

---

## 8. Regression checklist for the eventual fixes

- Open Director from Director and Create; confirm the same intended film and scene reach the main handler.
- Build a Director graph with a speed LoRA and two character LoRAs; assert all three, their strengths, and valid links.
- Edit a remote Director workflow, restart the app, and verify the documented persistence/conflict behavior.
- Open the guide from both Tour and Settings in source and packaged layouts; simulate failure and verify a visible message.
- Import a preproduction package with two approved/current beat images; inspect, approve, use in video, play animatic, and re-export without false stale states.
- Open Blender from film B while film A sorts first; verify film B and the intended scene are selected.
- Open every supported Activity entity from embedded and popped-out chat.
- Move film A → standalone → film B in Create; verify no stale Director context survives.
- Race two actual processes writing a production and an edit; verify one receives a conflict and neither change disappears silently.
- Render and attach a real Scene Builder clip on a GPU-less supported Linux configuration.
- Run `npm run test:all`, `npm run build`, graph parity with real fixtures, and the affected packaged workflows; record every skipped gate.

---

## 9. Audit limitations and working-tree safety

This audit deliberately did not change the existing `src/renderer/src/components/Create.jsx` modification or other pre-existing untracked files. Build output was regenerated by the standard build; no new source/test artifact was added by the audit.

No claim here means every possible bug has been found. It means the listed issues have direct code, test, filesystem, or reproduction evidence, with broader environmental claims explicitly withheld where the required runtime was unavailable.
