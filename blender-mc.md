# Blender MCP — Agent-Driven Previz System

Complete instructions for the Blender MCP scene-building system: the AI agent designs every scene and builds it through Blender MCP tools only. No agent-written code, no scene-design Python files.

## Locked architecture

```
Agent writes shots, beats, prompts, and scene descriptions
        ↓
Agent calls Blender MCP tools (structured JSON — never code)
        ↓
Blender builds the exact blockout scene, one per film scene
        ↓
Detailed SCENE_BRIEF in Blender's text editor (editable, round-trips back)
        ↓
Previz video per scene → H3 video generation guidance (<Video 1>)
```

- **The agent is the scene designer.** Every object, camera, light, and strip exists because the agent placed it through an MCP tool call.
- **MCP tools are actuators only.** They execute structured commands; no `.py` file decides what a scene contains.
- **Characters are always placeholders.** Gray mannequins with role colors and pose presets — never generated humans.
- **Every scene is editable in Blender.** Named objects, collections per shot, camera markers, readable text blocks.
- **The previz guides H3.** Each scene's rendered blocking video becomes the shot's guidance video.

## The workflow

1. The user selects scenes (or a filter) on the Blender MCP dashboard.
2. The agent reads the film, scene, shots, beats, and storyboard.
3. For each scene the agent writes a **scene design**: environment, terrain, set pieces, props, placeholder characters, cameras, beats, audio.
4. The agent issues MCP tool calls to build it — batch calls, ~20 calls per detailed scene.
5. MCP writes the `SCENE_BRIEF` text block into the `.blend`.
6. The scene is saved as its own `.blend`, validated, and a preview frame + previz MP4 are rendered.
7. Overnight mode: selected scenes queue serially until done; a contact-sheet report waits in the morning.
8. The user opens any `.blend`, edits the scene or the brief, and the agent reads the edits back and revises.
9. Previz videos attach to shots as H3 guidance.

## MCP tool surface

All tools take structured JSON. Batched variants exist so a detailed scene needs ~20 calls, not 200.

### Scene lifecycle

| Tool | Purpose |
|---|---|
| `begin_scene` | Start a scene build: filmId, sceneId, name, frame rate, aspect. Creates the scene collection. |
| `set_environment` | Ground (color, size), sky (color, strength), sun (energy, rotation, color temperature), fog density, time-of-day preset (DAY / NIGHT / GOLDEN). |
| `create_objects` | Batch: array of objects. Each: name, shape (cube, cone, cylinder, sphere, plane, curve, text), location, rotation, scale, color, optional keyframes. |
| `create_curve` | Roads, rails, rivers, fences, power lines: path points, bevel depth, color. Optional vehicle follow-path. |
| `create_terrain` | Hills, valley, road cut: size, height, seed, roughness. |
| `scatter_objects` | Forests, rocks, grass, crowds, debris in one call: shape, area, count, seed, scale range, color range. Linked duplicates for performance. |
| `transform_object` / `delete_object` | Adjust or remove anything by name. |
| `set_material` | Clay color, per-face colors for hero props, simple emission for screens and lamps. |

### Characters (placeholders only)

| Tool | Purpose |
|---|---|
| `create_placeholder` | Named placeholder figure: head, torso, arms, legs, bone-parented. Role color (hero, antagonist, crowd, extra) and floating name label. |
| `pose_character` | Pose presets per beat: stand, sit, walk, run, point, carry, crouch, turn-away. Applied with keyframes. |
| `move_character` | Walk paths with timing; facing direction per keyframe. |
| `scatter_crowd` | Varied-height, varied-color placeholder crowds. |

### Cameras and beats

| Tool | Purpose |
|---|---|
| `create_camera` | Named camera with keyframed position and look-at path (FPV drone, crane, dolly, orbit). Lens per keyframe. |
| `set_camera_preset` | Preset moves: FPV, crane-up, orbit-left/right, dolly-in/out, handheld noise, whip pan. Agent supplies waypoints. |
| `frame_subject` | Shot-size presets: "close-up on Maya" → MCP computes lens, distance, and focus target automatically. |
| `set_beat` | Frame range + camera + action. Binds camera markers so cuts land exactly on beats. |
| `set_focus` | Depth-of-field target (placeholder or object). |

### Audio and text

| Tool | Purpose |
|---|---|
| `add_audio_strip` | Dialogue, music, ambience, SFX: file, start/end frame, trim, volume, fade in/out, VSE channel. |
| `add_text_strip` | Dialogue and direction text on the VSE with timing. |
| `write_text_block` | Writes/updates a text block in the `.blend` (used for `SCENE_BRIEF`, per-shot prompts, production notes). |
| `read_text_block` | Reads a text block back — the round-trip: user edits in Blender, agent reads and revises. |

### Build, render, verify

| Tool | Purpose |
|---|---|
| `save_blend` | Save the scene as `Scene_<NN>_<heading>.blend`. Revision-safe: if the user edited it, save as `_v2` instead of overwriting. |
| `render_scene` | Render the previz MP4 per scene (color only, clay/Workbench with cavity and strong silhouettes). |
| `render_preview` | Render one frame (or start/middle/end) for the agent's self-review. |
| `describe_scene` | Full inventory: objects, cameras, strips, frame ranges, text blocks. The agent verifies its own work. |
| `validate_scene` | Open the saved `.blend` and verify identity, contents, timing, and references. Returns warnings. |
| `list_scene_assets` / `save_scene_asset` | The asset library: save a built set ("my bus stop") and recall it in later scenes. |

## Scene detail systems

The agent builds detail from these systems — all MCP calls:

