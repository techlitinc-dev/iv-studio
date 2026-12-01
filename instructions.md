# AI Agent Implementation and Testing Instructions

**Purpose:** Implement the IV Studio Story Builder, storyboard generation, direct video handoff, and Blender integration, then verify them end to end.
**Source plans:** `gaps.md` and `blenderintegration.md`
**Audience:** AI coding agent implementing and testing the system
**Execution rule:** work in the vertical slices below. Do not attempt the entire production-suite vision in one change.

## 1. Mission

Build this user journey first:

```text
Generated or imported story
  → professional story/scene/shot/beat editing
  → finalized story revision
  → user-selected low-cost image model
  → one reviewable storyboard image per beat
  → user chooses:
       A. Generate video directly in IV Studio
       B. Export storyboard and film data to Blender
            → exact VSE reference timeline for a 3D animator
            → actual 3D previs rendered back to IV Studio
            → validated guidance attachment and AI video generation
```

Then complete connected Blender audio/control, remote-PC workflows, and the broader production-suite gaps in their stated priority order.

The product is a **director-controlled production system**, not an autonomous prompt generator. Every generated story, image, video, audio asset, Blender scene, and edit must remain traceable to approved source artifacts.

## 2. Required working behavior

1. Read the relevant source before changing it. The current code—not the plan—is the authority for existing behavior.
2. Inspect the working tree and preserve user changes. Do not reset, clean, reformat, or overwrite unrelated work.
3. Implement one vertical slice at a time. Finish its code, tests, documentation, and end-to-end acceptance before starting optional features.
4. Keep changes scoped. Do not fix unrelated failing tests or unrelated bugs; report them separately.
5. Match existing naming, React, Node, Python, service, and test idioms. Do not impose a new architecture on working modules.
6. Do not add a dependency unless its absence is proven and the user accepts the cost. Check `package.json` and existing imports first.
7. Blender Python remains standard-library-only plus Blender's own `bpy`/bundled modules.
8. Add tests because this repository already has a test suite. Reuse its Node test-runner conventions and plain-Python test approach where practical.
9. Do not claim completion from imports, type checks, or fake processes alone. Exercise the actual UI/service/Blender path the user will receive.
10. Do not commit, push, release, install system software, or contact external services beyond the user's explicit authorization.

## 3. Non-negotiable architecture and safety

### 3.1 Source of truth and revisions

- `Productions` and its production JSON remain the persisted source of truth for story data.
- React state holds selection, local drafts, active gestures, and pending change sets only. Do not create a competing story store.
- Every act, scene, shot, beat, reference, storyboard image, change set, approval, render batch, and Blender bundle has a stable ID.
- Reordering changes order only. Split/merge creates new IDs and records ancestry.
- Every mutable artifact has a revision, parent revision, content hash/fingerprint, author/origin, and approval state.
- Writes use expected-revision checks and atomic persistence. Atomic rename alone does not prevent lost updates across Electron and MCP processes.
- Restoring a revision creates a new revision and preserves later history.
- Upstream changes mark exact dependents stale; they never silently delete prompts, images, references, approvals, takes, or edits.
- Generated media stays in the Library when scenes/shots are removed.

### 3.2 AI behavior

- AI never writes directly into the production JSON or streams tokens into the editor.
- AI returns a pending, validated change set with `base_revision`, scope, operations, protected fields, assumptions, and downstream effects.
- Users can accept all, accept selected operations, edit, regenerate, or discard a proposal.
- AI and template operations honor field-level locks and intentional overrides.
- If the base revision advanced, show a rebase/conflict review; never silently overwrite intervening work.
- Paid, destructive, install, settings, training, and privileged actions retain explicit approval behavior.

### 3.3 File, process, and credential safety

