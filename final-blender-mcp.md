# Final Blender MCP — Complete Agent-Driven Previz Specification

This is the governing specification for every film, series, scene, sequence, shot, and beat built through Blender MCP.

**Status:** this document defines the required final behavior. It does not claim that every requirement is already implemented. Existing structured MCP tools, editable `.blend` files, `SCENE_BRIEF`, synchronized reference VSE scenes, revision-safe saves, H3 guidance, and resumable overnight queues are the foundation. The gaps below are mandatory work, not optional enhancements.

## 1. Non-negotiable rules

1. **Every project and every scene receives a bespoke, detailed design by default.** A generic template is only an explicitly selected fast-draft mode and is never the final default.
2. **The agent is the designer.** It reads the story and writes structured JSON only. It never writes Python, scene-building scripts, or other code.
3. **MCP is the only actuator.** Blender scenes are built through structured MCP tool calls interpreted by a fixed generic executor.
4. **Story-critical things must exist and be visible.** If a vehicle, prop, person, building, device, weapon, animal, or piece of furniture matters to the story, it must appear in the correct shots with readable scale, silhouette, and motion.
5. **No movie-specific hardcoding.** “Motorcycle,” “bicycle,” “train,” “spaceship,” and every other subject are examples, never special-case rules for one production.
6. **Characters are placeholders.** Role-colored, named, editable mannequins only; never generated humans. Character-less scenes contain zero figures.
7. **Everything remains editable.** Named assemblies and parts, shot collections, camera paths, pose keys, materials, strips, and text blocks must remain editable in Blender.
8. **No scene is complete after file save alone.** Structural validation, story-coverage validation, visual review, and sequence validation must pass before delivery.
9. **Color-only previz.** No depth or normal passes. No automatic final AI video rendering and no paid calls without explicit approval.

## 2. What is currently missing

| Gap | Required correction |
|---|---|
| Template-designed output is still the default in the service and dashboard. | Make **agent-designed detailed coverage** the default everywhere. Template output must be labeled as a draft and explicitly selected. |
| Object validation mainly checks scene identity, cameras, placeholders, and reused assets. | Add a mandatory story-coverage manifest and validate every required subject, action, and visibility assignment. |
| Generic primitives can be created, but there is no enforced multi-part assembly model. | Add parented assemblies with named parts and assembly-level transforms and animation. A complete vehicle must move as one object. |
| Vehicle/prop interaction is too limited. | Add attachment, detachment, carrying, mounting, braking, pickup, and other timed relationships. A bag must be able to stay on a vehicle, detach, slide, and be picked up. |
| Pose presets do not cover common action requirements. | Add ride, mount, dismount, brake, pick-up, reach, carry, duck, fall, and other reusable pose/action presets without movie-specific code. |
| Start/middle/end rendering exists, but visual approval is not a mandatory delivery gate. | The agent must inspect every scene’s start/middle/end frames and every shot where a required subject appears, then repair and rerender failures. |
| There is no proof that a required subject is visible rather than merely present in the `.blend`. | Add per-shot visibility assignments, framing checks, occlusion/empty-frame review, and explicit sign-off in the operation record. |
| Shot-end continuity is mostly left to prose. | Add machine-readable handoffs for positions, poses, props, facing, camera side, motion, and the next shot’s opening state. |
| Sequence validation is not comprehensive. | Validate shot order, continuous-take continuity, cut frames, VSE image/audio/text timing, camera markers, and missing required media. |
| Rich geometry is possible but not guaranteed. | Every scene must pass the detail floor defined below; an empty stage or a few anonymous boxes cannot be the final result. |

## 3. Locked architecture

```text
Film / acts / scenes / sequences / shots / beats / prompts / storyboard
        ↓
Agent writes a Scene Coverage Manifest for every scene
        ↓
Agent builds parented assemblies, environments, placeholders, actions,
cameras, handoffs, audio, and text through structured MCP calls only
        ↓
Fixed generic executor creates one editable Blender scene per film scene
        ↓
Structural + story + visual + sequence + continuity validation
        ↓
Revision-safe .blend + approved previews + color-only previz MP4s
        ↓
Exact per-shot H3 guidance (<Video 1>)
```

The executor interprets instructions. It never decides the scene’s content from a location keyword and never substitutes a generic stage for missing design work.

## 4. Mandatory Scene Coverage Manifest