- **Terrain**: `create_terrain` for hills, valleys, road cuts; never a bare plane unless the scene calls for it.
- **Set pieces**: modular parts — walls, doors, windows, furniture, vehicles, street props — composed per scene.
- **Roads and rails**: `create_curve` with bevel; vehicles follow the path with keyframed offset.
- **Scatter**: `scatter_objects` for forests, rock fields, crowds, debris — one call, seeded, linked duplicates.
- **Sky and air**: gradient sky, sun angle and color temperature by time of day, fog for depth.
- **Signs and screens**: text objects and emissive materials for readable story props.
- **Style starter packs**: forest, urban night, desert, interior — parameter sets the agent starts from and customizes.

## Placeholder characters

- Standard figure: head, torso, arms, legs, bone-parented, ~1.8 m.
- **Role colors**: hero (blue), antagonist (red), crowd (gray), extra (olive) — readable at a glance.
- **Name label**: small floating text above the head, toggleable.
- **Pose presets** per beat: stand, sit, walk, run, point, carry, crouch, turn-away.
- **No generated humans, ever.** If a scene has no characters, it has no figures.

## Cameras and beats

- Every shot has a named camera; every beat boundary has a camera marker, so cuts land on beats.
- Camera paths are keyframed position + look-at: FPV drone dives, crane reveals, dolly-ins, orbits, handheld noise.
- `frame_subject` turns "wide on the train", "close-up on Maya" into lens + distance + focus automatically.
- Shot-end continuity: the next shot's first frame starts from the previous shot's end pose and framing.

## Scene description in Blender (SCENE_BRIEF)

Every scene's `.blend` contains a `SCENE_BRIEF` text block written by the agent:

- **Story context**: what the scene is, what changes, why it exists.
- **Location**: place, time, weather, era, mood, lighting intent.
- **Set inventory**: every object group and why it's there.
- **Characters**: placeholder names, roles, colors, positions per beat.
- **Camera plan**: each shot's framing, movement, lens, and the reason for it.
- **Beats**: timed breakdown with camera and action.
- **Audio**: dialogue, music, ambience, SFX with timings.
- **Continuity**: what must match the previous and next scenes.

Plus per-shot `Prompt_<label>` blocks and one `PRODUCTION_NOTES` block per film.

**Round-trip**: the user edits `SCENE_BRIEF` in Blender; the agent reads it with `read_text_block` and revises the scene. Blender is a collaboration surface, not just output.

## Previz output for H3

- Color render only (no depth or normal passes).
- Clay/Workbench with studio light and cavity — clean silhouettes H3 reads well.
- Burned-in slate: scene/shot label and timecode in the corner of every guidance frame.
- Per-scene previz MP4 at the film's aspect and 24 fps.
- Auto-attaches to the shot as guidance (`<Video 1>`); H3 follows camera move and blocking.

## Overnight scene generation

**Queue overnight** on the Blender MCP dashboard:

- Select scenes or a filter ("all unbuilt in Act 2") → serial queue, one scene at a time.
- Each scene: agent designs → builds → validates → renders preview + previz → next.
- Survives app restart; resume picks up where it stopped.
- PC stays awake for the duration.
- **Morning report**: contact sheet of every scene's preview, successes, failures with reasons, one-click retry that hands validation errors back to the agent.
- Two modes:
  - **Agent-designed**: one agent turn per scene — richest, for hero scenes.
  - **Template-designed**: deterministic from scene data — fast, for bulk background scenes.

## Asset library and continuity

- `save_scene_asset` stores any built set ("my bus stop", "Maya's kitchen") as a reusable asset.
- The agent recalls assets in later scenes — same location, same layout, every time.
- **Continuity enforcement**: recurring locations keep their set; props persist (the cup stays on the table). The validator warns when a recurring set changes.
- **Film look**: one palette/era/weather definition per film applied to every scene automatically.

## Validation and self-review

1. After building, the agent renders start/middle/end frames and inspects them.
2. Obvious issues (subject too small, blocked camera, empty frame) are fixed before the user sees the scene.
3. `validate_scene` opens the saved `.blend` and checks identity, contents, timing, and references.
4. Failures carry the validation report back to the agent for a targeted retry — successful scenes are never rebuilt.

## Performance at 10,000 scenes

- Batched tool calls: ~20 calls per detailed scene.
- Linked duplicates and collection instances for all scatter.
- One Blender process per scene build; scenes fail and resume independently.
- Dashboard renders 50 scenes per page with search and status filters.
- Operation records persist; the overnight queue is resumable by design.

## Revision safety

- Agent builds never overwrite a `.blend` the user edited: the next build writes `Scene_03_v2.blend`.
- Every operation records what it built, where, and the validation result.

## Dashboard UX

- Scene selection with filters (act, status, search) and 50-per-page browsing.
- Per-scene details: shots, beats, camera notes, dialogue, staging, ends.
- Operation view: 50 per page, search/status filters, preview images, validation results, full scene guide.
- **Queue overnight** button with mode choice (agent-designed / template-designed).
- Morning report: contact sheet, failures, retry.

## Acceptance criteria

- Two different scenes produce visibly different sets, cameras, and guides.
- A character-less scene contains no figures.
- `SCENE_BRIEF` exists in every `.blend` and reflects the actual scene contents.
- User edits to `SCENE_BRIEF` are readable by the agent and drive revisions.
- Beat images, audio, and camera markers share the same local frames.
- Camera cuts land exactly on beat boundaries.
- Overnight queue completes 50+ scenes unattended with a contact-sheet report.
- A manually edited `.blend` is never overwritten (revision saved instead).
- Previz MP4s attach as shot guidance; H3 follows the blocking.
- 10,000-scene films stay navigable and queueable.

## Non-goals

- Depth and normal passes (excluded).
- Photorealistic characters or final animation quality.
- Automatic final AI video rendering.
- Agent-written Python or code of any kind.
- Paid model calls without explicit approval.
