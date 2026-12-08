# Techlit Studio -> Blender: build a greybox previz from an export bundle and
# render it. Runs inside Blender:
#   blender -b --factory-startup --python previz_build.py -- <bundleDir>
#   blender --python previz_build.py -- <bundleDir> --gui
#
# Each film scene becomes an editable blockout: every shot on the timeline, a
# camera per beat (bound to markers), placeholder people, synchronized reference
# strips, and either a story-derived template or a literal agent-designed JSON
# scene. The fixed executor only interprets structured instructions; agents never
# write scene-building code. --split saves each film scene as its own .blend.
#
# Headless (no --gui): each shot renders to out/shot_<label>.mp4, the whole scene
# to out/previz_scene_<NN>.mp4 (color-only Workbench, H.264, burned-in timecode;
# Cycles on the CPU when there is no OpenGL context), and out/previz.json lists
# what was made. With --gui only proof frames render: the person gets the built
# scene to edit in Blender.
# Progress lines start with IVS so the app can follow along.
import json
import math
import os
import sys
import traceback

import bpy
from mathutils import Matrix, Quaternion, Vector

FPS = 24
CHARACTERS_ON = True  # bundle.json "characters": false builds the scene without mannequins/placeholders
ENVIRONMENT_ONLY = False  # bundle.json "environmentOnly": true builds just the set, as a reusable environment
ENVIRONMENT_LINKED = False  # bundle carries environment.blend: the set is linked, not rebuilt
SIZES = {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (720, 720), "4:3": (880, 660), "3:4": (660, 880), "3:2": (900, 600), "2:3": (600, 900), "21:9": (1024, 440)}
LENS_MM = {"wide": 24, "normal": 35, "medium": 50, "close": 65, "long": 85}
HEIGHTS = {"eye": 1.6, "low": 0.9, "high": 2.4}
AIM_Z = {"eye": 1.3, "low": 1.5, "high": 0.9}
GREY = (0.62, 0.62, 0.64, 1.0)
DARK = (0.35, 0.35, 0.38, 1.0)


def log(*words):
    print("IVS", *words, flush=True)


def argv():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    gui = "--gui" in args
    split = "--split" in args
    bundle = next((a for a in args if not a.startswith("--")), None)
    if not bundle and not bpy.app.background:
        # run from Blender's Scripting workspace: use the open file's own bundle link, always GUI mode
        bundle = bpy.context.scene.get("ivs_bundle") or None
        gui = True
    if not bundle or not os.path.isdir(bundle):
        if bpy.app.background:
            raise SystemExit("Usage: blender --python previz_build.py -- <bundleDir> [--gui] [--split]")
        print("IVS: no bundle found. Open a bundle-built file (it carries ivs_bundle), or run from the command line: blender -b --python previz_build.py -- <bundleDir>")
        return None, gui, split
    return os.path.abspath(bundle), gui, split


def load_bundle(bundle):
    with open(os.path.join(bundle, "film.json"), encoding="utf-8") as fh:
        return json.load(fh)


def seconds_of(shot):
    try:
        s = float(shot.get("seconds") or 5)
    except (TypeError, ValueError):
        s = 5.0
    return max(1.0, min(15.0, s))


def stable_hash(text):
    """FNV-1a: a deterministic number for scene/shot identity, so previz variety is stable across builds."""
    value = 2166136261
    for ch in str(text):
        value = ((value ^ ord(ch)) * 16777619) % (2**32)
    return value


def shot_beats(shot, start):
    source = shot.get("beats") or []
    if not source:
        source = [{"id": f"beat_{shot.get('id')}_1", "from": 0, "to": seconds_of(shot), "action": shot.get("action") or "", "camera": shot.get("camera") or ""}]
    frames = int(round(seconds_of(shot) * FPS))
    out = []
    for i, beat in enumerate(source[:5]):
        from_frame = max(0, min(frames - 1, int(round(float(beat.get("from") or 0) * FPS))))
        to_frame = max(from_frame + 1, min(frames, int(round(float(beat.get("to") or seconds_of(shot)) * FPS))))
        out.append({**beat, "id": beat.get("id") or f"beat_{shot.get('id')}_{i + 1}", "start": start + from_frame, "end": start + to_frame - 1})
    return out


def audio_entries(shot, start):
    entries = []
    voice = (shot.get("voiceLine") or {}).get("file")
    if voice:
        entries.append({"file": voice, "kind": "dialogue", "start": start, "end": start + int(round(seconds_of(shot) * FPS)) - 1, "volume": 1.0})
    for kind in ("music", "ambience", "sfx"):
        value = shot.get(kind)
        if not value:
            continue
        values = value if isinstance(value, list) else [value]
        for item in values:
            if isinstance(item, str):
                item = {"file": item}
            if not isinstance(item, dict) or not item.get("file"):
                continue
            offset = int(round(float(item.get("from") or 0) * FPS))
            length = int(round(float(item.get("to") or seconds_of(shot)) * FPS)) - offset
            entries.append({"file": item["file"], "kind": kind, "start": start + offset, "end": start + offset + max(1, length) - 1, "volume": float(item.get("volume") or 1.0), "fadeIn": float(item.get("fadeIn") or 0), "fadeOut": float(item.get("fadeOut") or 0)})
    for item in shot.get("audio") or []:
        if not isinstance(item, dict) or not item.get("file"):
            continue
        kind = item.get("kind") or "sfx"
        offset = int(round(float(item.get("from") or 0) * FPS))
        length = int(round(float(item.get("to") or seconds_of(shot)) * FPS)) - offset
        entries.append({"file": item["file"], "kind": kind, "start": start + offset, "end": start + offset + max(1, length) - 1, "volume": float(item.get("volume") or 1.0), "fadeIn": float(item.get("fadeIn") or 0), "fadeOut": float(item.get("fadeOut") or 0)})
    return [entry for entry in entries if entry.get("file") and os.path.exists(entry["file"])]


def scene_guide(film, scene_data, scene, shots):
    scene_data = scene_data or {}
    scene["ivs_scene_id"] = scene_data.get("id") or ""
    scene["ivs_location"] = scene_data.get("location") or ""
    scene["ivs_act_id"] = scene_data.get("actId") or ""
    scene["ivs_shot_count"] = len(shots)
    scene["ivs_duration_frames"] = sum(entry["end"] - entry["start"] + 1 for entry in shots)
    location_name = str(scene_data.get("location") or "").lower()
    location = next((loc for loc in film.get("locations") or [] if str(loc.get("name") or "").lower() == location_name), {})
    act = next((act for act in film.get("acts") or [] if act.get("id") == scene_data.get("actId")), {})
    lines = [
        f"FILM: {film.get('name') or 'Untitled'}",
        f"SCENE: {scene_data.get('heading') or 'Untitled scene'}",
        f"Scene ID: {scene_data.get('id') or ''}",
        f"Act: {act.get('title') or scene_data.get('actId') or 'Unassigned'}",
        f"Location: {scene_data.get('location') or 'Not specified'}",
        f"Location details: {location.get('description') or 'Not specified'}",
        f"Time: {scene_data.get('time') or 'Not specified'}",
        f"Shots: {len(shots)}",
        f"Frames: {scene.frame_start}-{scene.frame_end} at {scene.render.fps} fps",
        f"Cast: {', '.join(member.get('as') or member.get('name') or '' for member in film.get('cast') or []) or 'Not specified'}",
        f"Scene animator instructions: {scene_data.get('animatorNotes') or 'None'}",
        "",
        "VSE CHANNELS",
        "1: dialogue and production audio",
        "2: muted existing takes (reference only)",
        "3: exact dialogue text",
        "4: scene/shot direction",
        "",
        "SHOT AND BEAT GUIDE"
    ]
    for entry in shots:
        shot = entry["shot"]
        lines.extend([
            "",
            f"SHOT {entry['label']} · frames {entry['start']}-{entry['end']}",
            f"ID: {shot.get('id') or ''}",
            f"Action: {shot.get('action') or ''}",
            f"Blocking: {shot.get('staging') or 'Not specified'}",
            f"Camera: {shot.get('camera') or 'Not specified'}",
            f"Ends / handoff: {shot.get('ends') or 'Not specified'}",
            f"People: {', '.join(entry.get('people') or []) or 'None'}",
            f"Dialogue: {shot.get('speaker') or ''}: {shot.get('line') or ''}",
            f"Animator instructions: {shot.get('animatorNotes') or 'None'}",
            f"Audio assets: {len(audio_entries(shot, entry['start']))}"
        ])
        for beat in entry.get("beats") or []:
            lines.append(f"  {beat.get('id')} · {beat['start']}-{beat['end']} · {beat.get('action') or ''} · camera: {beat.get('cameraNote') or shot.get('camera') or ''} · sound: {beat.get('sound') or ''}")
    text = bpy.data.texts.new("SCENE_GUIDE")
    text.write("\n".join(lines))


def scene_brief(film, scene_data, scene, shots, compose=None):
    """A production brief generated from the actual design, with the agent's own notes preserved."""
    compose = compose or {}
    location_name = str(scene_data.get("location") or "").lower()
    location = next((loc for loc in film.get("locations") or [] if str(loc.get("name") or "").lower() == location_name), {})
    act = next((act for act in film.get("acts") or [] if act.get("id") == scene_data.get("actId")), {})
    lines = [
        f"SCENE BRIEF — {scene_data.get('heading') or 'Untitled scene'}",
        "=" * 72,
        "",
        "STORY CONTEXT",
        f"Film: {film.get('name') or 'Untitled'}",
        f"Act: {act.get('title') or scene_data.get('actId') or 'Unassigned'}",
        f"Scene ID: {scene_data.get('id') or ''}",
        f"Purpose / direction: {scene_data.get('animatorNotes') or 'Not specified'}",
        f"Story change: {compose.get('storyChange') or 'See shot actions and beats below.'}",
        "",
        "LOCATION, TIME AND LOOK",
        f"Place: {scene_data.get('location') or scene_data.get('heading') or 'Not specified'}",
        f"Location details: {location.get('description') or 'Not specified'}",
        f"Time: {scene_data.get('time') or (compose.get('environment') or {}).get('timeOfDay') or 'Not specified'}",
        f"Weather / era / mood: {compose.get('weather') or 'Not specified'} / {compose.get('era') or 'Not specified'} / {compose.get('mood') or 'Not specified'}",
        f"Lighting intent: {json.dumps(compose.get('environment') or {}, ensure_ascii=False)}",
        f"Film look: {json.dumps(film.get('look') or {}, ensure_ascii=False)}",
        "",
        "SET INVENTORY — EVERY ITEM IS EDITABLE",
    ]
    objects = compose.get("objects") or []
    if objects:
        for spec in objects:
            lines.append(f"- {spec.get('name') or spec.get('shape') or 'Object'}: {spec.get('shape') or 'cube'} at {spec.get('location') or [0, 0, 0]}; scale {spec.get('scale') or [1, 1, 1]}; purpose: {spec.get('purpose') or 'set piece'}")
    for spec in compose.get("terrains") or []:
        lines.append(f"- {spec.get('name') or 'Terrain'}: size {spec.get('size') or 40}, height {spec.get('height') or 4}, seed {spec.get('seed') or 1}")
    for spec in compose.get("curves") or []:
        lines.append(f"- {spec.get('name') or 'Curve'}: {len(spec.get('points') or [])} path points; {spec.get('purpose') or 'road / rail / line'}")
    for spec in compose.get("scatters") or []:
        lines.append(f"- {spec.get('name') or 'Scatter'}: {spec.get('count') or 0} linked {spec.get('shape') or 'cube'} instances; seed {spec.get('seed') or 1}")
    for spec in compose.get("setPieces") or []:
        lines.append(f"- {spec.get('name') or spec.get('kind')}: set piece ({spec.get('kind')}) at {spec.get('location') or [0, 0, 0]}; purpose: {spec.get('purpose') or 'set dressing'}")
    for spec in compose.get("vehicles") or []:
        lines.append(f"- {spec.get('name') or spec.get('kind')}: vehicle ({spec.get('kind')}) at {spec.get('location') or [0, 0, 0]}")
    if not any((objects, compose.get("terrains"), compose.get("curves"), compose.get("scatters"), compose.get("setPieces"), compose.get("vehicles"))):
        lines.append("- Deterministic story-derived blockout; inspect the named IVS objects in the working scene.")
    lines.extend(["", "CHARACTERS — PLACEHOLDERS ONLY"])
    placeholders = compose.get("placeholders") or []
    if placeholders:
        for person in placeholders:
            lines.append(f"- {person.get('name')}: role {person.get('role') or 'extra'}, color {person.get('color') or ROLE_COLORS.get(person.get('role'))}, height {person.get('height') or 1.8} m, start {person.get('location') or [0, 0, 0]}")
            for pose in person.get("poses") or []:
                lines.append(f"  Frame {pose.get('frame')}: {pose.get('pose') or 'stand'}")
            for point in person.get("paths") or []:
                lines.append(f"  Frame {point.get('frame')}: move to {point.get('location')}, facing {point.get('facing') or 0} degrees")
    else:
        named = sorted({name for entry in shots for name in entry.get("people") or []})
        lines.append(f"- {', '.join(named) if named else 'None. This scene deliberately contains no character figures.'}")
    lines.extend(["", "CAMERA PLAN AND TIMED BEATS"])
    for entry in shots:
        shot = entry["shot"]
        lines.extend([
            f"SHOT {entry['label']} — frames {entry['start']}-{entry['end']} ({seconds_of(shot):.2f}s)",
            f"  Action: {shot.get('action') or 'Not specified'}",
            f"  Blocking: {shot.get('staging') or 'Not specified'}",
            f"  Camera intent: {shot.get('camera') or 'Not specified'}",
            f"  Lens: {entry['camera'].data.lens:.1f} mm; camera object: {entry['camera'].name}",
            f"  End / next-shot handoff: {shot.get('ends') or 'Not specified'}",
        ])
        for beat in entry.get("beats") or []:
            lines.append(f"  {beat.get('id')}: {beat['start']}-{beat['end']} · {beat.get('action') or shot.get('action') or ''} · {beat['camera'].name}")
    lines.extend(["", "AUDIO"])
    any_audio = False
    for entry in shots:
        for audio in audio_entries(entry["shot"], entry["start"]):
            any_audio = True
            lines.append(f"- {audio['kind']}: frames {audio['start']}-{audio['end']}, volume {audio.get('volume') or 1.0}, file {audio['file']}")
        if entry["shot"].get("line"):
            any_audio = True
            lines.append(f"- Dialogue at {entry['start']}: {entry['shot'].get('speaker') or 'Speaker'}: {entry['shot'].get('line')}")
    for audio in compose.get("audio") or []:
        any_audio = True
        lines.append(f"- {audio.get('kind') or 'sfx'}: frames {audio.get('startFrame')}-{audio.get('endFrame')}, channel {audio.get('channel') or 1}, file {audio.get('file')}")
    if not any_audio:
        lines.append("- No production audio supplied.")
    lines.extend([
        "",
        "CONTINUITY",
        compose.get("continuity") or "Match recurring sets, props, screen direction, character positions and the previous/next shot handoffs listed above.",
        "",
        "AGENT SCENE NOTES",
        compose.get("brief") or "No additional agent brief supplied.",
        "",
        f"TECHNICAL: frames {scene.frame_start}-{scene.frame_end} at {scene.render.fps} fps; {len(shots)} shots; revision {scene_data.get('previzRevision') or 1}.",
        "Edit this brief in Blender, save the .blend, then ask the agent to read SCENE_BRIEF and revise the JSON scene design.",
    ])
    text = bpy.data.texts.get("SCENE_BRIEF") or bpy.data.texts.new("SCENE_BRIEF")
    text.clear()
    text.write("\n".join(lines))
    for block in compose.get("textBlocks") or []:
        name = str(block.get("name") or "").strip()
        if not name or name == "SCENE_BRIEF":
            continue
        target = bpy.data.texts.get(name) or bpy.data.texts.new(name)
        target.clear()
        target.write(str(block.get("content") or ""))