Before creating geometry, the agent must write a coverage manifest for each scene. It is stored with the JSON design and reflected in `SCENE_BRIEF`.

```json
{
  "filmId": "film-id",
  "sceneId": "scene-id",
  "purpose": "What changes in this scene",
  "subjects": [
    {
      "id": "hero-vehicle",
      "name": "A descriptive story-specific name",
      "kind": "vehicle | prop | person | building | terrain | animal | device | dressing",
      "required": true,
      "assembly": "Named parent assembly",
      "parts": ["Named editable part"],
      "shots": ["shot-id"],
      "visibility": ["start-end shot or beat range"],
      "motion": "Path, attachment, pose, or keyframe requirement",
      "continuity": "What must match adjacent scenes"
    }
  ],
  "actions": [
    {
      "id": "action-id",
      "type": "move | ride | mount | dismount | brake | attach | detach | carry | pick-up | use | custom",
      "actor": "subject-id",
      "object": "optional target subject-id",
      "fromFrame": 1,
      "toFrame": 48,
      "path": "explicit motion path or keyframes",
      "ends": "exact end state"
    }
  ],
  "handoffs": [
    {
      "fromShot": "shot-id",
      "toShot": "next-shot-id",
      "positions": "required positions",
      "poses": "required poses",
      "props": "attachments and ownership",
      "screenDirection": "direction and camera side",
      "camera": "end framing and next opening framing"
    }
  ],
  "audio": ["required strip and exact timing"],
  "references": ["storyboard beat image, approved location, face, or prop reference"],
  "acceptance": ["scene-specific facts that must be verified"]
}
```

### Required inventory reasoning

The agent must inspect all available evidence before writing the manifest:

- scene heading, action, location, time, weather, era, mood, and animator notes;
- every shot’s action, staging, camera, dialogue, ending, prompt, and Shot Contract;
- every beat’s action, framing, lighting, sound, and motion principles;
- approved storyboard images and recurring location/prop references;
- previous and next scenes and their continuity requirements.

A named story element may not be silently dropped. If it cannot be represented, the scene must be marked failed with the reason instead of delivering an incomplete generic scene.

## 5. Detail floor for every scene

### 5.1 Assemblies and hero objects

Every story-critical object must be a **parented multi-part assembly** whenever its identity depends on more than one primitive.

Each assembly has:

- a named root empty or collection;
- named editable parts with local transforms;
- materials and colors chosen for silhouette readability;
- assembly-level location, rotation, scale, and keyframes;
- optional part-level animation;
- explicit attachments to characters, vehicles, paths, or other assemblies.

Examples of the required level of detail, never hardcoded special cases:

- a motorcycle: two wheels, frame, tank, seat, fork, handlebars, exhaust, lights, rider position, luggage attachment;
- a bicycle: two wheels, frame triangles, fork, handlebars, saddle, pedals, chain, rider position;
- a train: body, cab, windows, wheels/bogies, rails and any story-critical doors or markings;
- a room: walls, openings, floor, ceiling where relevant, furniture, practical lights, props and clear movement space;
- a device: body, controls, screen, moving parts and the hand or surface it interacts with.

A single anonymous cube is acceptable only when the story object is genuinely box-shaped and no additional detail is needed for recognition.

### 5.2 Environment and set dressing

- Build the location’s actual layout, entrances, exits, obstacles, depth layers, and camera routes.
- Use terrain where the story requires it; never default to a bare plane for a location that has meaningful topography.
- Include secondary detail that explains scale and use: lane markings, curbs, rails, signs, furniture, doors, windows, street props, vegetation, debris, or industrial parts as appropriate.
- Preserve navigable space. Detail must not accidentally block the actor or camera paths.
- Use linked duplicates for repeated dressing, never for unique hero assemblies whose parts must remain distinct.
- Lighting and palette follow the film look, time, weather, and story mood.

### 5.3 Characters and action

- Every named character has a role-colored placeholder, label, height, starting position, facing, and per-beat pose/path.
- Add reusable action presets for riding, mounting, dismounting, braking, reaching, picking up, carrying, ducking, falling, and turning in addition to the existing stand/sit/walk/run/point/carry/crouch presets.
- Contact relationships must be explicit: hands on handlebars, feet on pedals, body on a seat, bag on a rack, object in a hand.
- Attachments have an owner and timing. Detached objects receive their own subsequent path and collision-conscious resting position.
- Crowds and animals remain procedural blockouts, but required individuals and actions receive dedicated assemblies and keyframes.