- Never execute Python received in a transferred bundle. Bundles are data. Use the installed, trusted builder/add-on code.
- Render to temporary paths and atomically publish completed media and manifests. The attach request is written last.
- Automatic imports accept only registered bundles, regular files, and paths contained inside the expected output directory.
- Validate manifests, schemas, media, IDs, paths, hashes, and durations before mutation.
- Use executable argument arrays, not shell-built command strings.
- `bpy` runs only on Blender's main thread. Worker threads perform MCP I/O, downloads, hashing, and probes only.
- Long Blender renders run in a separate Blender process against a saved snapshot. Never silently overwrite the user's `.blend` path.
- No credentials, API keys, authorization headers, or signed URLs go into bundles, `.blend` files, prompts, custom properties, logs, or diagnostics.
- Folder watching never mutates an IV Studio edit or an animator's working scene by itself.

### 3.4 Reference and render isolation

- Storyboard images are planning assets, not final frames.
- Blender creates a dedicated **IVS Storyboard Reference** VSE scene.
- An optional `REF_STORYBOARD` channel in the working VSE is muted and excluded from rendering by default.
- Reference images never appear in the 3D render or AI guidance clip.
- Greybox previs supplies camera/blocking guidance only. It does not supply final lighting, materials, acting, cloth, facial behavior, or visual style.

## 4. Existing code to reuse

### Story and creative services

- `src/service/productions.js`: projects, scene/shot edits, prompt history, guidance, rough cuts, shared production state.
- `src/service/contract.js`: intent, locks, motion styles, and motion principles.
- `src/service/beats.js`: timed-beat validation and H3 timeline compilation; current maximum five beats per shot.
- `src/service/planner.js`: AI Shot Contract proposals, frozen fields, and diffs.
- `src/service/camera.js`, `staging.js`, `grammar.js`, `filmcraft.js`, `preflight.js`, `review.js`: camera, blocking, film-language checks, prompt tools, preflight, and take review.
- `src/service/screenplay.js`: Fountain/script parsing and scene extraction.
- `src/service/bible.js`: character identity, image roles, look/manner/voice, and model-specific presentation.
- `src/service/images.js`: existing image-model discovery and generation.
- `src/service/h3guide.js`: pinned, hashed official MiniMax H3 guides.

### Existing story UI

- `src/renderer/src/components/StoryRefine.jsx`: scene/shot word editing in a separate window.
- `src/renderer/src/components/Projects.jsx`: wizard, board, coverage, and `ShotDrawer`.
- `src/renderer/src/components/FilmBoard.jsx`: panel/table/lines views and large-film filtering.
- `src/renderer/src/components/Create.jsx`: existing vertical timed-beat editor and render controls.
- `src/renderer/src/components/StoryExplorer.jsx` and `StoryMap.jsx`: story navigation, assistant, and playback.
- `src/renderer/src/components/CraftKit.jsx`: cinematography and prompt tools.

Unify these through shared components and services; do not create another disconnected story editor.

### Blender implementation

- `src/service/blender.js`: discovery, bundles, local Blender processes, watches, runs, and guidance attachment.
- `resources/blender/previz_build.py`: greybox scene, cameras, mannequins, blocking, VSE sound, and render manifests.
- `blender/link/iv_studio_link.py`: small offline Import/Export add-on.
- `blender/iv_studio/`: full MCP add-on, bridge, discovery, operators, film export, shot export, panels, and VSE media helpers.
- `src/mcp/server.js`: `export_blender_bundle`, `attach_guidance`, image/audio/generation/edit tools.
- `src/main/index.js`, `src/preload/index.js`, `src/renderer/src/components/Blender.jsx`: desktop Blender integration.
- `test/blender.mjs`, `test/guidance.mjs`: current fake-Blender and guidance tests.

Baseline verified while planning: 9 Blender tests and 3 guidance tests passed. These did not use real Blender.

## 5. Core contracts to implement

### 5.1 Story operation and change set

Use pure, validated operations with inverse operations:

```yaml
operation:
  productionId: film_01
  expectedRevision: 12
  type: update_field | insert | reorder | split | merge | duplicate | apply_template | approve | restore
  path: scenes[SC03].shots[SC03_SH07]
  value: <validated value>
  actor: user | agent | system
  label: Clarify Mara's decision
```

