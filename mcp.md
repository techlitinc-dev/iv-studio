# Blender MCP: current implementation, gaps, and delivery plan

> **Architecture decision (locked):** Blender MCP only — no agent-written code, no scene-design Python. The AI agent is the scene designer: it writes shots, beats, and prompts, then builds the entire scene by calling Blender MCP tools (structured JSON: objects, cameras, keyframes, materials, strips, render, save). MCP tools are actuators only; no `.py` file decides what a scene contains. The script-based `previz_build.py` path is legacy fallback, not the design surface. Target workflow: agent writes shots/beats → calls Blender MCP tools → exact blockout scene per scene (character-less when the story has none, FPV/drone camera paths when asked) → editable in Blender → previz video per scene → H3 guidance (`<Video 1>`).

> **Current status:** the agent-driven system specified in `blender-mc.md` is implemented: persistent structured scene designs, the full MCP design tool surface, detailed `SCENE_BRIEF` round-trips, revision-safe saves, reusable assets, start/middle/end review, color-only previz with timecode slates, H3 guidance attachment, and resumable overnight queues with contact-sheet reports. The remainder of this document is the original audit and delivery plan; `blender-mc.md` is the governing specification.

## Goal

Hermes should be able to build a complete, editable Blender previz from a selected film scene:

- named character placeholders and useful block geometry;
- shot- and beat-specific camera animation and blocking;
- a VSE timeline with matching beat images, dialogue, music, ambience, and camera changes;
- exact scene, shot, beat, image, and audio timing;
- verifiably different output when the selected scene changes.

Final AI video generation is a separate step and must never start implicitly.

## What is implemented now

### Build operations and file generation

- `build_blender_scene` starts a serial background operation with independent scene failures, cancellation, resume, and render import.
- Each operation creates a new unique bundle under `blender/mcp-exports`.
- Scene selection is supported through `sceneIds` and `shotIds`.
- Split mode writes one `.blend` per scene as `scenes/Scene_<number>_<heading>.blend`.
- Scene labels and shot numbers remain the film's original numbers when exporting a subset.
- Completed scenes remain available when another scene fails.
- Relevant code:
  - `src/mcp/server.js:833`
  - `src/service/blenderMcp.js:81`
  - `src/service/blender.js:209`
  - `src/service/blender.js:250`

### Character placeholders and geometry

- Simple named mannequins include a torso, head, nose direction, arms, and legs.
- Mannequins translate along staged paths, face staged directions, and have limited arm gestures.
- Ground, stage floor, shot labels, and forest dressing exist.
- Forest dressing includes deterministic pine trees, ferns, and an optional fallen log.
- A butterfly prop exists as a special case.
- Relevant code:
  - `resources/blender/previz_build.py:88`
  - `resources/blender/previz_build.py:125`
  - `resources/blender/previz_build.py:143`
  - `resources/blender/previz_build.py:245`

### Cameras and animation

- Every shot gets a named camera bound to its shot's timeline marker.
- Camera lens, height, target, and movement are supported.
- Existing movements: push, pull, left/right arc, left/right track, left/right pan, handheld, and static.
- Camera text can be converted into a fallback camera when no numeric staging board exists.
- Shots use 24 fps and their stored duration.
- Relevant code:
  - `resources/blender/previz_build.py:285`
  - `resources/blender/previz_build.py:342`
  - `resources/blender/previz_build.py:658`

### VSE, storyboard, and sound

- Dialogue WAV/MP3/etc. files are placed as sound strips at the corresponding shot's start frame.
- Dialogue text and animator direction become text strips.
- Existing takes can be included as muted reference movie strips.
- Approved beat images are exported into a separate `IVS Storyboard Reference` VSE scene.
- Beat images carry beat IDs, story revisions, prompts, and secondary-motion metadata.
- Reference scenes are isolated from the render scene so storyboard images do not accidentally render as final frames.
- Relevant code:
  - `resources/blender/previz_build.py:508`
  - `resources/blender/previz_build.py:581`
  - `src/service/storyboard.js:22`

### Hermes orchestration

- The Blender MCP dashboard can start Hermes with a text request.
- Hermes can inspect films and storyboards, start builds, poll them, resume failed scenes, and import renders.
- It is restricted to IV Studio's MCP tools and is told not to approve storyboards, render final AI video, delete files, or spend money without an explicit request.
- Relevant code:
  - `src/main/index.js:1453`
  - `src/service/agentrun.js:296`
  - `src/renderer/src/components/BlenderMcpDashboard.jsx:123`

## Direct verification performed

A real build was run with Blender 5.0.1 using two deliberately different scenes.

### Scene 1: room

- File: `Scene_01_INT._ROOM_-_DAY.blend`
- Character: `P_Maya`
- Camera: `Cam_1.1`
- Frame end: 72
- Scene objects: 14

### Scene 2: forest

- File: `Scene_02_EXT._FOREST_-_NIGHT.blend`
- Character: `P_Theo`
- Camera: `Cam_2.1`
- Frame end: 144
- Scene objects: 110, including forest geometry

The files are therefore **not identical**. Scene filtering, unique bundle directories, per-scene filenames, shot-specific characters, cameras, geometry, and timing work.

## Why the output can still look repeated

Three separate issues can create that impression.

### 1. Hermes does not receive structured scene selection

The dashboard passes only free text to Hermes. It does not pass `filmId`, selected `sceneIds`, or selected `shotIds` in a structured field. Its default request contains only the film name and number of selected scenes.

`build_blender_scene` defaults to all scenes when `sceneIds` is omitted. An agent can therefore rebuild the same full film even after the user changes the selection.