### 5.4 Cameras

- Every shot has a named camera and every cut has a marker at the exact beat boundary.
- Every required subject has an explicit framing assignment for each shot or beat where it must appear.
- Camera position, look-at, lens, and focus are chosen around the action, not only around the scene center.
- Use free paths for FPV, drone, crane, dolly, orbit, handheld, and tracking moves.
- Start/middle/end review must check occlusion, empty frames, accidental close cropping, terrain intersections, subjects that are too small, and cameras blocked by set dressing.

## 6. Sequences and continuity

### 6.1 Shot-to-shot handoffs

Each shot ends with a machine-readable state used by the next shot:

- subject positions, facing, poses, and motion direction;
- attachments, ownership, and prop state;
- screen sides, eyelines, and camera side;
- camera end position/framing and the next shot’s intended opening;
- unresolved action that must continue.

A continuous take preserves world position and motion without a cut or pose reset. An edited sequence may change framing only when the cut and story allow it.

### 6.2 Recurring locations and props

- Reuse saved detailed assets, including their assemblies and part structure—not only anonymous geometry.
- Revisions to a recurring set require an explicit continuity note.
- The validator reports missing asset parts, moved story props, reversed travel, wrong attachments, and unexplained layout changes.
- Film look, era, weather, palette, and production notes apply across the project.

### 6.3 Blender Sequence Editor

The reference VSE and the 3D working scene share one local clock:

- each scene starts at frame 1;
- shot and beat boundaries use identical frame ranges in both scenes;
- approved storyboard images occupy their exact beat frames;
- dialogue, music, ambience, and SFX use their exact trims, channels, fades, and frames;
- dialogue and direction text use the same timing;
- camera markers use the same boundaries and named cameras.

The reference VSE remains reference-only. Guidance renders always render the 3D working scene with its slate and timecode, never a text-only VSE frame.

Required dialogue or story-critical audio that is missing must produce a visible validation warning; it may not disappear silently.

## 7. Required MCP additions

Existing object, terrain, scatter, placeholder, camera, beat, audio, text, asset, render, and validation tools remain. The final system also requires these structured tools or equivalent fields in the persistent JSON design:

| Tool / field | Purpose |
|---|---|
| `write_scene_coverage` | Store the mandatory subjects, actions, visibility assignments, handoffs, audio, references, and acceptance facts. |
| `create_assembly` | Create a named root with editable local parts, materials, and assembly-level keyframes. |
| `attach_object` / `detach_object` | Parent a prop to a character, vehicle, surface, or other assembly, then release it at an exact frame with its own path. |
| `set_action` | Timed generic action and contact relationships: ride, mount, brake, pick-up, use, carry, or custom. |
| `set_pose` action presets | Add ride, mount, dismount, brake, reach, pick-up, duck, fall, and related poses. |
| `set_handoff` | Store the exact end/start state between shots and continuous-take segments. |
| `assign_subject_framing` | State which subject must be visible, how large/readable, and in which shot or beat. |
| `validate_story_coverage` | Compare required subjects, parts, actions, and handoffs against the saved scene. |
| `validate_sequence` | Compare shot, beat, image, text, audio, and camera timing and continuous-take state. |
| `approve_scene_review` | Record that the agent inspected required frames and repaired failures; never auto-approve without review. |

Tool calls remain batched where practical. Detail is produced by the agent’s design, not by adding movie-specific branches to the executor.

## 8. Mandatory validation and approval gates

### Gate 1 — Structural

- Correct film, scene, shot IDs, frame rate, aspect, local frame range, and revision.
- Required assemblies, named parts, placeholders, cameras, text blocks, and reference media exist.
- No generated humans and no unexpected figures in character-less scenes.

### Gate 2 — Story coverage

- Every required subject and required part exists.
- Every required action and attachment/detachment has valid timing and a valid end state.
- Every required shot has its assigned subjects and camera.
- The scene meets the detail floor; generic substitution is a failure.

### Gate 3 — Visual review

- Render start/middle/end frames and every shot/beat containing a required subject.
- The agent actually inspects the images and records what it checked.
- Fix occlusion, invisible or missing subjects, unreadable scale, empty frames, bad contacts, and camera/terrain intersections.
- Rerender the repaired frames. File existence alone is never approval.