```yaml
change_set:
  id: cs_018
  base_revision: 12
  scope: SC03
  intent: Clarify why Mara chooses to stay.
  operations: [<story operations>]
  protected_fields: [dialogue, character_identity, approved_camera]
  downstream_effects:
    stale_prompts: [SC03_SH06, SC03_SH07]
    stale_storyboard_images: [beat_02]
    preserved_takes: all
```

Apply through one transaction:

```text
UI gesture or accepted proposal
  → validate operation + locks + expected revision
  → atomic write + undo record + content fingerprint
  → emit change event while preserving selection
  → update exact stale dependencies
```

### 5.2 Beat identity and frame model

Keep existing seconds-based compatibility at the service boundary, but edit timing in integer frames:

```yaml
shot_id: SC03_SH07
duration_frames: 144
fps: 24
beats:
  - id: beat_01
    from_frame: 0
    to_frame: 36
    action: Mara notices the letter.
    performance: Guarded; held breath.
  - id: beat_02
    from_frame: 36
    to_frame: 96
    action: He offers the letter; she does not take it.
  - id: beat_03
    from_frame: 96
    to_frame: 144
    action: She lowers the packed bag and faces him.
```

Frames are zero-based and end-exclusive in interchange manifests. Beat IDs are internal and must not leak into H3 speaker IDs.

### 5.3 Secondary motion

Add optional, sparse direction to shot/beat performance contracts:

```yaml
secondary_motion:
  intensity: 1
  body: Her shoulders settle after she stops.
  follow_through: Her coat settles against her legs.
  contact: Bag handles swing once after the weighted landing.
  environment: Curtain fabric moves slightly after the door closes.
  end_state: All secondary motion stops while she holds eye contact.
micro_performance:
  - One quiet breath.
  - A delayed blink and small jaw release.
```

Compile the physical sequence:

```text
Intention → anticipation → primary action → delayed response → settling → meaningful stillness
```

Use at most one or two motivated responses per beat. Intensity: `0 controlled`, `1 subtle`, `2 natural`, `3 expressive`. Do not use random motion, repeated blinking/nodding, or generic `realistic natural movement` padding.

### 5.4 Storyboard manifest

Write `storyboard.json` as an additive versioned contract:

```json
{
  "schemaVersion": 1,
  "bundleId": "<uuid>",
  "storyboardRevision": "<approved revision>",
  "sourceStoryRevision": "<approved story revision>",
  "fps": 24,
  "fpsBase": 1,
  "aspect": "16:9",
  "modelBatches": [{ "model": "<selected model>", "preset": "reference-draft" }],
  "shots": [
    {
      "sceneId": "SC03",
      "shotId": "SC03_SH07",
      "startFrame": 0,
      "endFrame": 144,
      "beats": [
        {
          "beatId": "beat_01",
          "fromFrame": 0,
          "toFrame": 36,
          "image": "media/storyboard/SC03/SC03_SH07/beat_01.png",
          "sha256": "<content hash>",
          "imageRevision": 3,
          "sourceFingerprint": "<field hash>",
          "action": "Mara notices the letter.",
          "camera": "Medium close-up, eye level.",
          "secondaryMotion": { "intensity": 1, "endState": "Stillness." },
          "prompt": "<compiled image prompt>"
        }
      ]
    }
  ]
}
```

Cache key:

```text
beatId + sourceFieldFingerprint + compiledPrompt + model + modelSettings
+ aspect + referenceContentHashes
```

### 5.5 Exact Blender VSE timing

Convert zero-based, end-exclusive frames to one-based Blender strips:

```text
blenderStripStart = fromFrame + 1
blenderStripEndExclusive = toFrame + 1
```

A six-second, three-beat fixture must produce:

| Beat | Story frames | Blender start | Covered frames |
| --- | --- | --- | --- |
| beat_01 | 0–36 | 1 | 1–36 |
| beat_02 | 36–96 | 37 | 37–96 |
| beat_03 | 96–144 | 97 | 97–144 |

