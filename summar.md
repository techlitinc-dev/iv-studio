# Story Builder and Blender Storyboard — Implementation Summary

## Status

Implemented the first complete vertical slice from `instructions.md`:

```text
Story/shot/beat editing → low-cost storyboard generation → direct video handoff
                                                     → Blender VSE reference export
```

This is not the entire long-term production-suite roadmap. Later slices remain listed below.

## Delivered

### Story operations and revision safety

- Added `src/service/storyOperations.js` with:
  - stable beat IDs and zero-based/end-exclusive frame ranges;
  - beat split, duplicate, reorder, update, add, and remove operations;
  - keep/scale/ripple/end duration policies;
  - shot and beat source fingerprints;
  - sketch/voice invalidation matching the legacy shot editor.
- Added `Productions.operate()` and monotonically increasing production revisions.
- Expected-revision checks reject stale writes instead of silently overwriting newer work.

### Story Builder UI

- Added `src/renderer/src/components/StoryBuilder.jsx` and workspace styling.
- Added **Story Builder** to the main application navigation.
- Included:
  - film, scene, shot, and beat selection;
  - scene and shot creation;
  - inline action, camera, handoff, speaker, dialogue, duration, and prompt editing;
  - timed beat editing with split, duplicate, reorder, and remove controls;
  - AI shot-plan proposal and diff review before applying;
  - revision/save/worker status;
  - direct-video and Blender actions.

### Storyboard generation and review

- Added `src/service/storyboard.js` using the existing `Images` service rather than another model backend.
- Included:
  - ready-model selection, preferring Z-Image Turbo when available;
  - one reference-draft image per beat at 1 MP by default;
  - per-beat prompts derived from scene, shot, action, camera, performance, and secondary motion;
  - background batches, retry, cancellation, and per-beat errors;
  - model/prompt/revision/content-hash provenance;
  - approval, stale detection, and caching so unchanged approved images are not regenerated;
  - per-beat regeneration and final storyboard approval.
- Added MCP tools: `get_storyboard`, `generate_storyboard`, and `approve_storyboard`.

### Direct video handoff

- **Use image & generate video** approves the selected beat image, assigns it as the shot's current sketch/first frame, and opens the real `Productions.createRequest()` result in Create.
- The service test confirms the generated request uses `frames` mode with the selected storyboard image as picture media.
- The storyboard image model remains independent of the later video model.

### Blender storyboard VSE export

- Film bundles now include `storyboard.json` and approved storyboard media.
- Added a versioned manifest with model batches, story/storyboard revisions, exact frame maps, prompts, camera/action, secondary motion, image revisions, and content hashes.
- `resources/blender/previz_build.py` creates a dedicated **IVS Storyboard Reference** VSE scene:
  - one image strip per beat;
  - zero-based/end-exclusive to one-based Blender timing;
  - shot and beat markers;
  - stable IDs, revisions, fingerprints, prompts, and secondary-motion metadata;
  - `ANIMATOR_NOTES` marked **REFERENCE ONLY, NOT FINAL FRAMES**.
- The reference scene is separate from the rendered working scene, preventing storyboard images from leaking into 3D output.
- Split-scene exports include the reference scene in each saved `.blend`.

### Documentation

- Added or updated `README.md`, `blender/README.md`, `instructions.md`, `gaps.md`, `blenderintegration.md`, and `usermanual.md` for the intended and delivered workflows.

## Verification

Passed:

- `node test/story-operations.mjs` — **4 checks**
- `node test/storyboard.mjs` — **4 checks**, including the Python VSE fixture
- `node test/blender.mjs` — **9 checks**
- `node test/guidance.mjs` — **3 checks**
- `node test/productions.mjs` — **39 checks**
- `node test/mcp-smoke.mjs` — server initialized and exposed the storyboard tools
- `python3 test/blender_storyboard.py` — exact VSE strips at starts **1, 37, 97** and ends **37, 97, 145**
- `npm run build` — Electron main, preload, and renderer built successfully
- `npm run dist:blender` — full add-on zip and single-file Link add-on generated
- `python3 -m py_compile ...` — Blender Python sources compiled
- `git diff --check` — no whitespace errors
- `npm run test` — graph-parity test skipped because `IV_STUDIO_WORKFLOWS` is not configured

The VSE fixture verifies:

- stable beat metadata;
- exact end-exclusive timing;
- reference-scene isolation;
- animator notes and relative media.

## Full regression result

The full `npm run test:all` run passed **108 of 113 tests**. The five failures were outside this vertical slice:

- `tours`: existing Create tour copy mismatch
- `sizzle-cut`: existing `DD'S` string parsing issue
- `nodepacks`: expected `ComfyUI-Techlit-Studio`, actual `ComfyUI-IV-Studio`
- `mac-update`: expected IV Studio feed URL, actual Techlit Studio feed URL
- `cloudprep`: expected Techlit Studio package names

The new Story Operations and Storyboard suites are included in `test/run-all.mjs` and both platform CI scripts and pass in that run.

## Not verified in this environment

- No real image or video generation was run because no working ComfyUI setup was available.
- Real Blender is not installed on this machine, so a real `.blend` open/render was not possible.
- The Electron window could not be launched visually: no display server/Xvfb is available, and the headless Electron attempt exited with `SIGSEGV`.
- The graph-parity test requires `IV_STUDIO_WORKFLOWS` with GUI workflow exports.

Do not interpret the fake-image, fake-Blender, and Python VSE fixtures as proof of visual quality or actual Blender rendering. They prove service behavior, contracts, timing, and handoff logic.

## Remaining roadmap

The following `instructions.md` phases are not claimed as complete:

- richer screenplay/structure reconciliation and generalized multi-artifact AI change sets;
- full drag/trim timeline, waveform editing, advanced accessibility, and collaborative review;
- complete connected Blender audio return and production hardening;
- real-Blender add-on registration/render/cancel/restart tests;
- portable zip and authenticated second-PC worker with resumable sync;
- full production-house features: call sheets, budget, shoot days, editorial locks, grade/mix/QC/archive;
- model benchmark expansion and validation of the complete creative option catalog.

## Primary implementation files

- `src/service/storyOperations.js`
- `src/service/storyboard.js`
- `src/service/productions.js`
- `src/service/blender.js`
- `src/renderer/src/components/StoryBuilder.jsx`
- `src/renderer/src/App.jsx`
- `src/renderer/src/studio.css`
- `src/main/index.js`
- `src/preload/index.js`
- `src/mcp/server.js`
- `resources/blender/previz_build.py`
- `test/story-operations.mjs`
- `test/storyboard.mjs`
- `test/blender_storyboard.py`
- `test/blender.mjs`
- `test/run-all.mjs`
- `scripts/ci-linux.sh`
- `scripts/ci-mac.sh`