### Gate 4 — Sequence and continuity

- Shot order and cut frames match the story.
- Images, text, audio, and camera markers share exact local frames.
- Continuous-take motion is uninterrupted; edited handoffs match their declared state.
- Recurring sets and props preserve continuity.

### Gate 5 — Delivery

- Save a revision-safe `.blend`; never overwrite a user-edited file.
- Produce per-shot guidance and a continuous color-only scene previz at the project aspect and frame rate.
- Attach guidance to the exact shot for H3.
- Record validation reports, preview paths, warnings, retries, and review approval in the operation.

A failed gate returns targeted feedback to the agent. Successful scenes are never rebuilt during retry.

## 9. Defaults and dashboard behavior

- **Agent-designed detailed coverage is the default** for interactive builds, selected-scene builds, and overnight queues.
- “Fast template draft” is an explicit secondary option and is visibly labeled incomplete until coverage review.
- Dashboard scene pages remain bounded at 50 with act/status/search filters.
- Every operation shows coverage status, missing subjects, validation errors, review frames, approvals, `.blend` files, and guidance.
- Overnight mode performs the complete design → build → validate → visual review → repair → render cycle serially.
- The morning report includes contact sheets, failed acceptance facts, missing subjects, and one-click targeted retry.

## 10. Performance at 10,000 scenes

- Persistent JSON designs and operation records are shared across desktop and MCP processes.
- Batched calls, linked dressing duplicates, and reusable detailed assets keep large productions practical.
- One scene fails and resumes independently; successful work is preserved.
- Operations and scene results are paged and searchable rather than loaded as one giant response.
- Full visual review is required per scene, but only required subjects and key beats need additional review frames beyond start/middle/end.

## 11. Final acceptance criteria

### Universal

- Every scene uses a coverage manifest; no project silently falls back to a generic final scene.
- Two unrelated projects receive different subject assemblies, layouts, cameras, and actions with no movie-specific executor branch.
- Every story-critical subject exists, is visible in its assigned shots, and meets the detail floor.
- Multi-part assemblies move correctly as units and remain editable part by part.
- Attachments, detachments, carrying, pickup, contact poses, and end states render correctly.
- Character-less scenes contain no figures.
- Continuous takes preserve motion; edited sequences preserve declared handoffs.
- Beat images, text, audio, and camera markers share exact local frames.
- `SCENE_BRIEF` reflects actual contents and user edits round-trip into revisions.
- Manually edited `.blend` files are never overwritten.
- Overnight queues complete 50+ scenes with validation, review, contact sheets, and targeted retry.
- Guidance MP4s attach to the exact shots and show the intended action with timecode.
- A 10,000-scene production remains navigable, resumable, and queueable.

### Concrete regression example — Bike Chase

This is one acceptance fixture, not a special-case implementation:

- A red motorcycle and a separate bicycle are unmistakably visible, each with wheels, frame, steering, seat, and rider contact.
- The motorcycle carries a detachable courier bag; the bag’s attachment and later slide/pickup are timed correctly.
- Both riders have riding poses and motion through the street and riverside path.
- Wet street traffic, curbs, lane detail, signs, river, rail, fence, and pigeons support the action without blocking cameras.
- Wide chase shots keep both vehicles readable; dialogue shots retain the intended rider and vehicle context.
- The braking, stopped motorcycle, bag on the ground, and Mara holding it are visible end states.

### Concrete anti-regression fixture — unrelated scenes

A quiet interior dialogue and a character-less exterior must receive equally specific but completely different assemblies, environments, cameras, and validation facts. The system must not insert bikes, generic people, or unrelated dressing into them.

## 12. Delivery order

1. Make detailed agent coverage the default and add the Scene Coverage Manifest.
2. Add parented assemblies, action presets, attachments/detachments, and machine-readable handoffs.
3. Add story-coverage and sequence validators.
4. Enforce visual review and repair before delivery.
5. Update dashboard coverage/review status and morning reports.
6. Verify the universal fixtures, Bike Chase, and a real 50+ scene unattended batch.

## Non-goals

- Photorealistic people, final production animation, or final AI video rendering.
- Depth or normal passes.
- Movie-specific hardcoded scene branches.
- Generic templates presented as finished detailed previz.
- Agent-written Python or scene-building code of any kind.
- Paid model calls without explicit approval.