### 5.6 Blender output contracts

Preserve the planned `bundle.json` v2, `out/previz.json` v2, `out/attach.json` v2, and `out/audio.json` v1 contracts from `blenderintegration.md`.

Required behavior:

- `bundleId`, film/scene/shot/beat IDs, source fingerprints, and revisions propagate everywhere.
- Output identity is `(bundleId, batchId, shotId, sha256)` for video and `(bundleId, batchId, audioClipId, sha256)` for audio.
- Duplicate watcher events and repeated MCP calls return existing results without duplicate imports.
- `attach.json` names exactly one completed batch and is written after all media and manifests are complete.
- Film-ID mismatches, ambiguous labels, wrong bundle IDs, path escapes, partial files, and unsupported major schemas are rejected visibly.

## 6. Vertical slice 0 — baseline and shared fixtures

### Implement

- Record the current working-tree state and baseline test results.
- Create a small production fixture with two scenes, three shots, three beats in one shot, dialogue, a voice line, character/location references, secondary motion, and non-sequential scene numbering.
- Define versioned story/change-set/storyboard/Blender fixtures with backward-compatible defaults.
- Add stable beat IDs and frame conversion helpers without changing old saved stories.

### Test

```bash
node test/blender.mjs
node test/guidance.mjs
```

Add pure tests for ID migration, end-exclusive timing, source fingerprints, expected revisions, and fixture loading.

### Exit gate

- Existing data loads unchanged.
- Fixtures load in Node and Python.
- Baseline failures, if any, are classified before new work starts.

## 7. Vertical slice 1 — story operations and revision safety

### Implement

Create focused services following existing idioms:

- `storyOperations.js`: pure story operations and inverse operations.
- `storyRevision.js`: expected revisions, undo/snapshots, conflict detection, and change-set application.
- `storySelection.js`: stable act/scene/shot/beat selection paths.
- `storySync.js`: screenplay ↔ structure diff, added only when the UI reaches it.

Support insert, reorder, split, merge, duplicate, update, approve/lock, duration policies, and restore-as-new-revision. Preserve existing `editScene`/`editShot` entry points during migration.

### Test

- Reorder preserves IDs and references.
- Split/merge preserves ancestry and does not copy media files.
- Duration keep/ripple/scale/split policies behave exactly.
- Expected-revision mismatch prevents lost updates.
- Undo/redo restores every operation.
- Two-process writes cannot silently lose a guidance or voice-line update.

### Exit gate

All operations are pure and tested before wiring complex UI.

## 8. Vertical slice 2 — Story Builder professional workspace

### Implement

Build `StoryBuilder.jsx` with reusable components:

- toolbar and revision/save/conflict status;
- virtualized Story Navigator;
- breadcrumbs and linked selection;
- resizable/collapsible navigator, workspace, inspector, preview, and timeline;
- Outline/Manuscript/Scene/Shot views;
- inspector tabs for Story, Action, Camera, Performance, Beats, Continuity, Audio, References, Prompt, History/Review;
- shared `ShotBoard`/`ShotTable` and shot field components;
- approval states: Draft → In review → Approved → Locked, plus Changed/Stale/Conflict flags.

Migrate Story Refine and Shot Drawer fields into the shared inspector. Keep board, Create, and Story Explorer behavior working during migration.

### Required interactions

- Add/reorder/duplicate/split/merge/remove acts, scenes, and shots with confirmations.
- Filter by text, character, speaker, status, approval, stale state, and missing assets.
- Field-level locks and linked validation.
- Autosave debounce for text and one transaction per completed gesture.
- Multi-window events preserve local drafts and selection; same-field conflicts require review.
- Keyboard equivalents for every pointer operation and full focus management.

### Test

Use service tests plus packaged-window smoke tests. Verify every existing Story Refine/Shot Drawer edit works in Story Builder and appears on the existing board.