def production_notes(film):
    text = bpy.data.texts.get("PRODUCTION_NOTES") or bpy.data.texts.new("PRODUCTION_NOTES")
    text.clear()
    text.write(str(film.get("productionNotes") or "\n".join([
        f"PRODUCTION: {film.get('name') or 'Untitled'}",
        f"Film ID: {film.get('id') or ''}",
        f"Logline: {film.get('logline') or 'Not specified'}",
        f"Look: {json.dumps(film.get('look') or {}, ensure_ascii=False)}",
        "All people in these files are placeholders. Color-only previz; no depth or normal passes.",
        "SCENE_BRIEF is the collaboration document in every scene file. Prompt_<shot> blocks carry exact shot prompts.",
    ])))


def grey_material(name, color):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color  # Workbench reads the object/material colour
    mat.use_nodes = True  # the Cycles fallback reads nodes
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Roughness"].default_value = 0.9
    return mat


def move_to_collection(obj, collection):
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    collection.objects.link(obj)


ROLE_COLORS = {
    "hero": (0.12, 0.38, 0.82, 1.0),
    "antagonist": (0.78, 0.12, 0.12, 1.0),
    "crowd": (0.48, 0.50, 0.54, 1.0),
    "extra": (0.43, 0.48, 0.20, 1.0),
}


def limb_segment(root, collection, obj_name, joint, length, radius_top, radius_bottom, color, parent=None, parent_offset=None):
    """A tapered limb whose object origin sits at its top joint, so rotating the object bends at the joint.
    parent/parent_offset attach it into the chain (forearm to upper arm, shin to thigh)."""
    bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=radius_bottom, radius2=radius_top, depth=length, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = f"{root.name}_{obj_name}"
    obj.data.transform(Matrix.Translation((0, 0, -length / 2)))  # mesh hangs below the origin: the joint
    move_to_collection(obj, collection)
    obj.data.materials.append(grey_material(f"IVS {root.name} {obj_name}", color))
    obj.color = color
    if parent is not None:
        obj.parent = parent
        obj.location = parent_offset or (0, 0, -length)
    else:
        obj.parent = root
        obj.location = joint
    return obj


def joint_ball(root, collection, obj_name, radius, color, parent, local):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=radius, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = f"{root.name}_{obj_name}"
    move_to_collection(obj, collection)
    obj.data.materials.append(grey_material(f"IVS {root.name} {obj_name}", color))
    obj.color = color
    obj.parent = parent
    obj.location = local
    return obj


def add_mannequin(name, collection, role=None, color=None, height=1.8, label=False):
    """A segmented ball-joint mannequin (blank face, visible joints, posable limbs), never a generated
    human. Limb origins sit at their joints: rotate _arm_* at the shoulder, _forearm_* at the elbow,
    _leg_* at the hip, _shin_* at the knee. Returns the parent root; facing is +Y."""
    root = bpy.data.objects.new(f"P_{name}", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.3
    root["ivs_placeholder"] = True
    root["ivs_role"] = role or "legacy"
    collection.objects.link(root)
    body_color = tuple(color or ROLE_COLORS.get(role, GREY))
    if len(body_color) == 3:
        body_color = (*body_color, 1.0)
    dark = tuple(v * 0.62 for v in body_color[:3]) + (1.0,)

    def part(obj_name, add, part_color=None, parent=None, local=None):
        add()
        obj = bpy.context.active_object
        obj.name = f"{root.name}_{obj_name}"
        move_to_collection(obj, collection)
        part_color = tuple(part_color or body_color)
        obj.data.materials.append(grey_material(f"IVS {root.name} {obj_name}", part_color))
        obj.color = part_color
        obj.parent = parent or root
        if local is not None:
            obj.location = local
        return obj

    part("pelvis", lambda: bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.155, location=(0, 0, 0.98)), dark)
    part("torso", lambda: bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=0.14, radius2=0.175, depth=0.5, location=(0, 0, 1.24)))
    part("neck", lambda: bpy.ops.mesh.primitive_cylinder_add(radius=0.05, depth=0.1, vertices=10, location=(0, 0, 1.52)), dark)
    part("head", lambda: bpy.ops.mesh.primitive_uv_sphere_add(radius=0.135, segments=14, ring_count=10, location=(0, 0, 1.66)))
    part("nose", lambda: bpy.ops.mesh.primitive_cone_add(radius1=0.05, radius2=0.0, depth=0.16, vertices=8, location=(0, 0.15, 1.66), rotation=(math.radians(90), 0, 0)), DARK)
    for side, x in (("L", -0.10), ("R", 0.10)):
        hip = (x, 0, 0.92)
        thigh = limb_segment(root, collection, f"leg_{side}", hip, 0.44, 0.075, 0.06, dark)
        joint_ball(root, collection, f"hip_{side}", 0.08, dark, root, hip)
        joint_ball(root, collection, f"knee_{side}", 0.065, dark, thigh, (0, 0, -0.44))
        shin = limb_segment(root, collection, f"shin_{side}", None, 0.40, 0.055, 0.045, dark, parent=thigh)
        part(f"foot_{side}", lambda: bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)), dark, parent=shin, local=(0, 0.06, -0.42))
        foot = bpy.data.objects[f"{root.name}_foot_{side}"]
        foot.scale = (0.09, 0.22, 0.05)
    for side, x in (("L", -0.23), ("R", 0.23)):
        shoulder = (x, 0, 1.42)
        upper = limb_segment(root, collection, f"arm_{side}", shoulder, 0.30, 0.06, 0.05, body_color)
        upper.rotation_euler = (0, math.radians(-10 if side == "L" else 10), 0)
        joint_ball(root, collection, f"shoulder_{side}", 0.075, body_color, root, shoulder)
        joint_ball(root, collection, f"elbow_{side}", 0.055, body_color, upper, (0, 0, -0.30))
        forearm = limb_segment(root, collection, f"forearm_{side}", None, 0.28, 0.048, 0.042, body_color, parent=upper)
        part(f"hand_{side}", lambda: bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.055, location=(0, 0, 0)), body_color, parent=forearm, local=(0, 0, -0.30))
        hand = bpy.data.objects[f"{root.name}_hand_{side}"]
        hand.scale = (0.8, 1.0, 1.25)
    if label:
        curve = bpy.data.curves.new(f"{root.name}_label", "FONT")
        curve.body = str(name)
        curve.size = 0.16
        curve.align_x = "CENTER"
        text = bpy.data.objects.new(f"{root.name}_label", curve)
        text.location = (0, 0, 1.92)
        text.rotation_euler = (math.radians(90), 0, 0)
        curve.materials.append(grey_material(f"IVS {root.name} label", body_color))
        text.color = body_color
        text.parent = root
        collection.objects.link(text)
    factor = max(0.25, float(height or 1.8) / 1.8)
    root.scale = (factor, factor, factor)
    return root


def scene_text(film, scene_data):
    location_name = str(scene_data.get("location") or "").lower()
    location = next((loc for loc in film.get("locations") or [] if str(loc.get("name") or "").lower() == location_name), {})
    parts = [scene_data.get("heading"), scene_data.get("location"), location.get("description"), location.get("prompt")]
    parts.extend(element.get("text") for element in scene_data.get("elements") or [])
    for shot in scene_data.get("shots") or []:
        parts.extend((shot.get("action"), shot.get("staging")))
    return " ".join(str(part) for part in parts if part)


GROUND_TINTS = [
    ((0.42, 0.42, 0.45, 1.0), (0.52, 0.52, 0.55, 1.0)),
    ((0.36, 0.40, 0.48, 1.0), (0.45, 0.50, 0.58, 1.0)),
    ((0.45, 0.38, 0.36, 1.0), (0.56, 0.47, 0.44, 1.0)),
    ((0.36, 0.46, 0.40, 1.0), (0.45, 0.56, 0.50, 1.0)),
    ((0.46, 0.44, 0.36, 1.0), (0.56, 0.53, 0.44, 1.0)),
]


def add_ground(collection, description="", seed=0):
    forest = any(word in description.lower() for word in ("forest", "pine", "woods", "moss", "fern"))
    sun_data = bpy.data.lights.new("IVS_Sun", "SUN")
    sun_data.energy = 3.0
    sun = bpy.data.objects.new("IVS_Sun", sun_data)
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    collection.objects.link(sun)
    tint = GROUND_TINTS[seed % len(GROUND_TINTS)]
    ground = (0.2, 0.27, 0.13, 1.0) if forest else tint[0]
    floor = (0.28, 0.36, 0.16, 1.0) if forest else tint[1]
    for name, size, z, color in (("IVS_Ground", 60, 0, ground), ("IVS_StageFloor", 12 if forest else 8, 0.005, floor)):
        bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, z))
        obj = bpy.context.active_object
        obj.name = name
        move_to_collection(obj, collection)
        obj.data.materials.append(grey_material(name, color))
        obj.color = color


def add_common_dressing(film, scene_data, collection, seed=0):
    text = scene_text(film, scene_data).lower()
    heading = str(scene_data.get("heading") or "").lower()
    created = []

    def box(name, location, dimensions, color=(0.42, 0.43, 0.46, 1.0)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=location)
        obj = bpy.context.active_object
        obj.name = name
        obj.scale = dimensions
        obj.data.materials.append(grey_material(f"IVS {name.rsplit('_', 1)[0]}", color))
        obj.color = color
        move_to_collection(obj, collection)
        created.append(obj)
        return obj

    if any(word in text for word in ("room", "kitchen", "office", "studio", "bedroom", "interior", "house")):
        door_x = -3.0 + (seed % 5) * 0.7
        win_x = 0.5 + ((seed >> 2) % 5) * 0.6
        box("Room_back_wall", (0, 4.2, 1.6), (4.5, 0.12, 1.6))
        box("Room_left_wall", (-4.4, 0, 1.6), (0.12, 4.2, 1.6))
        box("Room_right_wall", (4.4, 0, 1.6), (0.12, 4.2, 1.6))
        box("Room_door", (door_x, 4.0, 1.1), (0.65, 0.16, 1.1), DARK)
        box("Room_window", (win_x, 4.0, 1.8), (1.0, 0.08, 0.65), (0.2, 0.36, 0.5, 1.0))
    if any(word in text for word in ("bus stop", "shelter", "bus station", "train station", "metro station")):
        created.append(compose_setpiece({"name": "Shelter", "kind": "bus-shelter", "location": [0, 1.0, 0]}, collection))
    if any(word in text for word in ("street", "city", "road", "alley")):
        created.append(compose_setpiece({"name": "Street", "kind": "road", "location": [0, 0, 0], "length": 16, "bollards": 4}, collection))
        created.append(compose_setpiece({"name": "Building_left", "kind": "building", "location": [-6.4, 3.0, 0], "rotation": [0, 0, 90], "floors": 2 + seed % 3}, collection))
        created.append(compose_setpiece({"name": "Building_right", "kind": "building", "location": [6.4, 4.0, 0], "rotation": [0, 0, -90], "floors": 3 + (seed >> 2) % 3}, collection))
        created.append(compose_setpiece({"name": "Street_tree", "kind": "tree", "location": [-4.6, -2.0, 0], "seed": seed}, collection))
        created.append(compose_setpiece({"name": "Street_lamp", "kind": "street-lamp", "location": [4.6, -1.0, 0], "rotation": [0, 0, 180]}, collection))
    if any(word in text for word in ("table", "desk", "workbench", "pottery")):
        created.append(compose_setpiece({"name": "Work_table", "kind": "table", "location": [0, 0.8, 0]}, collection))
    if "chair" in text:
        created.append(compose_setpiece({"name": "Chair", "kind": "chair", "location": [-1.2, 0.2, 0]}, collection))
    if "bed" in text:
        box("Bed_frame", (0, 0.8, 0.35), (1.1, 2.0, 0.25), DARK)
        box("Bed_pillow", (0, 2.1, 0.62), (0.7, 0.35, 0.12))
    if any(word in text for word in ("car", "vehicle", "bus")):
        created.append(compose_vehicle({"name": "Vehicle", "kind": "bus" if "bus" in text else "car", "location": [2.5, 0.5, 0]}, collection))
    forest_words = ("forest", "pine", "woods", "trees")
    if not created and heading.startswith("int"):
        # a generic interior when the location names nothing we know: still a room, never empty ground
        door_x = -3.0 + (seed % 5) * 0.7
        win_x = 0.4 + ((seed >> 2) % 5) * 0.6
        box("Room_back_wall", (0, 4.2, 1.6), (4.5, 0.12, 1.6))
        box("Room_left_wall", (-4.4, 0, 1.6), (0.12, 4.2, 1.6))
        box("Room_right_wall", (4.4, 0, 1.6), (0.12, 4.2, 1.6))
        box("Room_door", (door_x, 4.0, 1.1), (0.65, 0.16, 1.1), DARK)
        box("Room_window", (win_x, 4.0, 1.8), (1.0, 0.08, 0.65), (0.2, 0.36, 0.5, 1.0))
    elif not created and heading.startswith("ext") and not any(word in text for word in forest_words):
        # a generic skyline backdrop when the location names nothing we know: open ground, never a void
        count = 3 + seed % 3
        for i in range(count):
            height = 1.5 + ((seed >> (i + 2)) % 5) * 0.7
            x = -4 + i * (8 / max(1, count - 1))
            box(f"Backdrop_{i}", (x, 7.5, height / 2), (1.2, 0.6, height / 2), (0.3 + 0.03 * i, 0.32, 0.36, 1.0))
    return created


def rgba(value, fallback=(0.55, 0.55, 0.58, 1.0)):
    color = tuple(float(v) for v in (value or fallback))
    return color if len(color) == 4 else (*color[:3], 1.0)


def temperature_color(kelvin):
    points = [(2000, (1.0, 0.35, 0.08)), (2700, (1.0, 0.55, 0.25)), (3200, (1.0, 0.68, 0.40)), (4500, (1.0, 0.85, 0.65)), (5600, (1.0, 1.0, 1.0)), (6500, (0.90, 0.95, 1.0)), (9000, (0.70, 0.82, 1.0))]
    value = max(points[0][0], min(points[-1][0], float(kelvin)))
    for (low_k, low), (high_k, high) in zip(points, points[1:]):
        if low_k <= value <= high_k:
            factor = (value - low_k) / (high_k - low_k)
            return tuple(low[i] + (high[i] - low[i]) * factor for i in range(3))
    return points[-1][1]