This is the most likely reason an agent builds the wrong scene, not a failure of the scene filter itself.

### 2. Storyboard references use film-global timing

`storyboardManifest` computes continuous timing across all exported scenes. Split scene files start their working timeline at frame 1, but their reference VSE retains global shot/beat frames.

Example from the real test:

- The forest working shot runs from frame 1 through 144.
- Its storyboard beat runs from frame 73 through 217.

That is not synchronized with the selected scene's local timeline.

The reference scene is also created from the full exported storyboard manifest rather than a scene-scoped reference. It can make different scene files appear to contain the same reference material.

### 3. GUI renders use a generic filename

The GUI output path is `out/previz.mp4`. Each bundle keeps it separate, so it does not overwrite another bundle's render, but it looks generic and can be confused with the `.blend` filename.

A new bundle is created for every operation, so repeated `.blend` paths should not occur. An old operation or an old `previz.mp4` can still be opened accidentally.

## What is still missing

### By design (kept separate)

- Beat images stay in a separate reference-only VSE scene; the working scene's VSE holds audio and direction. The reference scene now has matching images, audio, and camera markers on the same local frames.
- Geometry is a deterministic blockout, not a scene-specific set designed by the agent. Richer, hand-tuned sets remain manual Blender work.

### Remaining gaps

- Shot-end continuity (`ends`) still relies on staging words rather than exact numeric poses carried into the next shot.
- Audio manifest supports dialogue, music, ambience, and SFX from shot fields; automatic ducking/mixing between them is not implemented.
- Hermes preview proof is one representative frame per scene, not a full contact sheet or video.
- Secondary motion fields travel as metadata but only simple prop gestures become keyframes.

## Implementation plan

### Phase 1: deterministic selection, timeline correctness, and validation

1. **Pass structured context to Hermes**
   - Send `filmId`, `sceneIds`, `shotIds`, and `render` alongside the user's text.
   - Include the exact selection in the system prompt and operation record.
   - Require `sceneIds` or `shotIds` for scene-specific requests.
   - Preserve the current all-scenes behavior only when the user explicitly asks for the whole film.

2. **Make storyboard timing scene-local**
   - Filter the reference manifest to the selected scene and shot IDs.
   - Rebase reference frames to the same start frame as the working scene.
   - Use one shared shot/beat timing map for cameras, VSE images, audio, and render ranges.
   - Do not change full-film timeline numbering.

3. **Add `validate_blender_scene`**
   - Return file path, scene ID, shot IDs, object names, cameras, frame ranges, VSE strips, and warnings.
   - Validate selected-scene membership and local timing.
   - Detect empty scenes, missing placeholders, missing audio, and reference-frame mismatches.
   - Require Hermes to call this before reporting success.

4. **Add preview proof**
   - Render a small contact sheet or representative frame from each built scene.
   - Let Hermes inspect it and retry only failed scenes.
   - Name GUI renders with scene and shot identity instead of only `previz.mp4`.

### Phase 2: complete previz content

1. **Add a reusable block geometry library**
   - Build small editable templates for rooms, furniture, streets, exteriors, and common props.
   - Select templates deterministically from location, shot action, staging, and props.
   - Preserve camera sightlines and character movement space.
   - Keep geometry simple, named, and easy to replace manually.

2. **Compile beats into animation**
   - Convert beat camera fields into per-beat camera markers and keyframes.
   - Convert staged movement and beat actions into character/prop keyframes.
   - Carry shot-end positions into the next shot's starting pose.
   - Preserve existing whole-shot behavior as a fallback when no beats exist.

3. **Create an audio manifest**
   - Keep voice lines as the primary dialogue source.
   - Add optional music, ambience, and SFX records with file, start/end frame, trim, volume, and fade.
   - Place strips from the same timing map used by images and cameras.
   - Do not infer downloadable audio assets from prompt text alone.

4. **Offer a synchronized reference timeline**
   - Keep the working scene free of storyboard images by default.
   - Add a dedicated reference scene with beat images, dialogue, music/ambience when available, and camera markers on the same local frames.
   - Keep reference images out of final renders.

### Phase 3: reliable Hermes workflow and scale

Hermes should follow this fixed sequence:

1. Read the selected film, scene, shots, and storyboard.
2. Confirm the exact IDs it will build.
3. Build with `render:false` by default.
4. Validate object IDs, local timing, VSE strips, and output paths.
5. Generate and inspect preview proof.
6. Resume only failed scenes.
7. Return operation ID, actual `.blend` paths, preview paths, and any warnings.

For large films, retain serial scene builds and add selection summaries, operation filtering, and resumable validation. Do not create a second Blender MCP server; extend the existing tools and builder.

## Acceptance tests

- Building scene A and scene B produces different object IDs, characters, cameras, and timing.
- A scene-specific Hermes request always includes the selected IDs in the operation record.
- Reference shot and beat frames equal the working scene's local frames.
- Beat image, sound strip, camera marker, and animation keyframe begin at the same frame.
- Character placeholders and set geometry differ appropriately by location and staging.
- Every operation uses a unique bundle and does not overwrite another story or scene.
- Generated `.blend` files open successfully in Blender 5.x.
- Preview proof shows the selected scene rather than a previous story.
- Rebuilding or resuming never duplicates completed scene files or attached renders.
- A 1,000-scene film remains navigable and does not require rebuilding every scene to change one.

## Non-goals

- Photorealistic characters or final animation quality.
- Automatic final AI video rendering.
- Paid model calls without explicit approval.
- Importing Mesh2Motion rigs automatically into these placeholders.
- Replacing the existing scene builder with agent-generated Python.