### Exit gate

A user can edit an entire story without raw JSON or prompt-only workarounds, and approximately 1,500-shot navigation uses lazy/virtualized rendering.

## 9. Vertical slice 3 — professional beat timeline

### Implement

Create a shared `BeatTimeline` used by Story Builder and Create:

- Scene-shot and shot-beat scopes;
- ruler, integer-frame playhead, zoom, tracks, beat clips, selection range, and waveform;
- tracks for action, performance/secondary motion, camera, dialogue, lighting, sound, motion principles, continuity, and review;
- add, move, trim, split, duplicate, delete, merge, copy/paste, and convert-beat-to-shot;
- snapping to frames, quarter seconds, neighbors, and audio cues;
- numeric fields and keyboard commands for every drag operation;
- duration keep/ripple/scale/end-fixed/split policies;
- speech fit, beat-load, motion-style, continuity, and H3 engine-limit warnings.

Keep the current five-beat maximum and no-overlap rules. Hiding a track never removes it from compilation.

### Test

- Pointer and keyboard edits produce identical frames and one undo step.
- Gaps/overlaps and off-frame values are visible and rejected appropriately.
- Speech longer than its beat is never silently stretched.
- Changing motion style checks/remaps incompatible tags visibly.
- Create and Story Builder produce identical `cleanBeats` output and compiled H3 timeline.

### Exit gate

The same beat data, validation, and compiled prompt are produced in both surfaces.

## 10. Vertical slice 4 — screenplay sync and AI change sets

### Implement

- Outline, Manuscript, and Screenplay views over the same production graph.
- Text → structure preview showing added/removed/changed scenes and affected shots.
- Structure → screenplay output as a new revision with diff.
- Three-way state when both text and structure changed: parent, text revision, structure revision.
- Pending AI change sets with selected-operation acceptance and base-revision checks.
- Route story assistant and shot-planner output through the same review drawer.

### Test

- Reparse never silently replaces manual shot edits.
- AI output arriving after manual edits produces a conflict, not an overwrite.
- Rejected operations change nothing; accepted operations create one undoable revision.
- Locked fields and exact dialogue remain unchanged unless explicitly unlocked.

### Exit gate

No AI or screenplay-reparse path can overwrite unreviewed work.

## 11. Vertical slice 5 — low-cost storyboard generation

### Implement

Create a focused storyboard service and workspace using the existing image service:

- **Model selector:** compatible ready models from the existing model service, with provider, local/cloud, readiness, speed/cost, reference support, and missing setup.
- **Default:** least expensive suitable ready model; one draft image per beat; model-appropriate low resolution, no finishing/upscaling.
- **Scope:** film, act, scene, selected shots/beats, missing, or stale.
- **Alternatives:** one per shot or first/last per shot.
- **Prompt compiler:** film look, scene/location, shot framing, beat action/pose/expression, character/wardrobe/props, lighting/mood, references, and representative moment.
- **Queue:** per-beat status, retry, cancellation, controlled concurrency, and paid-action approval.
- **Review:** contact sheet, timeline, image inspector, compare, prompt override, model retry, approval, and version history.

Do not generate text, labels, borders, timestamps, arrows, or watermarks inside image pixels. Keep those in metadata and UI.

### Test

- Three beats queue exactly three images with the selected model.
- Model changes affect new images only and preserve prior provenance.
- Retry does not disturb completed/approved images.
- Unchanged approved images never regenerate.
- Editing one beat stales only its image.
- No silent paid fallback occurs.

### Exit gate

A finalized story produces a complete, reviewable storyboard with traceable model/prompt/reference provenance.

## 12. Vertical slice 6 — direct video handoff

### Implement

After storyboard approval, offer **Generate video** with shared direct/Blender options:

- generation scope;
- video engine (H3 default; Seedance/LTX when compatible);
- text/first-frame/first+last/reference/continue modes;
- selected storyboard image as first/last/reference or none;
- duration, aspect, quality/speed, takes, seed, characters, references, dialogue/voice, sound, destination, and cost;
- prompt compiled/manual/verbatim and enhancement setting;
- finishing options and output history.