def compose_shape(spec, collection):
    """Execute one explicit object instruction; all scene choices remain in the JSON design."""
    shape = str(spec.get("shape") or "cube").lower()
    location = tuple(float(v) for v in (spec.get("location") or [0, 0, 0]))
    rotation = tuple(math.radians(float(v)) for v in (spec.get("rotation") or [0, 0, 0]))
    scale = tuple(float(v) for v in (spec.get("scale") or [1, 1, 1]))
    color = rgba(spec.get("color"))
    name = str(spec.get("name") or f"Compose_{shape}")
    if shape == "text":
        data = bpy.data.curves.new(name, "FONT")
        data.body = str(spec.get("text") or spec.get("body") or name)
        data.size = float(spec.get("textSize") or 0.5)
        data.extrude = float(spec.get("extrude") or 0.005)
        data.align_x = str(spec.get("align") or "CENTER").upper()
        obj = bpy.data.objects.new(name, data)
        obj.location = location
        obj.rotation_euler = rotation
        collection.objects.link(obj)
    else:
        if shape in ("cone", "mountain", "pyramid"):
            bpy.ops.mesh.primitive_cone_add(vertices=int(spec.get("vertices") or 12), radius1=1, radius2=float(spec.get("topRadius") or 0), depth=1, location=location, rotation=rotation)
        elif shape == "cylinder":
            bpy.ops.mesh.primitive_cylinder_add(vertices=int(spec.get("vertices") or 16), radius=1, depth=1, location=location, rotation=rotation)
        elif shape in ("sphere", "ball"):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=1, location=location, rotation=rotation)
        elif shape == "plane":
            bpy.ops.mesh.primitive_plane_add(size=1, location=location, rotation=rotation)
        else:
            bpy.ops.mesh.primitive_cube_add(size=1, location=location, rotation=rotation)
        obj = bpy.context.active_object
        obj.name = name
        move_to_collection(obj, collection)
    obj.scale = scale
    obj.data.materials.append(grey_material(f"IVS {obj.name}", color))
    obj.color = color
    for index, face_color in enumerate(spec.get("faceColors") or []):
        obj.data.materials.append(grey_material(f"IVS {obj.name} face {index}", rgba(face_color)))
    if spec.get("faceColors") and hasattr(obj.data, "polygons"):
        for polygon in obj.data.polygons:
            polygon.material_index = 1 + polygon.index % len(spec["faceColors"])
    obj["ivs_design_type"] = shape
    if spec.get("purpose"):
        obj["ivs_purpose"] = str(spec["purpose"])
    if spec.get("emission"):
        mat = obj.data.materials[0]
        bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes else None
        if bsdf:
            socket = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
            if socket:
                socket.default_value = color
            strength = bsdf.inputs.get("Emission Strength")
            if strength:
                strength.default_value = float(spec["emission"])
    return obj  # static: spec keyframes are never animated


def compose_curve(spec, collection):
    name = str(spec.get("name") or "Path")
    points = spec.get("points") or []
    if len(points) < 2:
        raise ValueError(f"Curve {name} needs at least two path points.")
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.resolution_u = 16
    data.bevel_depth = float(spec.get("bevelDepth") or 0.08)
    data.bevel_resolution = 2
    spline = data.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, value in zip(spline.points, points):
        point.co = (*[float(v) for v in value[:3]], 1.0)
    data.path_duration = 100
    obj = bpy.data.objects.new(name, data)
    collection.objects.link(obj)
    color = rgba(spec.get("color"), DARK)
    data.materials.append(grey_material(f"IVS {name}", color))
    obj.color = color
    return obj  # static: a curve is a drawn path only; nothing follows it


def compose_terrain(spec, collection):
    import random

    name = str(spec.get("name") or "Terrain")
    size = spec.get("size") or 40
    sx, sy = (float(size), float(size)) if isinstance(size, (int, float)) else (float(size[0]), float(size[1]))
    height = float(spec.get("height") or 4)
    roughness = float(spec.get("roughness") or 1)
    seed = int(spec.get("seed") or 1)
    grid = max(8, min(64, int(spec.get("grid") or 32)))
    rng = random.Random(seed)
    phase = rng.uniform(-math.pi, math.pi)
    vertices = []
    faces = []
    road_cut = float(spec.get("roadCut") or 0)
    for y in range(grid + 1):
        for x in range(grid + 1):
            px = (x / grid - 0.5) * sx
            py = (y / grid - 0.5) * sy
            wave = math.sin(px * 0.19 + phase) * math.cos(py * 0.17 - phase) + 0.45 * math.sin((px + py) * 0.31 + seed)
            pz = height * wave * roughness
            if road_cut and abs(px) < road_cut:
                pz *= abs(px) / road_cut * 0.12
            vertices.append((px, py, pz))
    for y in range(grid):
        for x in range(grid):
            a = y * (grid + 1) + x
            faces.append((a, a + 1, a + grid + 2, a + grid + 1))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = tuple(float(v) for v in (spec.get("location") or [0, 0, 0]))
    collection.objects.link(obj)
    color = rgba(spec.get("color"), (0.32, 0.38, 0.27, 1.0))
    mesh.materials.append(grey_material(f"IVS {name}", color))
    obj.color = color
    return obj


def compose_scatter(spec, collection):
    import random

    count = max(0, min(10000, int(spec.get("count") or 0)))
    if not count:
        return []
    rng = random.Random(int(spec.get("seed") or 1))
    area = spec.get("area") or {}
    if isinstance(area, list):
        xmin, xmax, ymin, ymax = [float(v) for v in area[:4]]
    else:
        width = float(area.get("width") or 10)
        length = float(area.get("length") or area.get("height") or 10)
        cx, cy = float(area.get("x") or 0), float(area.get("y") or 0)
        xmin, xmax, ymin, ymax = cx - width / 2, cx + width / 2, cy - length / 2, cy + length / 2
    scale_range = spec.get("scaleRange") or [0.8, 1.2]
    if isinstance(scale_range, (int, float)):
        scale_range = [float(scale_range), float(scale_range)]
    base_scale = spec.get("scale") or [1, 1, 1]
    color_range = spec.get("colorRange") or [spec.get("color") or [0.4, 0.45, 0.35, 1.0]] * 2
    name = str(spec.get("name") or "Scatter")
    created = []
    for i in range(count):
        factor = rng.uniform(float(scale_range[0]), float(scale_range[1]))
        item_spec = {**spec, "name": f"{name}_{i:04d}", "location": [rng.uniform(xmin, xmax), rng.uniform(ymin, ymax), float(spec.get("z") or 0)], "rotation": [0, 0, rng.uniform(0, 360)], "scale": [float(v) * factor for v in base_scale], "color": color_range[0] if i == 0 else color_range[rng.randrange(len(color_range))], "keyframes": []}
        if i == 0:
            obj = compose_shape(item_spec, collection)
        else:
            obj = created[0].copy()
            obj.data = created[0].data
            obj.name = item_spec["name"]
            collection.objects.link(obj)
            obj.location = item_spec["location"]
            obj.rotation_euler = tuple(math.radians(v) for v in item_spec["rotation"])
            obj.scale = item_spec["scale"]
            obj.color = rgba(item_spec["color"])
        created.append(obj)
    return created


GLASS = (0.52, 0.63, 0.72, 1.0)
CONCRETE = (0.48, 0.48, 0.50, 1.0)
ASPHALT = (0.30, 0.30, 0.33, 1.0)
MARKING = (0.88, 0.88, 0.86, 1.0)
FOLIAGE = (0.30, 0.44, 0.24, 1.0)
TRUNK = (0.30, 0.24, 0.18, 1.0)
CAUTION = (0.85, 0.70, 0.20, 1.0)


def kit_root(spec, kind, collection):
    """The one named, movable handle of a set piece or vehicle: every part is parented to it, so
    transform_object, curve-follow and visibility windows act on the whole assembly at once."""
    root = bpy.data.objects.new(str(spec.get("name") or kind), None)
    root.empty_display_type = "CUBE"
    root.empty_display_size = 0.25
    root["ivs_kit"] = kind
    collection.objects.link(root)
    return root


def kit_part(root, collection, obj_name, color, add):
    add()
    obj = bpy.context.active_object
    obj.name = f"{root.name}_{obj_name}"
    move_to_collection(obj, collection)
    color = rgba(color, GREY)
    obj.data.materials.append(grey_material(f"IVS {root.name} {obj_name}", color))  # per-part material: EEVEE reads materials, not object colors
    obj.color = color
    obj.parent = root  # parts are authored in the piece's local space; the root carries world placement
    return obj


def kit_box(root, collection, obj_name, location, dimensions, color):
    obj = kit_part(root, collection, obj_name, color, lambda: bpy.ops.mesh.primitive_cube_add(size=1, location=location))
    obj.scale = dimensions
    return obj


def kit_cylinder(root, collection, obj_name, location, radius, depth, color, rotation=(0, 0, 0), vertices=12):
    return kit_part(root, collection, obj_name, color, lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation))


def kit_tube(root, collection, obj_name, p1, p2, radius, color, vertices=10):
    """A cylinder between two local points (frame tubes, arms, rails)."""
    a, b = Vector(p1), Vector(p2)
    direction = b - a
    middle = (a + b) / 2
    return kit_part(root, collection, obj_name, color, lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=direction.length, location=middle, rotation=direction.to_track_quat("Z", "Y").to_euler()))


def kit_finish(root, spec):
    root.location = tuple(float(v) for v in (spec.get("location") or [0, 0, 0]))
    root.rotation_euler = tuple(math.radians(float(v)) for v in (spec.get("rotation") or [0, 0, 0]))
    if spec.get("scale"):
        scale = spec["scale"]
        root.scale = tuple(float(v) for v in (scale if isinstance(scale, list) else [scale] * 3))
    if spec.get("purpose"):
        root["ivs_purpose"] = str(spec["purpose"])
    return root


def piece_bus_shelter(root, spec, collection):
    width = float(spec.get("width") or 4.2)
    depth = float(spec.get("depth") or 1.7)
    height = float(spec.get("height") or 2.5)
    color = rgba(spec.get("color"), CONCRETE)
    for i, (x, y) in enumerate([(-width / 2 + 0.1, 0.1), (width / 2 - 0.1, 0.1), (-width / 2 + 0.1, depth - 0.1), (width / 2 - 0.1, depth - 0.1)]):
        kit_cylinder(root, collection, f"post_{i}", (x, y, height / 2), 0.05, height, DARK)
    kit_box(root, collection, "roof", (0, depth / 2, height + 0.05), (width + 0.4, depth + 0.5, 0.1), color)
    kit_box(root, collection, "glass_back", (0, depth - 0.06, height / 2 + 0.15), (width - 0.3, 0.04, height - 0.7), GLASS)
    kit_box(root, collection, "bench_seat", (0, depth - 0.5, 0.46), (width - 0.8, 0.42, 0.07), DARK)
    for x in (-width / 2 + 0.6, width / 2 - 0.6):
        kit_box(root, collection, f"bench_leg_{x}", (x, depth - 0.5, 0.22), (0.08, 0.36, 0.44), DARK)


def piece_bench(root, spec, collection):
    width = float(spec.get("width") or 1.8)
    color = rgba(spec.get("color"), DARK)
    kit_box(root, collection, "seat", (0, 0, 0.45), (width, 0.45, 0.07), color)
    kit_box(root, collection, "back", (0, 0.20, 0.78), (width, 0.06, 0.42), color)
    for x in (-width / 2 + 0.15, width / 2 - 0.15):
        kit_box(root, collection, f"leg_{x}", (x, 0, 0.21), (0.08, 0.4, 0.42), color)


def piece_building(root, spec, collection):
    width = float(spec.get("width") or 6.0)
    depth = float(spec.get("depth") or 6.0)
    floors = max(1, int(spec.get("floors") or 3))
    floor_height = float(spec.get("floorHeight") or 3.0)
    height = floors * floor_height
    body = rgba(spec.get("color"), (0.52, 0.53, 0.56, 1.0))
    windows = rgba(spec.get("windowColor"), (0.22, 0.32, 0.42, 1.0))
    kit_box(root, collection, "body", (0, 0, height / 2), (width, depth, height), body)
    kit_box(root, collection, "roof_rim", (0, 0, height + 0.15), (width + 0.3, depth + 0.3, 0.3), DARK)
    columns = max(2, int(width / 1.7))
    for floor in range(floors):
        z = floor * floor_height + floor_height * 0.55
        for column in range(columns):
            x = (column - (columns - 1) / 2) * (width - 1.2) / max(1, columns - 1) if columns > 1 else 0
            kit_box(root, collection, f"window_{floor}_{column}", (x, -depth / 2 - 0.03, z), (0.9, 0.06, 1.3), windows)
    kit_box(root, collection, "door", (0, -depth / 2 - 0.04, 1.05), (1.1, 0.08, 2.1), DARK)


def piece_road(root, spec, collection):
    length = float(spec.get("length") or 30)
    lanes = max(1, int(spec.get("lanes") or 2))
    width = float(spec.get("width") or lanes * 3.2)
    kit_box(root, collection, "asphalt", (0, 0, 0.02), (width, length, 0.04), rgba(spec.get("color"), ASPHALT))
    if spec.get("markings") is not False:
        dashes = max(2, int(length / 3))
        for i in range(dashes):
            y = -length / 2 + (i + 0.5) * length / dashes
            kit_box(root, collection, f"dash_{i}", (0, y, 0.045), (0.12, length / dashes * 0.45, 0.012), MARKING)
        for x in (-width / 2 + 0.15, width / 2 - 0.15):
            kit_box(root, collection, f"edge_{x}", (x, 0, 0.045), (0.1, length, 0.012), MARKING)
    if spec.get("sidewalks") is not False:
        for side, sign in (("left", -1), ("right", 1)):
            x = sign * (width / 2 + 0.9)
            kit_box(root, collection, f"sidewalk_{side}", (x, 0, 0.07), (1.8, length, 0.14), CONCRETE)
    bollards = int(spec.get("bollards") or 0)
    if bollards:
        side = -1 if str(spec.get("bollardSide") or "left") == "left" else 1
        x = side * (width / 2 + 0.25)
        for i in range(bollards):
            y = -length / 2 + (i + 0.5) * length / bollards
            kit_cylinder(root, collection, f"bollard_{i}", (x, y, 0.45), 0.07, 0.9, DARK)
            kit_cylinder(root, collection, f"bollard_band_{i}", (x, y, 0.78), 0.075, 0.12, CAUTION)


def piece_tree(root, spec, collection):
    import random

    rng = random.Random(int(spec.get("seed") or 1))
    height = float(spec.get("height") or 4.5)
    foliage = rgba(spec.get("color"), FOLIAGE)
    kit_cylinder(root, collection, "trunk", (0, 0, height * 0.25), 0.13, height * 0.5, TRUNK)
    for i in range(4):
        radius = rng.uniform(0.7, 1.1) * height / 4.5
        offset = (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), height * 0.62 + i * height * 0.09)
        tint = tuple(min(1.0, v * rng.uniform(0.85, 1.15)) for v in foliage[:3]) + (1.0,)
        kit_part(root, collection, f"foliage_{i}", tint, lambda r=radius, o=offset: bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=o))


def piece_street_lamp(root, spec, collection):
    height = float(spec.get("height") or 4.6)
    arm = float(spec.get("arm") or 1.1)
    kit_cylinder(root, collection, "pole", (0, 0, height / 2), 0.06, height, DARK)
    kit_tube(root, collection, "arm", (0, 0, height - 0.1), (0, -arm, height + 0.15), 0.045, DARK)
    head = kit_box(root, collection, "head", (0, -arm, height + 0.1), (0.22, 0.55, 0.12), MARKING)
    if spec.get("lit"):
        mat = grey_material(f"IVS {root.name} lit head", MARKING).copy()
        bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes else None
        if bsdf:
            socket = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
            if socket:
                socket.default_value = MARKING
            bsdf.inputs["Emission Strength"].default_value = 2.0
        head.data.materials.clear()
        head.data.materials.append(mat)