Keep the storyboard image model independent of the video model. Never attach every beat image automatically; H3 reference slots require explicit selection and budget checks.

### Test

- Only the deliberately selected storyboard image becomes video input.
- Approved contract, dialogue, and reference roles survive compilation.
- Direct path does not require Blender or generate a Blender bundle.
- Every take links to the exact story, storyboard, prompt, model, and reference revisions.

### Exit gate

A user can generate and review a real shot directly from the approved storyboard.

## 13. Vertical slice 7 — Blender storyboard VSE export

### Implement

Extend `src/service/blender.js` and the Blender builders:

- copy approved storyboard media and write `storyboard.json`;
- create **IVS Storyboard Reference** VSE scene with matching fps/fps-base;
- create one image strip per beat at exact frames;
- add shot/beat markers and strip custom properties for IDs, revisions, prompts, action, camera, performance, continuity, secondary motion, and hashes;
- add optional muted/render-excluded `REF_STORYBOARD` working-VSE channel;
- add an **Animator notes** text block with secondary-motion and continuity instructions;
- preserve existing scenes and never overwrite the working `.blend`;
- report missing/stale images and timing changes before export.

The Blender PC treats bundles as data only and uses installed builder code, never transferred Python.

### Test

- Three strips start at frames 1, 37, and 97 and cover 36/60/48 frames.
- Relative paths, markers, metadata, and VSE scenes survive save/reopen.
- Final 3D render contains no storyboard pixels.
- Re-export reports only changed images/timings and never edits the animator's file.

### Exit gate

A real Blender installation opens the bundle and gives the animator a scrubbable, render-isolated reference timeline.

## 14. Vertical slice 8 — reliable Blender previs round trip

### Implement

Complete the P0 requirements in `blenderintegration.md`:

- versioned bundle/output manifests and v1 compatibility;
- atomic render batches, media probes, content hashes, and idempotent import;
- cross-process bundle and film locks;
- revision conflicts and guidance history;
- background Blender rendering from snapshots;
- per-shot selection, cancellation, timeout, restart recovery, and durable errors;
- exact audio placement and restored render settings;
- camera/blocking guidance with greybox look excluded.

### Test

- Export → Blender import → 3D render → IV Studio import → guidance → `shotRequest` reference mode works with real media.
- Partial/invalid MP4 never attaches.
- Duplicate attach requests create nothing new.
- App/Blender restart recovery produces the same final state.
- Changed source shots import media but wait for guidance review.
- AI prompt separately retains performance, light, sound, and secondary-motion intent.

### Exit gate

A real two-shot film completes the offline round trip with no wrong-shot attachments, partial imports, lost edits, or reference leakage.

## 15. Vertical slice 9 — connected Blender add-on and audio

### Implement

- App-generated launch manifest and add-on/server capability negotiation.
- Reconnect with bounded backoff, known-job recovery, clean timers/threads, and no duplicate processes.
- Responsive background previs rendering and safe cloud downloads.
- Complete Audio panel: dialogue, music, effects, ambience, loops, existing asset browsers, preview, and deliberate VSE placement.
- Advanced tools default-off with destructive/paid/privileged confirmation categories.
- Versioned `audio.json` export with copied sources, exact timing, trims, volume, fades, mute, optional mix/stems, and explicit target-edit revision.

### Test

- Connect/disconnect/reconnect/server crash/app restart/Blender restart do not duplicate jobs or outputs.
- Speech, music, and sound effects are generated/selected, previewed, and placed without overwrites.
- Voice-line replacement requires confirmation and preserves history.
- Audio import validates the entire operation before mutating an edit.

### Exit gate

The connected add-on works against the packaged app, and the VSE audio flow remains responsive and revision-safe.

## 16. Vertical slice 10 — second-PC and remote Blender workflow