def piece_overpass(root, spec, collection):
    length = float(spec.get("length") or 30)
    width = float(spec.get("width") or 8)
    height = float(spec.get("height") or 6)
    kit_box(root, collection, "deck", (0, 0, height), (width, length, 0.7), CONCRETE)
    for side, sign in (("left", -1), ("right", 1)):
        kit_box(root, collection, f"rail_{side}", (sign * (width / 2 - 0.15), 0, height + 0.75), (0.15, length, 0.8), CONCRETE)
    pillars = max(2, int(length / 9))
    for i in range(pillars):
        y = -length / 2 + (i + 0.5) * length / pillars
        kit_box(root, collection, f"pillar_{i}", (0, y, height / 2), (1.3, 1.1, height), CONCRETE)


def piece_table(root, spec, collection):
    width = float(spec.get("width") or 1.6)
    depth = float(spec.get("depth") or 0.9)
    color = rgba(spec.get("color"), DARK)
    kit_box(root, collection, "top", (0, 0, 0.76), (width, depth, 0.08), color)
    for x in (-width / 2 + 0.12, width / 2 - 0.12):
        for y in (-depth / 2 + 0.12, depth / 2 - 0.12):
            kit_box(root, collection, f"leg_{x}_{y}", (x, y, 0.36), (0.08, 0.08, 0.72), color)


def piece_chair(root, spec, collection):
    color = rgba(spec.get("color"), DARK)
    kit_box(root, collection, "seat", (0, 0, 0.46), (0.45, 0.45, 0.07), color)
    kit_box(root, collection, "back", (0, 0.20, 0.82), (0.45, 0.06, 0.45), color)
    for x in (-0.18, 0.18):
        for y in (-0.18, 0.18):
            kit_box(root, collection, f"leg_{x}_{y}", (x, y, 0.22), (0.06, 0.06, 0.44), color)


SET_PIECES = {
    "bus-shelter": piece_bus_shelter,
    "bench": piece_bench,
    "building": piece_building,
    "road": piece_road,
    "tree": piece_tree,
    "street-lamp": piece_street_lamp,
    "overpass": piece_overpass,
    "table": piece_table,
    "chair": piece_chair,
}


def compose_setpiece(spec, collection):
    kind = str(spec.get("kind") or "").lower()
    builder = SET_PIECES.get(kind)
    if not builder:
        raise ValueError(f"Unknown set piece kind {kind!r}; kinds: {', '.join(sorted(SET_PIECES))}")
    root = kit_root(spec, kind, collection)
    builder(root, spec, collection)
    return kit_finish(root, spec)


def wheel(root, collection, obj_name, location, radius, width, color=DARK):
    return kit_cylinder(root, collection, obj_name, location, radius, width, color, rotation=(0, math.radians(90), 0), vertices=14)


def vehicle_bus(root, spec, collection):
    color = rgba(spec.get("color"), (0.62, 0.63, 0.66, 1.0))
    kit_box(root, collection, "body", (0, 0, 1.55), (2.4, 8.0, 2.3), color)
    kit_box(root, collection, "windows", (0, 0.3, 2.15), (2.44, 6.6, 0.75), GLASS)
    kit_box(root, collection, "windshield", (0, -3.95, 1.95), (2.2, 0.12, 1.1), GLASS)
    kit_box(root, collection, "sign", (0, -4.02, 2.75), (1.4, 0.06, 0.3), CAUTION)
    for i, (x, y) in enumerate([(-1.05, -2.7), (1.05, -2.7), (-1.05, 2.7), (1.05, 2.7)]):
        wheel(root, collection, f"wheel_{i}", (x, y, 0.45), 0.45, 0.3)


def vehicle_car(root, spec, collection):
    color = rgba(spec.get("color"), (0.55, 0.57, 0.62, 1.0))
    kit_box(root, collection, "body", (0, 0, 0.62), (1.8, 4.2, 0.62), color)
    kit_box(root, collection, "cabin", (0, 0.25, 1.18), (1.6, 2.1, 0.55), GLASS)
    for i, (x, y) in enumerate([(-0.82, -1.35), (0.82, -1.35), (-0.82, 1.35), (0.82, 1.35)]):
        wheel(root, collection, f"wheel_{i}", (x, y, 0.32), 0.32, 0.22)


def vehicle_auto_rickshaw(root, spec, collection):
    body = rgba(spec.get("color"), (0.20, 0.42, 0.28, 1.0))
    canopy = rgba(spec.get("canopyColor"), CAUTION)
    kit_box(root, collection, "body", (0, 0.15, 0.72), (1.3, 2.2, 0.85), body)
    kit_box(root, collection, "canopy", (0, 0.35, 1.45), (1.35, 1.9, 0.75), canopy)
    kit_box(root, collection, "windshield", (0, -0.92, 1.35), (1.1, 0.08, 0.7), GLASS)
    kit_tube(root, collection, "handlebar", (-0.35, -0.75, 1.0), (0.35, -0.75, 1.0), 0.03, DARK)
    wheel(root, collection, "wheel_front", (0, -0.95, 0.26), 0.26, 0.12)
    for side, x in (("L", -0.62), ("R", 0.62)):
        wheel(root, collection, f"wheel_{side}", (x, 0.75, 0.26), 0.26, 0.12)


def vehicle_bike(root, spec, collection, motor=False):
    color = rgba(spec.get("color"), (0.36, 0.38, 0.42, 1.0))
    radius = 0.34 if not motor else 0.32
    thick = 0.035 if not motor else 0.09
    for name, y in (("front", 0.58), ("rear", -0.55)):
        kit_part(root, collection, f"wheel_{name}", DARK, lambda y=y: bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=thick, major_segments=16, minor_segments=6, location=(0, y, radius), rotation=(0, math.radians(90), 0)))
    bb, seat_top, head_top = (0, -0.05, 0.42), (0, -0.32, 0.95), (0, 0.40, 0.98)
    kit_tube(root, collection, "frame_down", bb, head_top, 0.03, color)
    kit_tube(root, collection, "frame_top", seat_top, head_top, 0.03, color)
    kit_tube(root, collection, "frame_seat", bb, seat_top, 0.03, color)
    kit_tube(root, collection, "fork", head_top, (0, 0.58, radius), 0.025, color)
    kit_tube(root, collection, "chainstay", bb, (0, -0.55, radius), 0.025, color)
    kit_tube(root, collection, "handlebar", (-0.24, 0.40, 1.05), (0.24, 0.40, 1.05), 0.025, DARK)
    kit_tube(root, collection, "stem", head_top, (0, 0.40, 1.05), 0.025, DARK)
    kit_box(root, collection, "saddle", (0, -0.34, 1.0), (0.12, 0.28, 0.06), DARK)
    if motor:
        kit_box(root, collection, "tank", (0, 0.12, 0.88), (0.26, 0.5, 0.24), color)
        kit_box(root, collection, "engine", (0, -0.05, 0.5), (0.3, 0.45, 0.3), DARK)
        kit_box(root, collection, "seat", (0, -0.38, 0.95), (0.24, 0.6, 0.1), DARK)


VEHICLES = {
    "bus": vehicle_bus,
    "car": vehicle_car,
    "auto-rickshaw": vehicle_auto_rickshaw,
    "bike": lambda root, spec, collection: vehicle_bike(root, spec, collection, motor=False),
    "motorbike": lambda root, spec, collection: vehicle_bike(root, spec, collection, motor=True),
}


def compose_vehicle(spec, collection):
    """A parametric vehicle assembly (forward is +Y), parked where the spec places it. Static:
    keyframes in the spec are never animated."""
    kind = str(spec.get("kind") or "").lower()
    builder = VEHICLES.get(kind)
    if not builder:
        raise ValueError(f"Unknown vehicle kind {kind!r}; kinds: {', '.join(sorted(VEHICLES))}")
    root = kit_root(spec, kind, collection)
    builder(root, spec, collection)
    return kit_finish(root, spec)


def attach_prop(root, prop, collection):
    """A small carried prop on a mannequin: backpack, shoulder bag, carried box, phone or cup.
    Back/worn props ride the root; held props ride the right forearm so they follow the hand."""
    kind = str((prop or {}).get("kind") or "backpack").lower()
    color = rgba(prop.get("color"), DARK)
    forearm = next((child for child in root.children_recursive if child.name.endswith("_forearm_R")), None)

    def prop_part(obj_name, add, parent, local, scale=None):
        add()
        obj = bpy.context.active_object
        obj.name = f"{root.name}_prop_{obj_name}"
        move_to_collection(obj, collection)
        obj.data.materials.append(grey_material(f"IVS {root.name} prop {kind}", color))
        obj.color = color
        obj.parent = parent
        obj.location = local
        if scale:
            obj.scale = scale
        return obj

    if kind == "backpack":
        prop_part("backpack", lambda: bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)), root, (0, -0.22, 1.22), (0.30, 0.16, 0.42))
        prop_part("backpack_roll", lambda: bpy.ops.mesh.primitive_cylinder_add(radius=0.07, depth=0.3, vertices=10, location=(0, 0, 0), rotation=(0, math.radians(90), 0)), root, (0, -0.22, 1.48))
    elif kind == "bag" and forearm:
        prop_part("bag", lambda: bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)), forearm, (0, 0, -0.36), (0.26, 0.12, 0.24))
    elif kind == "box":
        prop_part("box", lambda: bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)), root, (0, 0.32, 1.05), (0.36, 0.28, 0.24))
    elif kind == "phone" and forearm:
        prop_part("phone", lambda: bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)), forearm, (0, 0.02, -0.33), (0.045, 0.09, 0.012))
    elif kind == "cup" and forearm:
        prop_part("cup", lambda: bpy.ops.mesh.primitive_cylinder_add(radius=0.045, depth=0.11, vertices=10, location=(0, 0, 0)), forearm, (0, 0.02, -0.36))
    else:
        log(f"WARN unknown or unusable prop kind: {kind}")


# Joint angles per pose, degrees. X swings a limb forward (+) or back (-) around its joint; the arm's
# resting outward tilt is kept so poses never snap the arms to the body. Facing is +Y.
POSE_JOINTS = {
    "stand": {},
    "sit": {"leg_L": 85, "leg_R": 85, "shin_L": -85, "shin_R": -85, "arm_L": 22, "arm_R": 22, "forearm_L": 30, "forearm_R": 30},
    "walk": {"arm_L": -25, "arm_R": 25, "forearm_L": 12, "forearm_R": 12, "leg_L": 22, "leg_R": -22, "shin_L": -8, "shin_R": -25},
    "run": {"arm_L": -50, "arm_R": 50, "forearm_L": 60, "forearm_R": 60, "leg_L": 40, "leg_R": -40, "shin_L": -20, "shin_R": -70},
    "point": {"arm_R": 90, "forearm_R": 5},
    "carry": {"arm_L": 55, "arm_R": 55, "forearm_L": 40, "forearm_R": 40},
    "crouch": {"leg_L": 95, "leg_R": 95, "shin_L": -115, "shin_R": -115, "arm_L": 25, "arm_R": 25},
    "turn-away": {},
}
# Sitting and crouching drop the whole figure so the pelvis meets the seat, not the air.
POSE_DROP = {"sit": 0.44, "crouch": 0.38}


def pose_placeholder(root, pose, facing=None):
    """Set the figure's one static pose: values are assigned, never keyframed."""
    pose = str(pose or "stand").lower()
    joints = POSE_JOINTS.get(pose, {})
    for part_name in ("arm_L", "arm_R", "forearm_L", "forearm_R", "leg_L", "leg_R", "shin_L", "shin_R"):
        obj = next((child for child in root.children_recursive if child.name.endswith(f"_{part_name}")), None)
        if not obj:
            continue
        sign = -1 if part_name.endswith("_L") else 1
        tilt = math.radians(sign * 10) if part_name.startswith("arm_") else 0
        obj.rotation_euler = (math.radians(joints.get(part_name, 0)), tilt, 0)
    drop = POSE_DROP.get(pose, 0.0)
    if drop:
        root.location = (root.location.x, root.location.y, max(0.0, root.location.z - drop))
    if facing is not None or pose == "turn-away":
        degrees = float(facing or 0) + (180 if pose == "turn-away" else 0)
        root.rotation_euler = (0, 0, math.radians(-degrees))


def scene3d_dir():
    """The bundled characters/poses. Bundles run a copy of this script, so its own folder is only one
    candidate: the launcher passes IVS_SCENE3D_DIR; a source checkout keeps them beside blender/."""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.environ.get("IVS_SCENE3D_DIR"),
        os.path.normpath(os.path.join(here, "..", "characters", "scene3d")),
        os.path.join(here, "scene3d"),
    ]
    for candidate in candidates:
        if candidate and os.path.exists(os.path.join(candidate, "manifest.json")):
            return candidate
    return candidates[0] or candidates[1]


def resolve_character_model(model):
    """A .glb path, or a built-in Scene3D character name/id (woman, man, child, youth — bundled from
    Topview 3D Builder's assets, CC BY 4.0)."""
    if os.path.exists(model):
        return model
    want = str(model).strip().lower()
    want = {"woman": "female", "boy": "youth", "girl": "child", "kid": "child"}.get(want, want)
    try:
        with open(os.path.join(scene3d_dir(), "manifest.json"), encoding="utf-8") as fh:
            manifest = json.load(fh)
        for asset in manifest.get("assets") or []:
            if asset.get("kind") != "character":
                continue
            if want in (str(asset.get("id") or "").lower(), str(asset.get("name") or "").lower()):
                file = os.path.join(scene3d_dir(), "characters", os.path.basename(asset.get("file") or f"{asset['id']}.glb"))
                if os.path.exists(file):
                    return file
    except (OSError, ValueError):
        pass
    raise ValueError(f"Character model not found: {model} (a .glb path, or a built-in: woman, man, child, youth)")


def apply_pose3d(arm, pose_id):
    """A built-in pose (Scene3D built-in assets © Topview, CC BY 4.0) frozen onto the rig. The library
    quaternions are WORLD-space deltas sampled in glTF's Y-up world: desired world = D * rest world,
    parents before children, then each bone's basis = rest_local^-1 @ local. F conjugates the delta
    into Blender's Z-up armature space. The hips offset lowers the whole model."""
    file = os.path.join(scene3d_dir(), "poses", f"a3d_pose_{pose_id}.json")
    if not os.path.exists(file):
        log(f"WARN no built-in pose named {pose_id}")
        return
    with open(file, encoding="utf-8") as fh:
        data = json.load(fh)

    def key(name):
        return "".join(ch for ch in str(name).lower() if ch.isalnum())

    quats = {key(name): q for name, q in (data.get("bones") or {}).items()}
    convert = Quaternion((math.sqrt(0.5), math.sqrt(0.5), 0, 0))  # +90 deg about X: glTF Y-up -> Blender Z-up
    rest_world = {bone.name: bone.matrix_local.to_quaternion() for bone in arm.data.bones}
    deltas = {}
    for pb in arm.pose.bones:
        q = quats.get(key(pb.name))
        if q:
            delta = Quaternion((float(q[3]), float(q[0]), float(q[1]), float(q[2])))
            deltas[pb.name] = convert @ delta @ convert.inverted()
    if not deltas:
        log(f"WARN pose {pose_id} matched no bones on {arm.name}")
        return

    def depth(bone):
        d = 0
        while bone.parent:
            bone = bone.parent
            d += 1
        return d

    identity = Quaternion()
    new_world = {}
    for bone in sorted(arm.data.bones, key=depth):
        parent = bone.parent
        parent_world = new_world[parent.name] if parent else identity
        rest_local = (rest_world[parent.name].inverted() @ rest_world[bone.name]) if parent else rest_world[bone.name]
        world = (deltas[bone.name] @ rest_world[bone.name]) if bone.name in deltas else (parent_world @ rest_local)
        new_world[bone.name] = world
        local = parent_world.inverted() @ world if parent else world
        pb = arm.pose.bones[bone.name]
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = rest_local.inverted() @ local
    hips = data.get("hips")
    if hips:
        arm.location = arm.location + Vector((float(hips[0]), -float(hips[2]), float(hips[1])))