Implement only after the portable bundle and local round trip pass.

### Portable remote workflow first

- Export/import a self-contained bundle zip with relative media and checksums.
- Transfer by shared drive, USB, or user-chosen sync service.
- Use explicit **Check for new renders** after return; do not rely on network-share filesystem events.
- Use installed builder code on the Blender PC, never transferred Python.

### Optional paired worker

- LAN-only pairing code/QR with approval on both PCs.
- Registered capabilities: OS, Blender/add-on/schema versions and supported jobs.
- Small authenticated bundle/job API, not network-exposed arbitrary MCP or shell.
- Resumable media transfer by content hash.
- Live per-shot progress, cancellation, logs, retry, timeout, and offline recovery.
- Animator notes/questions and director responses linked to exact shot/beat revisions.
- No credentials on the worker and no silent attachment of stale output.

### Test

- Disconnect/reconnect during transfer and rendering resumes without duplicates.
- Worker cannot access unregistered paths or execute bundle code.
- Old/new storyboard comparison and revision conflicts remain explicit.

### Exit gate

PC A directs while PC B animates, with secure, restart-safe transfer and validated return.

## 17. H3 compiler requirements

Implement/retain one shared compiler path for every advertised mode:

| Mode | Required output |
| --- | --- |
| T2VA | `integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music` |
| I2VA | Exact first-frame 0.00-second instruction, then first-frame anchor → development → result |
| FL2VA | Exact first/last alignment, then continuous observable path to final frame |
| L2VA | Exact final-time alignment, plausible earlier state, convergence; verify graph support before advertising |
| Ref2VA | `subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music` |

Rules:

- Keep official section order, labels, and timing notation.
- Use stable Subject/Picture/Video/Audio labels and retention roles.
- Keep speaker IDs stable; exact dialogue/language only inside `<d>`.
- Voiceover uses `says in an off-screen voiceover` and closed visible lips.
- Later cuts have strictly increasing valid timestamps.
- Camera movement uses type + meaningful amplitude + speed.
- Separate ambience/physical sounds from audience-only score.
- Validate official reference limits and output 4–15 seconds/24 fps where applicable.
- Do not label local upscaling as official H3-Regenerate-2K.
- Store compiler version and guide commit on each run.

Official sources are linked in `gaps.md`; continue using the pinned/hashed guides in `src/service/h3guide.js`.

## 18. Creative option requirements

Implement structured, inheritable, lock-aware options rather than prompt snippets:

- **Shot sizes/designs:** extreme/wide/medium/full/cowboy/medium-close/close/extreme-close, insert, single, two-shot, group, OTS, reaction, master, POV.
- **Angles/perspectives:** eye/high/low/overhead/aerial/ground/Dutch, front/3-4/profile/rear, objective/subjective/POV/surveillance/reflection/obstructed.
- **Movement:** static, pan, tilt, push/pull, truck, pedestal, arc/orbit, tracking, zoom, handheld/shake, roll, crane, gimbal, drone; amplitude, direction, speed, target, motivation.
- **Composition/lens:** thirds, centered, symmetry, negative space, look-room, leading lines, frame-within-frame, layers, silhouette, focal length, shallow/deep focus, rack focus.
- **Lighting/mood:** source quality/direction/color, fill/rim/practical, time/weather/atmosphere, and coordinated visual-performance-sound recipes.
- **Performance:** objective, action verb, subtext, emotion arc, intensity, physical/vocal behavior, listening, reaction delay, end state, secondary motion, and stillness.

Options must not overwrite locked story/identity/continuity fields. Mark options outside official H3 vocabulary as **Validate**, not guaranteed controls. Build a fixed benchmark before calling them recommended.

## 19. Required test strategy

### 19.1 Fast tests

Run without GPU, ComfyUI, network, or real Blender where possible:

```bash
node test/blender.mjs
node test/guidance.mjs
```

Add focused tests for every new pure service. Cover valid behavior and failure cases, not just snapshots.