def import_model_placeholder(spec, root, collection):
    """A rigged character model (e.g. a Mesh2Motion GLB export) as the placeholder's body: imported,
    scaled to the spec height, feet grounded at the root. When spec.clip names one of the model's
    animations, the pose is sampled from the middle of that clip and frozen — the scene never animates.
    clay flattens every material to the role color so the figure reads as previz, not final cast."""
    model = resolve_character_model(str(spec["model"]))
    objects_before = set(bpy.data.objects)
    actions_before = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=model)
    imported = [obj for obj in bpy.data.objects if obj not in objects_before]
    imported_actions = [action for action in bpy.data.actions if action not in actions_before]
    for obj in imported:
        move_to_collection(obj, collection)
    armatures = [obj for obj in imported if obj.type == "ARMATURE"]
    if armatures:
        # exported scenes often drag along the author's cube, light and camera: with a rig present,
        # keep only the rig and what it deforms
        def rigged(obj):
            return any(m.type == "ARMATURE" for m in getattr(obj, "modifiers", [])) or obj.parent in armatures

        for obj in list(imported):
            if obj.type in ("CAMERA", "LIGHT") or (obj.type == "MESH" and not rigged(obj)):
                imported.remove(obj)
                bpy.data.objects.remove(obj, do_unlink=True)
    clip_name = str(spec.get("clip") or "")
    if clip_name and armatures:
        arm = armatures[0]
        action = next((a for a in imported_actions if a.name == clip_name or a.name.split(".")[0] == clip_name), None)
        if action is None:
            log(f"WARN clip {clip_name} is not in {os.path.basename(model)}; keeping the rest pose")
        else:
            if not arm.animation_data:
                arm.animation_data_create()
            arm.animation_data.action = action
            try:
                if getattr(action, "slots", None):
                    arm.animation_data.action_slot = action.slots[0]
            except (AttributeError, TypeError):
                pass
            first, last = action.frame_range
            bpy.context.scene.frame_set(int((first + last) / 2))
            bpy.context.view_layer.update()
            frozen = {pb.name: pb.matrix_basis.copy() for pb in arm.pose.bones}
            arm.animation_data_clear()
            for pb in arm.pose.bones:
                if pb.name in frozen:
                    pb.matrix_basis = frozen[pb.name]
    if spec.get("pose3d") and armatures:
        apply_pose3d(armatures[0], str(spec["pose3d"]))
    for arm in armatures:
        if arm.animation_data:
            arm.animation_data_clear()
    for action in imported_actions:
        bpy.data.actions.remove(action)
    if spec.get("clay"):
        color = rgba(spec.get("color"), ROLE_COLORS.get(spec.get("role"), GREY))
        for obj in imported:
            if obj.type != "MESH":
                continue
            obj.data.materials.clear()
            obj.data.materials.append(grey_material(f"IVS {root.name} clay", color))
            obj.color = color
    tops = [obj for obj in imported if obj.parent is None or obj.parent not in imported]
    for obj in tops:
        obj.parent = root
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if meshes:
        corners = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
        min_z = min(point.z for point in corners)
        height = max(0.01, max(point.z for point in corners) - min_z)
        factor = float(spec.get("height") or 1.8) / height
        root.scale = (factor, factor, factor)
        for obj in tops:
            obj.location.z -= min_z
    root["ivs_model"] = model
    return root


def compose_placeholder(spec, collection):
    """A static figure: one spot, one facing, one pose for the whole scene. paths and later pose
    changes in the spec are ignored by design — previz scenes never animate characters."""
    name = str(spec.get("name") or "Extra")
    if spec.get("model"):
        root = bpy.data.objects.new(f"P_{name}", None)
        root.empty_display_type = "PLAIN_AXES"
        root.empty_display_size = 0.3
        root["ivs_placeholder"] = True
        root["ivs_role"] = spec.get("role") or "legacy"
        collection.objects.link(root)
        import_model_placeholder(spec, root, collection)
        root.location = tuple(float(v) for v in (spec.get("location") or [0, 0, 0]))
        root.rotation_euler = (0, 0, math.radians(-float(spec.get("facing") or 0)))
        if spec.get("fromFrame") is not None or spec.get("toFrame") is not None:
            visible_only(root, int(spec.get("fromFrame") or 1), int(spec.get("toFrame") or 1000000))
        return root
    root = add_mannequin(name, collection, role=spec.get("role"), color=spec.get("color"), height=spec.get("height") or 1.8, label=spec.get("label") is not False)
    location = tuple(float(v) for v in (spec.get("location") or [0, 0, 0]))
    root.location = location
    root.rotation_euler = (0, 0, math.radians(-float(spec.get("facing") or 0)))
    for prop in spec.get("props") or []:
        attach_prop(root, prop, collection)
    first = (spec.get("poses") or [{}])[0] or {}
    facing = first.get("facing")
    pose_placeholder(root, first.get("pose") or spec.get("pose"), facing)
    if spec.get("fromFrame") is not None or spec.get("toFrame") is not None:
        visible_only(root, int(spec.get("fromFrame") or 1), int(spec.get("toFrame") or 1000000))
    return root


def compose_camera(spec, collection):
    """A static camera: one position, one look-at, one lens for its whole shot. Keyframes in the spec
    are not animated — only the first one (or location/lookAt) sets the framing."""
    name = str(spec.get("name") or "ComposeCam")
    data = bpy.data.cameras.new(name)
    data.lens = float(spec.get("lens") or 35)
    cam = bpy.data.objects.new(name, data)
    collection.objects.link(cam)
    aim = bpy.data.objects.new(f"{name}_aim", None)
    aim.empty_display_size = 0.2
    collection.objects.link(aim)
    con = cam.constraints.new("TRACK_TO")
    con.target = aim
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"
    keyframes = spec.get("keyframes") or []
    first = keyframes[0] if keyframes else {}
    cam.location = tuple(float(v) for v in (first.get("location") or spec.get("location") or [0, -5, 2]))
    aim.location = tuple(float(v) for v in (first.get("lookAt") or spec.get("lookAt") or [0, 0, 1]))
    if first.get("lens") is not None:
        data.lens = float(first["lens"])
    focus_name = spec.get("focusObject")
    focus = bpy.data.objects.get(focus_name) or bpy.data.objects.get(f"P_{focus_name}") if focus_name else None
    # Depth of field is the cinematic default: focused on the named subject, else the look-at target.
    data.dof.use_dof = spec.get("dof") is not False
    data.dof.focus_object = focus or aim
    data.dof.focus_distance = float(spec.get("focusDistance") or 5)
    data.dof.aperture_fstop = float(spec.get("fStop") or 4.0)
    cam["ivs_compose"] = True
    for target, source in (("ivs_shot_id", "shotId"), ("ivs_beat_id", "beatId"), ("ivs_label", "label")):
        cam[target] = str(spec.get(source) or "")
    cam["ivs_frame_start"] = int(spec.get("startFrame") or 0)
    cam["ivs_frame_end"] = int(spec.get("endFrame") or 0)
    cam["ivs_design_index"] = int(spec.get("index") or 0)
    return cam


def compose_camera_for(cameras, shot, beat, label, used):
    shot_id = str(shot.get("id") or "")
    beat_id = str(beat.get("id") or "")
    candidates = [cam for cam in cameras if cam.name not in used]
    cam = next((cam for cam in candidates if cam.get("ivs_beat_id") and cam.get("ivs_beat_id") == beat_id), None)
    cam = cam or next((cam for cam in candidates if cam.get("ivs_label") and cam.get("ivs_label") == label), None)
    cam = cam or next((cam for cam in candidates if cam.get("ivs_shot_id") and cam.get("ivs_shot_id") == shot_id), None)
    cam = cam or next((cam for cam in candidates if not cam.get("ivs_shot_id") and not cam.get("ivs_label") and not cam.get("ivs_beat_id")), None)
    if cam:
        used.add(cam.name)
        cam["ivs_shot_id"] = shot_id
        cam["ivs_label"] = label
        cam["ivs_beat_id"] = beat_id
        cam["ivs_frame_start"] = beat["start"]
        cam["ivs_frame_end"] = beat["end"]
    return cam


def build_compose(scene_data, compose, collection, set_parts=True):
    """Interpret the agent's JSON design literally; no keyword-based set decisions.
    set_parts=False (a saved environment is linked): only the world's light, the placeholders and the
    cameras build — the set itself comes from the linked environment."""
    created = []
    env = dict(compose.get("environment") or {})
    preset = str(env.get("timeOfDay") or "").upper()
    if preset == "NIGHT":
        env = {"skyColor": [0.025, 0.035, 0.08, 1], "skyStrength": 0.18, "sunEnergy": 0.25, "sunColor": [0.45, 0.58, 1.0], **env}
    elif preset == "GOLDEN":
        env = {"skyColor": [0.65, 0.36, 0.18, 1], "skyStrength": 0.65, "sunEnergy": 2.2, "sunRotation": [72, 0, 35], "sunColor": [1.0, 0.58, 0.28], **env}
    if env.get("ground") is not False and set_parts:
        ground = compose_shape({"name": "Ground", "shape": "plane", "scale": [float(env.get("groundSize") or 60)] * 3, "color": env.get("groundColor") or [0.50, 0.50, 0.52, 1]}, collection)
        created.append(ground)
    world = bpy.context.scene.world or bpy.data.worlds.new("IVS_World")
    bpy.context.scene.world = world
    world.use_nodes = True
    sky = rgba(env.get("skyColor"), (0.52, 0.63, 0.76, 1.0))
    world.color = sky[:3]
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = sky
        bg.inputs["Strength"].default_value = float(env.get("skyStrength") or 0.7)
    if env.get("sun") is not False:
        sun_data = bpy.data.lights.new("Sun", "SUN")
        sun_data.energy = float(env.get("sunEnergy") or 3.0)
        sun_color = env.get("sunColor") or (temperature_color(env["sunTemperature"]) if env.get("sunTemperature") else (1, 1, 1))
        sun_data.color = rgba(sun_color, (1, 1, 1, 1))[:3]
        sun = bpy.data.objects.new("Sun", sun_data)
        sun.rotation_euler = tuple(math.radians(float(v)) for v in (env.get("sunRotation") or [50, 0, 30]))
        collection.objects.link(sun)
        created.append(sun)
    if env.get("fogDensity"):
        world.mist_settings.use_mist = True
        world.mist_settings.intensity = min(1.0, float(env["fogDensity"]))
    for spec in (compose.get("objects") or []) if set_parts else []:
        created.append(compose_shape(spec, collection))
    for spec in (compose.get("curves") or []) if set_parts else []:
        created.append(compose_curve(spec, collection))
    for spec in (compose.get("terrains") or []) if set_parts else []:
        created.append(compose_terrain(spec, collection))
    for spec in (compose.get("scatters") or []) if set_parts else []:
        created.extend(compose_scatter(spec, collection))
    for spec in (compose.get("setPieces") or []) if set_parts else []:
        created.append(compose_setpiece(spec, collection))
    for spec in (compose.get("vehicles") or []) if set_parts else []:
        created.append(compose_vehicle(spec, collection))
    if CHARACTERS_ON:
        for spec in compose.get("placeholders") or []:
            created.append(compose_placeholder(spec, collection))
    cameras = [] if ENVIRONMENT_ONLY else [compose_camera({**spec, "index": i}, collection) for i, spec in enumerate(compose.get("cameras") or [])]
    return created, cameras


def add_compose_strips(scene, compose):
    if not compose:
        return
    editor = scene.sequence_editor_create()
    strips = getattr(editor, "strips", None)
    if strips is None:
        strips = editor.sequences
    any_sound = False
    for item in compose.get("audio") or []:
        file = item.get("file")
        if not file or not os.path.exists(file):
            log(f"WARN compose audio is missing: {file}")
            continue
        start = int(item.get("startFrame") or 1)
        end = max(start + 1, int(item.get("endFrame") or start + 1))
        strip = strips.new_sound(str(item.get("name") or item.get("kind") or "Audio"), file, int(item.get("channel") or 5), start)
        strip.frame_final_end = end
        strip.volume = float(item.get("volume") or 1)
        try:
            strip.frame_offset_start = int(item.get("trimIn") or 0)
            strip.frame_offset_end = int(item.get("trimOut") or 0)
            strip.fade_in_duration = float(item.get("fadeIn") or 0)
            strip.fade_out_duration = float(item.get("fadeOut") or 0)
        except (AttributeError, TypeError):
            pass
        strip["ivs_audio_kind"] = item.get("kind") or "sfx"
        any_sound = True
    for item in compose.get("textStrips") or []:
        start = int(item.get("startFrame") or 1)
        end = max(start + 1, int(item.get("endFrame") or start + 1))
        strip = strips.new_effect(str(item.get("name") or "Direction"), "TEXT", int(item.get("channel") or 6), start, length=end - start)
        strip.text = str(item.get("text") or "")
        if hasattr(strip, "font_size"):
            strip.font_size = int(item.get("fontSize") or 24)
        if hasattr(strip, "align_x"):
            strip.align_x = "CENTER"
        try:
            strip.location = (float(item.get("x") or 0.5), float(item.get("y") or 0.08))
        except (AttributeError, TypeError):
            pass
    if any_sound:
        scene.render.ffmpeg.audio_codec = "AAC"


def add_set_dressing(film, scene_data, collection):
    """A deterministic, editable location blockout inferred from the film's location and action notes."""
    import random

    text = scene_text(film, scene_data).lower()
    seed = stable_hash(f"{film.get('id')}|{scene_data.get('id') or scene_data.get('heading') or 'scene'}")
    created = add_common_dressing(film, scene_data, collection, seed)
    if not any(word in text for word in ("forest", "pine", "woods", "trees")):
        return created
    rng = random.Random(seed)
    bark = (0.2, 0.12, 0.07, 1.0)
    needles = (0.09, 0.22, 0.12, 1.0)
    fern = (0.16, 0.34, 0.12, 1.0)

    def finish(obj, name, color):
        obj.name = name
        move_to_collection(obj, collection)
        obj.data.materials.append(grey_material(f"IVS {name.rsplit('_', 1)[0]}", color))
        obj.color = color
        created.append(obj)
        return obj

    positions = [(rng.uniform(-7, 7), rng.uniform(2.3, 7.5)) for _ in range(16)]
    positions += [((-1 if i % 2 else 1) * rng.uniform(3.2, 6.5), rng.uniform(-1.5, 2.0)) for i in range(8)]
    for i, (x, y) in enumerate(positions):
        height = rng.uniform(4.5, 7.0)
        radius = rng.uniform(0.16, 0.3)
        bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=radius * 1.25, radius2=radius * 0.75, depth=height, location=(x, y, height / 2))
        finish(bpy.context.active_object, f"Pine_trunk_{i:02d}", bark)
        for tier, scale in ((0, 1.0), (1, 0.72)):
            bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=1.25 * scale, radius2=0.0, depth=2.2 * scale, location=(x, y, height - 1.15 + tier * 0.8))
            finish(bpy.context.active_object, f"Pine_canopy_{i:02d}_{tier}", needles)
    for i in range(24):
        x, y = rng.uniform(-5.5, 5.5), rng.uniform(-0.5, 5.5)
        if abs(x) < 1.2 and y < 1.5:
            x += 2.0 if x >= 0 else -2.0
        bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=0.3, radius2=0.04, depth=0.45, location=(x, y, 0.23))
        finish(bpy.context.active_object, f"Fern_{i:02d}", fern)
    if "log" in text:
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.23, depth=2.6, location=(0.8, 0, 0.24), rotation=(math.radians(90), 0, 0))
        finish(bpy.context.active_object, "Fallen_log", bark)
    return created