Python tests cover MCP framing, launch discovery, shot arguments, frame conversion, metadata parity, VSE strips, and render-state restoration with a fake `bpy` where practical.

### 19.2 Standard regressions and builds

Run on the final change set:

```bash
npm run test
npm run test:all
npm run build
npm run dist:blender
```

If a standard command is blocked by an existing environment requirement, fix the environment or report the exact blocker. Do not silently substitute a smaller test set.

### 19.3 Real story/image/video checks

- Create a story in the actual UI, edit scenes/shots/beats, finalize it, and verify restart persistence.
- Generate real storyboard images using a user-approved installed low-cost model.
- Change one beat and confirm only its image becomes stale.
- Generate one direct video take when the user authorizes the required model/runtime/cost.
- Verify exact prompt, reference, model, and revision metadata on the resulting take.

### 19.4 Real Blender checks

Use a pinned supported Blender and tiny two-frame-per-shot fixture where possible:

- add-on registration/import/unregister;
- headless one-timeline and split-scene builds;
- VSE reference scene, exact strips, markers, metadata, and audio;
- Workbench where a display exists and Cycles CPU fallback on headless Linux;
- save/reopen relative paths and metadata;
- background render/cancel/retry;
- real MP4/WAV/image probing;
- final render contains no storyboard pixels;
- packaged-app MCP connection on supported install layouts.

Real Blender tests require no AI model or paid service.

### 19.5 Mandatory end-to-end acceptance

| Scenario | Required evidence |
| --- | --- |
| Story editing | Every view updates, restart preserves changes, and large-story navigation remains usable. |
| AI proposal | Rejected operations change nothing; accepted operations create one undoable revision. |
| Concurrent editing | Independent fields merge safely; same-field conflicts require review. |
| Beat timing | Pointer/keyboard edits agree, have no overlap, and compile identically. |
| Storyboard generation | Three beats produce three selected-model images with traceable provenance. |
| Selective invalidation | One changed beat stales only its image. |
| Direct video | Deliberately selected image/reference and complete shot contract reach the real video request. |
| Blender VSE | Three strips start at 1/37/97 with exact coverage and no render leakage. |
| Offline round trip | Two real previs clips import once and attach to exact shots or produce revision conflicts. |
| Duplicate events | No duplicate run, guidance revision, media, or timeline clip. |
| Partial output | Growing/corrupt media is rejected and never attached. |
| Secondary motion | Cause, order, settling, sound, and continuity are reviewed; no random motion is added. |
| Remote transfer | Bundle is data-only, hash-verified, restart-safe, and cannot execute transferred code. |
| Accessibility | Primary story/timeline/review actions work by keyboard without hover or motion dependency. |

## 20. Definition of done

A vertical slice is done only when:

- its user workflow works in the actual deliverable, not only in unit tests;
- stable IDs, revisions, locks, and provenance survive the full path;
- AI cannot overwrite unreviewed work;
- no duplicate or partial import can silently mutate story, guidance, or edits;
- storyboard images are low-cost, model-selectable, reviewable, and render-isolated;
- direct video and Blender use the same approved story/shot/beat source;
- reference media and generated output have exact timing and stable identity;
- failures, conflicts, stale states, and unsupported features are visible and recoverable;
- standard and slice-specific tests pass, including real-Blender checks for Blender slices;
- documentation and comments match the new behavior;
- generated test artifacts are removed unless intentionally retained;
- remaining limitations are reported honestly.

## 21. Final implementation report format

For each completed slice, report:

```markdown
## Completed
- User-facing behavior delivered
- Contracts/services/UI changed

## Files
- path/to/file — purpose of change

## Verification
- Exact commands run and pass/fail results
- Real UI/image/video/Blender scenarios exercised and observed outcomes
- Accessibility and failure recovery checked

## Remaining
- Unsupported cases or follow-up work
- Pre-existing unrelated failures, if any
```

Do not mark the overall system complete while any required phase is partial, real acceptance is unverified, or tests covering the change are failing.