def add_butterfly(label, shot, collection, start, end):
    """A small story-critical prop when the action calls for a butterfly. Static, like everything else."""
    root = bpy.data.objects.new(f"Butterfly_{label}", None)
    root.empty_display_size = 0.12
    collection.objects.link(root)
    blue = (0.08, 0.32, 0.8, 1.0)
    for side, x in (("L", -0.07), ("R", 0.07)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.1, location=(x, 0, 0))
        wing = bpy.context.active_object
        wing.name = f"Butterfly_{label}_wing_{side}"
        wing.scale = (1.0, 0.45, 0.12)
        wing.parent = root
        wing.data.materials.append(grey_material("IVS Butterfly blue", blue))
        wing.color = blue
        move_to_collection(wing, collection)
    root.location = (1.3, 0.2, 1.7)
    visible_only(root, start, end)
    return root


def add_label(text, collection, start, end):
    curve = bpy.data.curves.new("IVS_Label", "FONT")
    curve.body = text
    curve.size = 0.45
    curve.align_x = "CENTER"
    obj = bpy.data.objects.new("IVS_Label", curve)
    obj.location = (0, 3.2, 2.4)
    obj.rotation_euler = (math.radians(90), 0, 0)  # stand up, facing the camera side (-Y)
    curve.materials.append(grey_material("IVS Dark", DARK))
    obj.color = DARK
    collection.objects.link(obj)
    visible_only(obj, start, end)  # only while its shot plays
    return obj


def aim_point(stage):
    people = (stage or {}).get("people") or []
    if not people:
        return Vector((0, 0, 0))
    x = sum(float(p.get("x") or 0) for p in people) / len(people)
    y = sum(float(p.get("y") or 0) for p in people) / len(people)
    return Vector((x, y, 0))


def key(obj, frame, location=None, rotation=None):
    if location is not None:
        obj.location = location
        obj.keyframe_insert("location", frame=frame)
    if rotation is not None:
        obj.rotation_euler = rotation
        obj.keyframe_insert("rotation_euler", frame=frame)


def animate_person(root, person, shot, start, end, movement=True):
    """Static staging: the figure stands at its mark for the whole shot. Written movement and
    action gestures are never animated — the scene stays a still blocking."""
    x, y = float(person.get("x") or 0), float(person.get("y") or 0)
    root.location = (x, y, 0)
    root.rotation_euler = (0, 0, math.radians(-float(person.get("facing") or 0)))


def visible_only(obj, start, end):
    """All shots share one timeline: hide this object (and its children) outside its shot's frames."""
    for target in [obj, *obj.children_recursive]:
        for attr in ("hide_render", "hide_viewport"):
            setattr(target, attr, True)
            target.keyframe_insert(attr, frame=max(0, start - 1))
            setattr(target, attr, False)
            target.keyframe_insert(attr, frame=start)
            setattr(target, attr, True)
            target.keyframe_insert(attr, frame=end + 1)


def build_camera(name, cam_spec, stage, collection, start, end):
    spec = cam_spec or {}
    data = bpy.data.cameras.new(name)
    data.lens = LENS_MM.get(spec.get("lens"), LENS_MM["normal"])
    cam = bpy.data.objects.new(name, data)
    collection.objects.link(cam)
    height = HEIGHTS.get(spec.get("height"), HEIGHTS["eye"])
    aim_z = AIM_Z.get(spec.get("height"), AIM_Z["eye"])
    target = aim_point(stage)
    pos = Vector((float(spec.get("x") or 0), float(spec.get("y") or -3.5), height))
    cam.location = pos

    aim = bpy.data.objects.new(f"{name}_aim", None)
    aim.empty_display_size = 0.2
    aim.location = (target.x, target.y, aim_z)
    collection.objects.link(aim)
    con = cam.constraints.new("TRACK_TO")
    con.target = aim
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"
    data.dof.use_dof = True
    data.dof.focus_object = aim
    data.dof.aperture_fstop = 5.6

    cam.location = pos  # static framing: camera moves are never animated in previz
    return cam


def camera_from_text(text):
    """Useful previz camera directions from the shot's written camera note."""
    note = str(text or "").lower()
    if "close-up" in note or "close up" in note:
        lens, distance = "close", -3.2
    elif "medium" in note:
        lens, distance = "medium", -4.0
    elif "wide" in note or "establishing" in note:
        lens, distance = "wide", -6.5
    elif "full shot" in note:
        lens, distance = "normal", -5.2
    else:
        lens, distance = "normal", -4.2
    if "handheld" in note:
        move = "handheld"
    elif "push" in note:
        move = "push"
    elif "pull" in note or "dolly out" in note:
        move = "pull"
    elif "track" in note or "lateral" in note or "follow" in note:
        move = "track-left" if "left" in note and "right" not in note else "track-right"
    elif "arc" in note or "orbit" in note:
        move = "arc-left" if "left" in note else "arc-right"
    elif "pan" in note:
        move = "pan-left" if "left" in note else "pan-right"
    else:
        move = "static"
    height = "low" if "low angle" in note or "low-angle" in note else "high" if "high angle" in note or "overhead" in note else "eye"
    return {"x": 0, "y": distance, "facing": 0, "lens": lens, "move": move, "height": height}


CAMERA_VARIANTS = [
    {"x": 0.0, "y": -3.4, "facing": 0, "lens": "wide", "move": "static", "height": "eye"},
    {"x": -1.2, "y": -4.6, "facing": 0, "lens": "normal", "move": "push", "height": "eye"},
    {"x": 1.6, "y": -5.4, "facing": 0, "lens": "normal", "move": "static", "height": "low"},
    {"x": -2.2, "y": -3.1, "facing": 0, "lens": "close", "move": "static", "height": "eye"},
    {"x": 0.9, "y": -6.2, "facing": 0, "lens": "wide", "move": "arc-left", "height": "high"},
    {"x": 0.0, "y": -4.0, "facing": 0, "lens": "medium", "move": "track-right", "height": "eye"},
]


def fallback_stage(shot, film, seed=0):
    """No numeric staging board: preserve the written blocking and camera; otherwise vary the previz by shot."""
    names = shot.get("characters") or [m.get("as") for m in (film.get("cast") or []) if m.get("as")]
    names = [n for n in names if n][:4]
    staging = str(shot.get("staging") or "").lower()
    action = str(shot.get("action") or "").lower()
    moving_right = any(phrase in staging for phrase in ("moves toward screen-right", "moves from center-frame toward screen-right", "walks toward screen-right")) or "moving right" in action or "follows" in action
    spread = 1.0 + (seed % 4) * 0.3
    base_x = ((seed >> 3) % 5 - 2) * 0.5
    people = []
    for i, name in enumerate(names):
        offset = (i - (len(names) - 1) / 2) * 1.4 * spread
        x = (-1.7 if "screen-left" in staging else base_x) + offset if moving_right else base_x + offset
        to = {"x": 1.7 + offset, "y": 0.0} if moving_right else None
        facing_right = moving_right or ("facing screen-right" in staging and not ("arms" in action and ("open" in action or "spread" in action)))
        facing = 90 if facing_right else 180
        if "turns away" in action or "back to the camera" in action:
            facing = 0
        elif "in profile" in action or "side profile" in action:
            facing = 90
        people.append({"name": name, "x": x, "y": 0.0, "facing": facing, "to": to})
    note = str(shot.get("camera") or "").strip()
    camera = camera_from_text(note) if note else dict(CAMERA_VARIANTS[seed % len(CAMERA_VARIANTS)])
    return {"people": people, "camera": camera}


def configure_render(scene, aspect):
    w, h = SIZES.get(aspect, SIZES["16:9"])
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.fps = FPS
    scene.render.engine = "BLENDER_WORKBENCH"
    # the working scene's VSE holds reference strips only (dialogue, direction text). Rendering must show
    # the 3D previz, not the sequencer — otherwise a manual render in Blender comes out as text on black.
    # (The IVS Storyboard Reference scene keeps the sequencer on: its strips ARE the picture.)
    scene.render.use_sequencer = False
    try:
        scene.view_settings.view_transform = "Standard"  # AgX/Filmic wash the clay colors out to pastel
    except (AttributeError, TypeError):
        pass
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "OBJECT"
    scene.display.shading.show_cavity = True
    scene.display.shading.cavity_type = "WORLD"
    try:
        scene.display.shading.show_shadows = True
    except (AttributeError, TypeError):
        pass
    # Blender 5.x: video is a media type (FFMPEG is then implicit); 4.x: FFMPEG is the file format
    try:
        scene.render.image_settings.media_type = "VIDEO"
    except (AttributeError, TypeError):
        scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "HIGH"
    scene.render.ffmpeg.audio_codec = "NONE"


def cycles_fallback(scene):
    """Workbench needs an OpenGL context, which a truly headless Linux box lacks. Cycles on the CPU
    always renders; 16 samples of flat grey geometry is still quick, and the look stays greybox."""
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    if not scene.world:
        scene.world = bpy.data.worlds.new("IVS_World")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.55, 0.55, 0.58, 1.0)
        bg.inputs["Strength"].default_value = 0.7
    log("WARN no OpenGL context for Workbench — rendering with Cycles (CPU) instead")


def render_with_fallback(scene, **kwargs):
    """Render with Workbench; when it has no OpenGL context, fall back to CPU Cycles and retry.
    Both keep the greybox look."""
    while True:
        try:
            bpy.ops.render.render(**kwargs)
            return
        except Exception as err:
            if scene.render.engine == "BLENDER_WORKBENCH":
                log(f"WARN Workbench render failed ({err})")
                cycles_fallback(scene)
            else:
                raise


def add_beat_references(shot, label, collection, beats):
    """The shot's Story Builder 3D-previz beat images as a row of image empties behind the stage — the
    reference the set and blocking are matched against. Never the old shot sketch. Empties never render."""
    placed = 0
    for k, beat in enumerate(beats or []):
        image = beat.get("image")
        if not (image and os.path.exists(image)):
            continue
        try:
            img = bpy.data.images.load(image, check_existing=True)
        except Exception:
            continue
        empty = bpy.data.objects.new(f"BeatRef_{label}_{k + 1}", None)
        empty.empty_display_type = "IMAGE"
        empty.data = img
        empty.empty_display_size = 1.4
        empty.location = (-12.0 + ((index_slot(label) + k) % 10) * 2.8, 7.0, 1.7 + (index_slot(label) + k) // 10 * 1.8)
        empty["ivs_shot_id"] = shot.get("id") or ""
        empty["ivs_beat_id"] = beat.get("beatId") or ""
        empty["ivs_label"] = label
        empty["ivs_beat_frames"] = f"{beat.get('fromFrame')}-{beat.get('toFrame')}"
        collection.objects.link(empty)
        placed += 1
    return placed


def index_slot(label):
    """A stable small integer per shot label, so reference rows don't overlap between shots."""
    try:
        return int(str(label).split(".")[0]) * 3
    except (ValueError, IndexError):
        return 0


def add_prompt_block(shot, label, cam):
    """The shot's prompt (and action/line as custom properties) on its camera and in a text block,
    so everything the shot needs is right there in Blender."""
    cam["ivs_shot_id"] = shot.get("id") or ""
    cam["ivs_label"] = label
    cam["ivs_action"] = shot.get("action") or ""
    cam["ivs_staging"] = shot.get("staging") or ""
    cam["ivs_camera_note"] = shot.get("camera") or ""
    cam["ivs_line"] = shot.get("line") or ""
    cam["ivs_animator_notes"] = shot.get("animatorNotes") or ""
    cam["ivs_seconds"] = seconds_of(shot)
    cam["ivs_ends"] = shot.get("ends") or ""
    cam["ivs_intent"] = json.dumps(shot.get("intent") or {}, ensure_ascii=False)
    text = bpy.data.texts.new(f"Prompt_{label.replace('.', '_')}")
    notes = [
        f"SHOT {label}",
        f"Shot ID: {shot.get('id') or ''}",
        f"Action: {shot.get('action') or ''}",
        f"Blocking: {shot.get('staging') or ''}",
        f"Camera: {shot.get('camera') or ''}",
        f"Ends / handoff: {shot.get('ends') or ''}",
        f"Dialogue: {shot.get('speaker') or ''}: {shot.get('line') or ''}",
        f"Animator instructions: {shot.get('animatorNotes') or ''}",
        f"Intent: {json.dumps(shot.get('intent') or {}, ensure_ascii=False)}",
        f"Beats: {json.dumps(shot.get('beats') or [], ensure_ascii=False)}",
        "",
        "H3 PROMPT",
        shot.get("prompt") or "",
    ]
    text.write("\n".join(notes))
    cam["ivs_prompt_text"] = text.name


def add_script_block(film):
    lines = [str(film.get("name") or "Film"), ""]
    for i, sc in enumerate(film.get("scenes") or []):
        lines.append(sc.get("heading") or f"SCENE {i + 1}")
        if sc.get("animatorNotes"):
            lines.append(f"  Scene instructions: {sc['animatorNotes']}")
        for j, shot in enumerate(sc.get("shots") or []):
            label = f"{sc.get('sceneNumber') or i + 1}.{shot.get('shotNumber') or j + 1}"
            lines.append(f"  {label} ({seconds_of(shot):.0f}s) {shot.get('action') or ''}")
            if shot.get("staging"):
                lines.append(f"      Blocking: {shot['staging']}")
            if shot.get("camera"):
                lines.append(f"      Camera: {shot['camera']}")
            if shot.get("line"):
                lines.append(f"      {shot.get('speaker') or ''}: {shot['line']}")
            if shot.get("animatorNotes"):
                lines.append(f"      Animator instructions: {shot['animatorNotes']}")
        lines.append("")
    text = bpy.data.texts.new("SCRIPT")
    text.write("\n".join(lines))


def take_path(shot):
    """The take that would play in the cut: the finished take, else the picked (or first) preview."""
    state = shot.get("state") or {}
    final = (state.get("final") or {}).get("path")
    if final:
        return final
    candidates = [c for c in (state.get("candidates") or []) if c.get("path")]
    picked = state.get("picked")
    chosen = next((c for c in candidates if c.get("n") == picked), candidates[0] if candidates else None)
    return chosen.get("path") if chosen else None


def add_sound_and_takes(scene, shots):
    """The VSE: each shot's voice line as a sound strip at its frames (scrubbing plays the dialogue in
    sync; renders carry it — the audio codec is switched to AAC when any strip exists), written dialogue
    and scene/shot/animator direction as text strips, and the shot's current take as a MUTED movie strip
    (reference only: unmute to compare against the new set; muted, it never touches the render)."""
    editor = None
    any_sound = False

    def strips():
        nonlocal editor
        if editor is None:
            editor = scene.sequence_editor_create()
        strips_api = getattr(editor, "strips", None)
        return strips_api if strips_api is not None else editor.sequences

    def text_strip(name, text, channel, entry, y):
        strip = strips().new_effect(name, "TEXT", channel, entry["start"], length=entry["end"] - entry["start"] + 1)
        strip.text = text
        if hasattr(strip, "font_size"):
            strip.font_size = 32 if channel == 3 else 24
        if hasattr(strip, "align_x"):
            strip.align_x = "CENTER"
        if hasattr(strip, "color"):
            strip.color = (1.0, 1.0, 1.0, 1.0) if channel == 3 else (1.0, 0.85, 0.4, 1.0)
        if hasattr(strip, "use_custom_color"):
            strip.use_custom_color = True
        try:
            strip.location = (0.5, y)
        except (AttributeError, TypeError):
            pass
        strip["ivs_shot_id"] = entry["shot"].get("id") or ""
        return strip

    def audio_strip(entry, audio):
        nonlocal any_sound
        try:
            strip = strips().new_sound(f"{'Line' if audio['kind'] == 'dialogue' else audio['kind']}_{entry['label']}", audio["file"], 1, audio["start"])
            if hasattr(strip, "frame_final_end"):
                strip.frame_final_end = audio["end"] + 1
            strip.volume = audio.get("volume") or 1.0
            if hasattr(strip, "fade_in_duration"):
                strip.fade_in_duration = audio.get("fadeIn") or 0
            if hasattr(strip, "fade_out_duration"):
                strip.fade_out_duration = audio.get("fadeOut") or 0
            strip["ivs_shot_id"] = entry["shot"].get("id") or ""
            strip["ivs_audio_kind"] = audio["kind"]
            any_sound = True
        except Exception as exc:
            log(f"WARN {audio['kind']} audio {entry['label']} could not be loaded: {exc}")

    for entry in shots:
        shot = entry["shot"]
        for audio in audio_entries(shot, entry["start"]):
            audio_strip(entry, audio)
        take = take_path(shot)
        if take and os.path.exists(take):
            try:
                strip = strips().new_movie(f"Take_{entry['label']}", take, 2, entry["start"])
                strip.mute = True
                strip["ivs_shot_id"] = shot.get("id") or ""
            except Exception as exc:
                log(f"WARN take {entry['label']} could not be loaded; saving the scene without it: {exc}")
        line = str(shot.get("line") or "").strip()
        if line:
            speaker = str(shot.get("speaker") or "").strip()
            strip = text_strip(f"Dialogue_{entry['label']}", f"{speaker}: {line}" if speaker else line, 3, entry, 0.12)
            strip["ivs_dialogue"] = line
        direction = [f"{entry.get('sceneHeading') or 'Scene'} · Shot {entry['label']}"]
        if shot.get("action"):
            direction.append(f"Action: {shot['action']}")
        if shot.get("camera"):
            direction.append(f"Camera: {shot['camera']}")
        if shot.get("staging"):
            direction.append(f"Blocking: {shot['staging']}")
        if entry.get("sceneAnimatorNotes"):
            direction.append(f"Scene instructions: {entry['sceneAnimatorNotes']}")
        if shot.get("animatorNotes"):
            direction.append(f"Animator: {shot['animatorNotes']}")
        strip = text_strip(f"Direction_{entry['label']}", "\n".join(direction), 4, entry, 0.88)
        strip["ivs_animator_notes"] = shot.get("animatorNotes") or ""
    if any_sound:
        scene.render.ffmpeg.audio_codec = "AAC"


def add_storyboard_reference(bundle, shots=None):
    """Approved beat images, audio and cameras in their own reference-only VSE scene."""
    manifest_path = os.path.join(bundle, "storyboard.json")
    if not os.path.exists(manifest_path):
        return None
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    entries = {entry["shot"].get("id"): entry for entry in (shots or [])}
    if entries:
        manifest["shots"] = [shot for shot in manifest.get("shots") or [] if shot.get("shotId") in entries]
        for shot in manifest["shots"]:
            entry = entries[shot["shotId"]]
            shot["startFrame"] = entry["start"] - 1
            shot["endFrame"] = entry["end"]
            for beat in shot.get("beats") or []:
                matching = next((item for item in entry.get("beats") or [] if item.get("id") == beat.get("beatId")), None)
                if matching:
                    beat["fromFrame"] = matching["start"] - 1
                    beat["toFrame"] = matching["end"]
    scene = bpy.data.scenes.new("IVS Storyboard Reference")
    scene["ivs_reference_only"] = True
    scene["ivs_storyboard_revision"] = manifest.get("storyboardRevision") or 1
    scene["ivs_story_revision"] = manifest.get("sourceStoryRevision") or 1
    scene.render.fps = int(manifest.get("fps") or FPS)
    scene.render.fps_base = float(manifest.get("fpsBase") or 1)
    scene.frame_start = 1
    editor = scene.sequence_editor_create()
    strips = getattr(editor, "strips", None)
    if strips is None:
        strips = editor.sequences
    notes = ["IV STUDIO STORYBOARD — REFERENCE ONLY, NOT FINAL FRAMES", ""]
    last = 1
    any_sound = False
    for shot in manifest.get("shots") or []:
        entry = entries.get(shot.get("shotId"))
        start = int(shot.get("startFrame") or 0) + 1
        marker = scene.timeline_markers.new(f"Shot {shot.get('shotId')}", frame=start)
        if entry:
            marker.camera = entry["camera"]
            scene["ivs_scene_id"] = entry["shot"].get("sceneId") or entry["shot"].get("scene_id") or ""
            for audio in audio_entries(entry["shot"], entry["start"]):
                try:
                    strip = strips.new_sound(f"Reference_{audio['kind']}_{entry['label']}", audio["file"], 2, audio["start"] + 1)
                    if hasattr(strip, "frame_final_end"):
                        strip.frame_final_end = audio["end"] + 1
                    strip.volume = audio.get("volume") or 1.0
                    strip["ivs_shot_id"] = entry["shot"].get("id") or ""
                    any_sound = True
                except Exception as exc:
                    log(f"WARN reference audio could not be loaded: {exc}")
        for beat in shot.get("beats") or []:
            start = int(beat.get("fromFrame") or 0) + 1
            end = int(beat.get("toFrame") or 0) + 1
            beat_id = beat.get("beatId") or "beat"
            marker = scene.timeline_markers.new(str(beat_id), frame=start)
            if entry and entry.get("beats"):
                matching = next((item for item in entry["beats"] if item.get("id") == beat_id), None)
                if matching and matching.get("camera"):
                    marker.camera = matching["camera"]
            image = beat.get("image")
            if image:
                path = os.path.abspath(os.path.join(bundle, image))
                if not path.startswith(os.path.abspath(bundle) + os.sep) or not os.path.isfile(path):
                    log(f"WARN storyboard image is missing or outside the bundle: {image}")
                else:
                    draft = " · DRAFT" if beat.get("status") == "draft" else ""
                    strip = strips.new_image(f"{shot.get('shotId')} · {beat_id}{draft}", path, 1, start)
                    strip.frame_final_end = end
                    strip["ivs_beat_id"] = beat_id
                    strip["ivs_scene_id"] = shot.get("sceneId") or ""
                    strip["ivs_shot_id"] = shot.get("shotId") or ""
                    strip["ivs_storyboard_revision"] = manifest.get("storyboardRevision") or 1
                    strip["ivs_story_revision"] = manifest.get("sourceStoryRevision") or 1
                    strip["ivs_image_revision"] = beat.get("imageRevision") or 1
                    strip["ivs_source_fingerprint"] = beat.get("sourceFingerprint") or ""
                    strip["ivs_image_sha256"] = beat.get("sha256") or ""
                    strip["ivs_prompt_text"] = beat.get("prompt") or ""
                    strip["ivs_secondary_motion"] = json.dumps(beat.get("secondaryMotion") or {}, ensure_ascii=False)
            notes.extend([f"{shot.get('shotId')} / {beat_id} ({start}-{end - 1})", str(beat.get("action") or ""), str(beat.get("camera") or ""), f"Secondary motion: {json.dumps(beat.get('secondaryMotion') or {}, ensure_ascii=False)}", f"Status: {beat.get('status')}", ""])
            last = max(last, end - 1)
    scene.frame_end = max(1, last)
    if shots:
        scene.camera = shots[0]["camera"]
    if any_sound:
        scene.render.ffmpeg.audio_codec = "AAC"
    text = bpy.data.texts.new("ANIMATOR_NOTES")
    text.write("\n".join(notes))
    log(f"STORYBOARD {len(manifest.get('shots') or [])} shots -> IVS Storyboard Reference")
    return scene


def add_act_markers(scene, film, shots):
    """A timeline marker where each act begins (acts group the film's scenes; the shot list is in order)."""
    acts = film.get("acts") or []
    if not acts:
        return
    titles = {a.get("id"): a.get("title") or "Act" for a in acts}
    by_label = {}
    for i, sc in enumerate(film.get("scenes") or []):
        number = sc.get("sceneNumber") or i + 1
        for j, shot in enumerate(sc.get("shots") or []):
            by_label[f"{number}.{shot.get('shotNumber') or j + 1}"] = sc.get("actId")
    seen = None
    for entry in shots:
        act_id = by_label.get(entry["label"])
        if act_id and act_id != seen and act_id in titles:
            marker = scene.timeline_markers.new(titles[act_id], frame=entry["start"])
            try:
                marker.color = 1  # stand out from the shot markers, where the version allows it
            except Exception:
                pass
            seen = act_id


def build(film, bundle=None, only=None):
    """Build the fixed executor's interpretation of a scene's JSON design, or the legacy story blockout."""
    global FPS, CHARACTERS_ON, ENVIRONMENT_ONLY, ENVIRONMENT_LINKED
    scene = bpy.context.scene
    scene.name = str(film.get("name") or "Film")[:60]
    scene["ivs_bundle"] = bundle or ""
    scene["ivs_film_id"] = film.get("id") or ""
    # bundle flags: characters off builds without people; environmentOnly builds just the set (a reusable
    # environment); an environment.blend in the bundle is linked instead of rebuilding the set
    meta = {}
    if bundle:
        try:
            with open(os.path.join(bundle, "bundle.json"), encoding="utf-8") as fh:
                meta = json.load(fh)
        except Exception:
            meta = {}
    CHARACTERS_ON = meta.get("characters", True) is not False
    ENVIRONMENT_ONLY = bool(meta.get("environmentOnly"))
    if ENVIRONMENT_ONLY:
        CHARACTERS_ON = False
        log("ENVIRONMENT build — the set only, no people, cameras or beats")
    elif not CHARACTERS_ON:
        log("CHARACTERS off — building the scene without mannequins or placeholders")
    ENVIRONMENT_LINKED = False
    env_blend = os.path.join(bundle, "environment.blend") if bundle else None
    if env_blend and os.path.isfile(env_blend) and not ENVIRONMENT_ONLY:
        try:
            with bpy.data.libraries.load(env_blend, link=True) as (data_from, data_to):
                data_to.collections = list(data_from.collections)
            for col in data_to.collections:
                if col is not None:
                    scene.collection.children.link(col)
            ENVIRONMENT_LINKED = True
            log("ENVIRONMENT linked from environment.blend — the set is not rebuilt")
        except Exception as exc:
            log(f"WARN environment.blend could not be linked: {exc}")
    # the Story Builder 3D-previz beat images per shot: the only visual reference placed in the scene
    # (never the old shot sketches)
    board_refs = {}
    board_path = os.path.join(bundle, "storyboard.json") if bundle else None
    if board_path and os.path.exists(board_path):
        try:
            with open(board_path, encoding="utf-8") as fh:
                board = json.load(fh)
            for shot_entry in board.get("shots") or []:
                refs = []
                for beat in shot_entry.get("beats") or []:
                    image = beat.get("image")
                    if not image:
                        continue
                    p = os.path.abspath(os.path.join(bundle, image))
                    if p.startswith(os.path.abspath(bundle) + os.sep) and os.path.isfile(p):
                        refs.append({"image": p, "beatId": beat.get("beatId"), "fromFrame": beat.get("fromFrame"), "toFrame": beat.get("toFrame")})
                if refs:
                    board_refs[shot_entry.get("shotId")] = refs
        except Exception as exc:
            log(f"WARN storyboard.json could not be read for beat references: {exc}")
    only_compose = (only or {}).get("compose") or (only or {}).get("instructions")
    FPS = int((only_compose or {}).get("fps") or film.get("fps") or 24)
    configure_render(scene, (only_compose or {}).get("aspect") or film.get("aspect") or "16:9")
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    collection = bpy.data.collections.new("IVS_Environment" if ENVIRONMENT_ONLY else "IVS_Previz")
    scene.collection.children.link(collection)
    environment_scenes = [only] if only is not None else film.get("scenes") or []
    legacy_environments = [data for data in environment_scenes if not (data.get("compose") or data.get("instructions"))]
    if legacy_environments and not ENVIRONMENT_LINKED:
        add_ground(collection, " ".join(scene_text(film, data) for data in legacy_environments))

    shots = []
    cursor = 1
    index = 0
    scenes = film.get("scenes") or []
    for i, scene_data in enumerate(scenes):
        if only is not None and scene_data is not only:
            continue
        number = scene_data.get("sceneNumber") or i + 1
        heading = scene_data.get("heading") or f"Scene {number}"
        log(f"BUILD scene {number} {heading}")
        scene_start = cursor
        compose = scene_data.get("compose") or scene_data.get("instructions")
        if compose:
            dressing, designed_cameras = build_compose(scene_data, compose, collection, set_parts=not ENVIRONMENT_LINKED)
        else:
            dressing, designed_cameras = ([] if ENVIRONMENT_LINKED else add_set_dressing(film, scene_data, collection)), []
        used_cameras = set()
        for j, shot in enumerate([] if ENVIRONMENT_ONLY else (scene_data.get("shots") or [])):
            frames = max(1, int(round(seconds_of(shot) * FPS)))
            start, end = cursor, cursor + frames - 1
            label = f"{number}.{shot.get('shotNumber') or j + 1}"
            shot_collection = bpy.data.collections.new(f"Shot_{label}")
            shot_collection["ivs_shot_id"] = shot.get("id") or ""
            shot_collection["ivs_label"] = label
            collection.children.link(shot_collection)
            stage = shot.get("stage") if (shot.get("stage") or {}).get("camera") else fallback_stage(shot, film, stable_hash(shot.get("id") or label))
            base_spec = dict(stage.get("camera") or {})
            cameras = []
            for beat in shot_beats(shot, start):
                spec = dict(base_spec)
                if beat.get("camera"):
                    override = camera_from_text(beat["camera"])
                    for key_name in ("lens", "move", "height"):
                        spec[key_name] = override[key_name]
                camera_name = f"Cam_{label}" if len(shot_beats(shot, start)) == 1 else f"Cam_{label}_B{len(cameras) + 1}"
                cam = compose_camera_for(designed_cameras, shot, beat, label, used_cameras) if compose else None
                if cam and compose:
                    move_to_collection(cam, shot_collection)
                    aim = bpy.data.objects.get(f"{cam.name}_aim")
                    if aim:
                        move_to_collection(aim, shot_collection)
                cam = cam or build_camera(camera_name, spec, stage, shot_collection, beat["start"], beat["end"])
                cam["ivs_frame_start"] = beat["start"]
                cam["ivs_frame_end"] = beat["end"]
                cam["ivs_beat_id"] = beat.get("id") or ""
                cameras.append({**beat, "cameraNote": beat.get("camera") or shot.get("camera") or "", "camera": cam})
            cam = cameras[0]["camera"]
            add_prompt_block(shot, label, cam)
            add_beat_references(shot, label, shot_collection, board_refs.get(shot.get("id")))
            marker = scene.timeline_markers.new(f"Shot {label}", frame=start)
            marker.camera = cam
            for beat in cameras[1:]:
                beat_marker = scene.timeline_markers.new(str(beat.get("id") or "Beat"), frame=beat["start"])
                beat_marker.camera = beat["camera"]
            people = []
            if not compose and CHARACTERS_ON:
                for person in (stage.get("people") or [])[:4]:
                    root = add_mannequin(str(person.get("name") or "person"), shot_collection)
                    animate_person(root, person, shot, start, end)
                    for beat in cameras[1:]:
                        animate_person(root, person, {**shot, "action": beat.get("action") or shot.get("action") or ""}, beat["start"], beat["end"], movement=False)
                    visible_only(root, start, end)
                    people.append(str(person.get("name") or "person"))
            elif compose:
                people = [str(person.get("name")) for person in compose.get("placeholders") or []] if CHARACTERS_ON else []
            if "butterfly" in f"{shot.get('action') or ''} {shot.get('staging') or ''}".lower():
                add_butterfly(label, shot, shot_collection, start, end)
            add_label(label, shot_collection, start, end)
            shots.append({"shot": shot, "label": label, "camera": cam, "start": start, "end": end, "people": people, "stage": stage, "beats": cameras, "sceneId": scene_data.get("id") or "", "sceneHeading": heading, "sceneAnimatorNotes": scene_data.get("animatorNotes") or ""})
            cursor = end + 2
            index += 1
        for obj in dressing:
            visible_only(obj, scene_start, max(scene_start, cursor - 2))
    scene.frame_start = 1
    scene.frame_end = max(1, cursor - 2)
    if only is not None:
        scene["ivs_revision"] = int(only.get("previzRevision") or 1)
        scene["ivs_previous_blend"] = only.get("previousBlend") or ""
        scene["ivs_previous_user_edited"] = bool(only.get("previousUserEdited"))
        scene_guide(film, only, scene, shots)
        scene_brief(film, only, scene, shots, only_compose)
    production_notes(film)
    if shots:
        scene.camera = shots[0]["camera"]
    return scene, shots


def slate_timecode(frame, fps):
    total = max(0, int(frame) - 1)
    seconds, number = divmod(total, int(fps or 24))
    hours, remainder = divmod(seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}:{number:02d}"


def slate_frame_change(scene, depsgraph=None):
    frame = scene.frame_current
    for obj in scene.objects:
        if not obj.get("ivs_timecode_slate"):
            continue
        obj.hide_render = obj.parent != scene.camera or not (int(obj.get("ivs_slate_start") or 1) <= frame <= int(obj.get("ivs_slate_end") or 1))
        width = obj.parent.data.sensor_width / max(1.0, obj.parent.data.lens)
        height = width * scene.render.resolution_y / max(1, scene.render.resolution_x)
        obj.location = (-0.46 * width, -0.43 * height, -1)
        obj.data.size = 0.045 * height
        obj.data.body = f"{obj.get('ivs_slate_label') or ''}  |  {slate_timecode(frame, scene.render.fps)}"


def install_slates(scene, shots):
    objects = []
    for entry in shots:
        beats = entry.get("beats") or [{"camera": entry["camera"], "start": entry["start"], "end": entry["end"]}]
        for beat in beats:
            cam = beat["camera"]
            data = bpy.data.curves.new(f"Slate_{entry['label']}", "FONT")
            data.size = 0.026
            data.align_x = "LEFT"
            label = f"{entry.get('sceneHeading') or 'Scene'} · {entry['label']}"[:58]
            data.body = label
            obj = bpy.data.objects.new(f"Slate_{entry['label']}_{beat['start']}", data)
            obj.parent = cam
            obj.location = (-0.47, -0.245, -1)
            obj.rotation_euler = (0, 0, 0)
            color = (1.0, 0.86, 0.42, 1.0)
            data.materials.append(grey_material("IVS Slate", color))
            obj.color = color
            mat = data.materials[0]
            bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes else None
            if bsdf:
                socket = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
                if socket:
                    socket.default_value = color
                strength = bsdf.inputs.get("Emission Strength")
                if strength:
                    strength.default_value = 2.0
            for attr in ("visible_shadow", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter"):
                if hasattr(obj, attr):
                    setattr(obj, attr, False)
            obj["ivs_timecode_slate"] = True
            obj["ivs_slate_label"] = label
            obj["ivs_slate_start"] = beat["start"]
            obj["ivs_slate_end"] = beat["end"]
            obj.hide_render = True
            scene.collection.objects.link(obj)
            objects.append(obj)
    bpy.app.handlers.frame_change_pre.append(slate_frame_change)
    slate_frame_change(scene)
    return objects


def remove_slates(scene, objects):
    try:
        bpy.app.handlers.frame_change_pre.remove(slate_frame_change)
    except ValueError:
        pass
    for obj in objects:
        bpy.data.objects.remove(obj, do_unlink=True)


def render_shots(bundle, scene, shots, manifest, film=None):
    out_dir = os.path.join(bundle, "out")
    os.makedirs(out_dir, exist_ok=True)
    total = len(shots)
    use_sequencer = scene.render.use_sequencer
    scene.render.use_sequencer = False  # the working scene renders the 3D previz; the VSE is reference only
    slates = install_slates(scene, shots)
    for i, entry in enumerate(shots):
        scene.camera = entry["camera"]
        scene.frame_start = entry["start"]
        scene.frame_end = entry["end"]
        name = f"shot_{entry['label'].replace('.', '_')}"
        scene.render.filepath = os.path.join(out_dir, f"{name}.mp4")
        log(f"SHOT {i + 1}/{total} {entry['label']} ({entry['end'] - entry['start'] + 1} frames)")
        render_with_fallback(scene, animation=True)
        path = scene.render.filepath
        if not os.path.exists(path):  # Blender adds the extension itself when it's missing
            found = [f for f in os.listdir(out_dir) if f.startswith(name) and f.endswith(".mp4")]
            path = os.path.join(out_dir, found[0]) if found else None
        if not path:
            log(f"WARN {entry['label']}: no mp4 came out")
            continue
        shot = entry["shot"]
        spec = entry["stage"].get("camera") or {}
        manifest["shots"].append({
            "id": shot.get("id") or None,
            "scene": entry["sceneHeading"],
            "label": entry["label"],
            "file": os.path.basename(path),
            "seconds": seconds_of(shot),
            "frames": entry["end"] - entry["start"] + 1,
            "camera": {"lens": spec.get("lens") or "normal", "move": spec.get("move") or "static", "height": spec.get("height") or "eye"},
            "people": entry["people"],
            "action": (shot.get("action") or "")[:160],
            "prompt": (shot.get("prompt") or "")[:200],
        })
    remove_slates(scene, slates)
    scene.render.use_sequencer = use_sequencer


def render_scene_previz(bundle, scene, shots, manifest, number, film=None):
    """One continuous color-only scene movie in addition to the exact per-shot guidance clips."""
    if not shots:
        return None
    out_dir = os.path.join(bundle, "out")
    os.makedirs(out_dir, exist_ok=True)
    scene.frame_start = min(entry["start"] for entry in shots)
    scene.frame_end = max(entry["end"] for entry in shots)
    scene.camera = shots[0]["camera"]
    scene.render.use_sequencer = False
    slates = install_slates(scene, shots)
    scene.render.filepath = os.path.join(out_dir, f"previz_scene_{number:02d}.mp4")
    log(f"SCENE_RENDER {number} ({scene.frame_end - scene.frame_start + 1} frames)")
    render_with_fallback(scene, animation=True)
    remove_slates(scene, slates)
    path = scene.render.filepath
    if os.path.exists(path):
        manifest.setdefault("scenePreviz", []).append({"scene": number, "file": os.path.basename(path), "frameStart": scene.frame_start, "frameEnd": scene.frame_end})
        return path
    return None


def render_proof(scene, shots, out_dir, number):
    if not shots:
        return None
    os.makedirs(out_dir, exist_ok=True)
    first = min(entry["start"] for entry in shots)
    last = max(entry["end"] for entry in shots)
    middle = first + (last - first) // 2
    frames = [("start", first), ("middle", middle), ("end", last)]
    scene.render.resolution_x = 480
    scene.render.resolution_y = 270
    use_sequencer = scene.render.use_sequencer
    scene.render.use_sequencer = False
    slates = install_slates(scene, shots)
    try:
        scene.render.image_settings.media_type = "IMAGE"
    except (AttributeError, TypeError):
        scene.render.image_settings.file_format = "PNG"
    primary = None
    for label, frame in frames:
        suffix = "" if label == "start" else f"_{label}"
        path = os.path.join(out_dir, f"preview_scene_{number:02d}{suffix}.png")
        scene.frame_start = frame
        scene.frame_end = frame
        scene.frame_set(frame)
        for marker in sorted(scene.timeline_markers, key=lambda item: item.frame):
            if marker.camera and marker.frame <= frame:
                scene.camera = marker.camera
        scene.render.filepath = path
        try:
            render_with_fallback(scene, write_still=True)
            if os.path.exists(path):
                primary = primary or path
                log(f"PROOF {path}")
        except Exception as err:
            log(f"WARN {label} preview could not be rendered: {err}")
    remove_slates(scene, slates)
    scene.render.use_sequencer = use_sequencer
    return primary


def wipe_scene(scene):
    """Everything the last build made, so the next scene file starts clean (split mode)."""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for m in list(scene.timeline_markers):
        scene.timeline_markers.remove(m)
    try:
        scene.sequence_editor_clear()
    except Exception:
        pass
    for t in list(bpy.data.texts):
        bpy.data.texts.remove(t)
    for img in list(bpy.data.images):
        try:
            bpy.data.images.remove(img)
        except Exception:
            pass
    for col in list(bpy.data.collections):
        try:
            bpy.data.collections.remove(col)
        except Exception:
            pass


def safe_file(text, fallback="scene"):
    out = "".join(c if c.isalnum() or c in "._-" else "_" for c in str(text or "")).strip("_")
    return out[:40] or fallback


def save_blend(scene, path):
    scene.frame_set(scene.frame_start)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.region_3d.view_perspective = "CAMERA"
                space.shading.type = "SOLID"
                space.shading.color_type = "MATERIAL"
    preferences = bpy.context.preferences.filepaths
    save_version = preferences.save_version
    preferences.save_version = 0
    try:
        # Media already travels beside the .blend in the portable bundle. Packing takes would copy every
        # movie into every scene file, making large exports slow, huge and prone to failure.
        bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
        bpy.ops.file.make_paths_relative()
        bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
    finally:
        preferences.save_version = save_version


def main():
    bundle, gui, split = argv()
    if not bundle:
        return
    film = load_bundle(bundle)

    # media paths in the bundle's film.json are relative (media/...): make them absolute for Blender
    def absolutize(value):
        if isinstance(value, str) and value.startswith("media/"):
            full = os.path.join(bundle, value)
            return full if os.path.exists(full) else None
        return value

    for sc in film.get("scenes") or []:
        compose = sc.get("compose") or sc.get("instructions") or {}
        for audio in compose.get("audio") or []:
            audio["file"] = absolutize(audio.get("file"))
        for sh in sc.get("shots") or []:
            sh["sketch"] = absolutize(sh.get("sketch"))
            voice = sh.get("voiceLine") or {}
            voice["file"] = absolutize(voice.get("file"))
            state = sh.get("state") or {}
            if state.get("final"):
                state["final"]["path"] = absolutize(state["final"].get("path"))
            for c in state.get("candidates") or []:
                c["path"] = absolutize(c.get("path"))
    if not (film.get("scenes") or []):
        msg = "The bundle's film.json has no scenes."
        if bpy.app.background:
            raise SystemExit(msg)
        print("IVS:", msg)
        return
    if not bpy.app.background and len(bpy.context.scene.objects) > 0:
        # the Scripting workspace: build beside the open scene, never over it (an empty scene — like the
        # one the link add-on just made — is built in place)
        bpy.ops.scene.new(type="EMPTY")

    if split:
        # one .blend per scene in scenes/, each a manageable file: its own timeline from frame 1, its
        # shots' cameras, sketches, prompts, sound and takes. Headless also renders each scene's shots.
        scenes_dir = os.path.join(bundle, "scenes")
        os.makedirs(scenes_dir, exist_ok=True)
        out_dir = os.path.join(bundle, "out")
        os.makedirs(out_dir, exist_ok=True)
        scene = bpy.context.scene
        manifest = {"app": "iv-studio", "film": {"id": film.get("id"), "name": film.get("name")}, "fps": FPS, "shots": []}
        scenes = film.get("scenes") or []
        shots = []
        for i, scene_data in enumerate(scenes):
            number = scene_data.get("sceneNumber") or i + 1
            heading = scene_data.get("heading") or f"Scene {number}"
            log(f"BUILD scene file {i + 1}/{len(scenes)} {heading}")
            reference = None
            try:
                wipe_scene(scene)
                _, shots = build(film, bundle, only=scene_data)
                scene.name = f"{number:02d} {heading}"[:60]
                add_script_block({**film, "scenes": [scene_data]})
                add_sound_and_takes(scene, shots)
                add_compose_strips(scene, scene_data.get("compose") or scene_data.get("instructions"))
                add_act_markers(scene, film, shots)
                for entry in shots:
                    entry["sceneHeading"] = heading
                revision = int(scene_data.get("previzRevision") or 1)
                suffix = f"_v{revision}" if revision > 1 else ""
                path = os.path.join(scenes_dir, f"Scene_{number:02d}_{safe_file(heading)}{suffix}.blend")
                scene.render.filepath = os.path.join(out_dir, f"previz_scene_{number:02d}.mp4")
                reference = add_storyboard_reference(bundle, shots)
                save_blend(scene, path)
                if gui:
                    render_proof(scene, shots, out_dir, number)
                log(f"WROTE {path}")
                if not gui:
                    render_shots(bundle, scene, shots, manifest, film)
                    render_scene_previz(bundle, scene, shots, manifest, number, film)
            except Exception as exc:
                log(f"ERROR scene file {number} could not be written: {exc}")
                traceback.print_exc()
            finally:
                if reference is not None:
                    bpy.data.scenes.remove(reference)
        add_storyboard_reference(bundle, shots)
        if gui:
            log(f"GUI ready: {len(scenes)} scene files in {scenes_dir} — open one and work on it.")
            return
        with open(os.path.join(out_dir, "previz.json"), "w", encoding="utf-8") as fh:
            json.dump(manifest, fh, indent=1, ensure_ascii=False)
        log(f"DONE {len(manifest['shots'])} shots -> {out_dir}")
        return

    scene, shots = build(film, bundle)
    add_script_block(film)
    add_sound_and_takes(scene, shots)
    for scene_data in film.get("scenes") or []:
        add_compose_strips(scene, scene_data.get("compose") or scene_data.get("instructions"))
    add_act_markers(scene, film, shots)
    headings = {}
    cursor = 0
    for i, sc in enumerate(film.get("scenes") or []):
        for _ in sc.get("shots") or []:
            headings[shots[cursor]["label"]] = sc.get("heading") or f"Scene {i + 1}"
            cursor += 1
    for entry in shots:
        entry["sceneHeading"] = headings.get(entry["label"])
    add_storyboard_reference(bundle, shots)
    if gui:
        out_dir = os.path.join(bundle, "out")
        os.makedirs(out_dir, exist_ok=True)
        scene.render.filepath = os.path.join(out_dir, "previz.mp4")
        log(f"GUI ready: the film is one timeline, shot cameras on the markers. Render (Ctrl+F12) writes {scene.render.filepath}")
        return
    manifest = {"app": "iv-studio", "film": {"id": film.get("id"), "name": film.get("name")}, "fps": FPS, "shots": []}
    render_shots(bundle, scene, shots, manifest, film)
    out_dir = os.path.join(bundle, "out")
    with open(os.path.join(out_dir, "previz.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=1, ensure_ascii=False)
    log(f"DONE {len(manifest['shots'])} shots -> {out_dir}")


main()
