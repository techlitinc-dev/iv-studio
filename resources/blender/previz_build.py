# Techlit Studio -> Blender: build a greybox previz from an export bundle and
# render it. Runs inside Blender:
#   blender -b --factory-startup --python previz_build.py -- <bundleDir>
#   blender --python previz_build.py -- <bundleDir> --gui
#
# Everything is built into ONE scene (the startup scene, so no context tricks
# are needed in background mode): every shot of the film on the timeline one
# after another, a camera per shot (bound to timeline markers, so the GUI plays
# it like a cut), grey mannequins walking their staging-board blocking.
#
# Headless (no --gui): each shot's frame range renders to out/shot_<label>.mp4
# (Workbench solid grey, 24 fps, H.264) and out/previz.json lists what was made
# — Techlit Studio imports that folder back. With --gui nothing renders: the
# person gets the built scene to move cameras and render themselves.
# Progress lines start with IVS so the app can follow along.
import json
import math
import os
import sys

import bpy
from mathutils import Vector

FPS = 24
SIZES = {"16:9": (960, 540), "9:16": (540, 960), "1:1": (720, 720), "4:3": (880, 660), "3:4": (660, 880), "3:2": (900, 600), "2:3": (600, 900), "21:9": (1024, 440)}
LENS_MM = {"wide": 24, "normal": 35, "long": 85}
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


def add_mannequin(name, collection):
    """A grey mannequin: torso, head and a nose cone that shows facing. Returns its root empty."""
    root = bpy.data.objects.new(f"P_{name}", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.3
    collection.objects.link(root)

    def part(obj_name, add, color=GREY):
        add()
        obj = bpy.context.active_object
        obj.name = f"{root.name}_{obj_name}"
        move_to_collection(obj, collection)
        obj.data.materials.append(grey_material(f"IVS {obj_name if color == DARK else 'grey'}", color))
        obj.color = color
        obj.parent = root
        return obj

    part("torso", lambda: bpy.ops.mesh.primitive_cylinder_add(radius=0.17, depth=0.85, vertices=16, location=(0, 0, 0.95)))
    part("head", lambda: bpy.ops.mesh.primitive_uv_sphere_add(radius=0.14, segments=16, ring_count=12, location=(0, 0, 1.55)))
    part("nose", lambda: bpy.ops.mesh.primitive_cone_add(radius1=0.06, radius2=0.0, depth=0.18, vertices=10, location=(0, 0.17, 1.55), rotation=(math.radians(90), 0, 0)), color=DARK)
    return root


def add_ground(collection):
    # a sun for the Cycles fallback (Workbench lighting ignores it)
    sun_data = bpy.data.lights.new("IVS_Sun", "SUN")
    sun_data.energy = 3.0
    sun = bpy.data.objects.new("IVS_Sun", sun_data)
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    collection.objects.link(sun)
    for name, size, z, color in (("IVS_Ground", 60, 0, (0.42, 0.42, 0.45, 1.0)), ("IVS_StageFloor", 8, 0.005, (0.52, 0.52, 0.55, 1.0))):
        bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, z))
        obj = bpy.context.active_object
        obj.name = name
        move_to_collection(obj, collection)
        obj.data.materials.append(grey_material(name, color))
        obj.color = color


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


def animate_person(root, person, start, end):
    x, y = float(person.get("x") or 0), float(person.get("y") or 0)
    facing = math.radians(-float(person.get("facing") or 0))
    key(root, start, location=(x, y, 0), rotation=(0, 0, facing))
    to = person.get("to")
    if to:
        key(root, end, location=(float(to.get("x") or x), float(to.get("y") or y), 0), rotation=(0, 0, facing))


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


def rotate_z(v, angle):
    c, s = math.cos(angle), math.sin(angle)
    return Vector((v.x * c - v.y * s, v.x * s + v.y * c, 0))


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

    move = spec.get("move") or "static"
    frames = max(1, end - start)
    flat = Vector((pos.x - target.x, pos.y - target.y, 0))
    direction = flat.normalized() if flat.length else Vector((0, -1, 0))
    if move in ("push", "pull"):
        factor = 0.78 if move == "push" else 1.3
        key(cam, start, location=pos)
        key(cam, end, location=Vector((target.x, target.y, height)) + direction * (flat.length or 3) * factor)
    elif move in ("arc-left", "arc-right"):
        sign = 1 if move == "arc-left" else -1
        rot = rotate_z(flat, math.radians(32) * sign)
        key(cam, start, location=pos)
        key(cam, end, location=(target.x + rot.x, target.y + rot.y, height))
    elif move in ("track-left", "track-right", "pan-left", "pan-right"):
        side = Vector((-direction.y, direction.x, 0))  # the camera's left on the floor
        sign = 1 if move.endswith("left") else -1
        if move.startswith("track"):
            key(cam, start, location=pos)
            key(cam, end, location=pos + side * 1.6 * sign)
        else:
            key(aim, start, location=(target.x, target.y, aim_z))
            key(aim, end, location=(target.x + side.x * 0.9 * sign, target.y + side.y * 0.9 * sign, aim_z))
    elif move == "handheld":
        import random

        rng = random.Random(name)
        steps = max(2, frames // 12)
        for i in range(steps + 1):
            f = start + int(frames * i / steps)
            wobble = Vector((rng.uniform(-0.06, 0.06), rng.uniform(-0.06, 0.06), rng.uniform(-0.04, 0.04)))
            key(cam, f, location=pos + wobble)
    else:
        key(cam, start, location=pos)
    return cam


def fallback_stage(shot, film):
    """No staging board: the shot's people in a row facing the camera, a static normal lens."""
    names = shot.get("characters") or [m.get("as") for m in (film.get("cast") or []) if m.get("as")]
    names = [n for n in names if n][:4] or ["Someone"]
    width = 1.4
    people = [{"name": n, "x": (i - (len(names) - 1) / 2) * width, "y": 0.0, "facing": 180, "to": None} for i, n in enumerate(names)]
    return {"people": people, "camera": {"x": 0, "y": -3.6, "facing": 0, "lens": "normal", "move": "static", "height": "eye"}}


def configure_render(scene, aspect):
    w, h = SIZES.get(aspect, SIZES["16:9"])
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.fps = FPS
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "OBJECT"
    scene.display.shading.show_cavity = True
    scene.display.shading.cavity_type = "WORLD"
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


def add_sketch(shot, label, index, collection):
    """The shot's storyboard sketch as an image empty in a row behind the stage: the reference you
    design the set against. Empties never render."""
    sketch = shot.get("sketch")
    if not (sketch and os.path.exists(sketch)):
        return
    try:
        img = bpy.data.images.load(sketch, check_existing=True)
    except Exception:
        return
    empty = bpy.data.objects.new(f"Sketch_{label}", None)
    empty.empty_display_type = "IMAGE"
    empty.data = img
    empty.empty_display_size = 1.4
    empty.location = (-12.0 + (index % 10) * 2.8, 7.0, 1.7)
    empty["ivs_shot_id"] = shot.get("id") or ""
    empty["ivs_label"] = label
    collection.objects.link(empty)


def add_prompt_block(shot, label, cam):
    """The shot's prompt (and action/line as custom properties) on its camera and in a text block,
    so everything the shot needs is right there in Blender."""
    cam["ivs_shot_id"] = shot.get("id") or ""
    cam["ivs_label"] = label
    cam["ivs_action"] = shot.get("action") or ""
    cam["ivs_line"] = shot.get("line") or ""
    cam["ivs_seconds"] = seconds_of(shot)
    text = bpy.data.texts.new(f"Prompt_{label.replace('.', '_')}")
    text.write(shot.get("prompt") or shot.get("action") or "")
    cam["ivs_prompt_text"] = text.name


def add_script_block(film):
    lines = [str(film.get("name") or "Film"), ""]
    for i, sc in enumerate(film.get("scenes") or []):
        lines.append(sc.get("heading") or f"SCENE {i + 1}")
        for j, shot in enumerate(sc.get("shots") or []):
            lines.append(f"  {i + 1}.{j + 1} ({seconds_of(shot):.0f}s) {shot.get('action') or ''}")
            if shot.get("line"):
                lines.append(f"      {shot.get('speaker') or ''}: {shot['line']}")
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
    sync; renders carry it — the audio codec is switched to AAC when any strip exists), and the shot's
    current take as a MUTED movie strip above it (reference only: unmute to compare against the new set;
    muted, it never touches the render)."""
    editor = None
    any_sound = False

    def strips():
        nonlocal editor
        if editor is None:
            editor = scene.sequence_editor_create()
        return getattr(editor, "strips", None) or editor.sequences

    for entry in shots:
        shot = entry["shot"]
        voice = (shot.get("voiceLine") or {}).get("file")
        if voice and os.path.exists(voice):
            strip = strips().new_sound(f"Line_{entry['label']}", voice, 1, entry["start"])
            strip["ivs_shot_id"] = shot.get("id") or ""
            any_sound = True
        take = take_path(shot)
        if take and os.path.exists(take):
            strip = strips().new_movie(f"Take_{entry['label']}", take, 2, entry["start"])
            strip.mute = True
            strip["ivs_shot_id"] = shot.get("id") or ""
    if any_sound:
        scene.render.ffmpeg.audio_codec = "AAC"


def add_storyboard_reference(bundle):
    """Approved beat images in their own VSE-only scene. This scene is never the render scene."""
    manifest_path = os.path.join(bundle, "storyboard.json")
    if not os.path.exists(manifest_path):
        return None
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    scene = bpy.data.scenes.new("IVS Storyboard Reference")
    scene["ivs_reference_only"] = True
    scene["ivs_storyboard_revision"] = manifest.get("storyboardRevision") or 1
    scene["ivs_story_revision"] = manifest.get("sourceStoryRevision") or 1
    scene.render.fps = int(manifest.get("fps") or FPS)
    scene.render.fps_base = float(manifest.get("fpsBase") or 1)
    scene.frame_start = 1
    editor = scene.sequence_editor_create()
    strips = getattr(editor, "strips", None) or editor.sequences
    notes = ["IV STUDIO STORYBOARD — REFERENCE ONLY, NOT FINAL FRAMES", ""]
    last = 1
    for shot in manifest.get("shots") or []:
        scene.timeline_markers.new(f"Shot {shot.get('shotId')}", frame=int(shot.get("startFrame") or 0) + 1)
        for beat in shot.get("beats") or []:
            start = int(beat.get("fromFrame") or 0) + 1
            end = int(beat.get("toFrame") or 0) + 1
            beat_id = beat.get("beatId") or "beat"
            scene.timeline_markers.new(str(beat_id), frame=start)
            image = beat.get("image")
            if image:
                path = os.path.abspath(os.path.join(bundle, image))
                if not path.startswith(os.path.abspath(bundle) + os.sep) or not os.path.isfile(path):
                    log(f"WARN storyboard image is missing or outside the bundle: {image}")
                else:
                    strip = strips.new_image(f"{shot.get('shotId')} · {beat_id}", path, 1, start)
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
        for j, _ in enumerate(sc.get("shots") or []):
            by_label[f"{number}.{j + 1}"] = sc.get("actId")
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
    """The whole film in the one (startup) scene — or just one film scene when `only` is a scene dict
    (split mode builds one .blend per scene). Returns (scene, shots): each shot's camera,
    frame range and who is in it."""
    scene = bpy.context.scene
    scene.name = str(film.get("name") or "Film")[:60]
    # the way home: the add-on's "Export to IV Studio" reads these to send renders back to their shots
    scene["ivs_bundle"] = bundle or ""
    scene["ivs_film_id"] = film.get("id") or ""
    configure_render(scene, film.get("aspect") or "16:9")
    for obj in list(scene.objects):  # the startup cube, camera and light — only this scene's, never other scenes'
        bpy.data.objects.remove(obj, do_unlink=True)
    collection = bpy.data.collections.new("IVS_Previz")
    scene.collection.children.link(collection)
    add_ground(collection)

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
        for j, shot in enumerate(scene_data.get("shots") or []):
            frames = max(1, int(round(seconds_of(shot) * FPS)))
            start, end = cursor, cursor + frames - 1
            label = f"{number}.{j + 1}"
            stage = shot.get("stage") if (shot.get("stage") or {}).get("camera") else fallback_stage(shot, film)
            cam = build_camera(f"Cam_{label}", stage.get("camera"), stage, collection, start, end)
            cam["ivs_frame_start"] = start
            cam["ivs_frame_end"] = end
            add_prompt_block(shot, label, cam)
            add_sketch(shot, label, index, collection)
            marker = scene.timeline_markers.new(f"Shot {label}", frame=start)
            marker.camera = cam
            people = []
            for person in (stage.get("people") or [])[:4]:
                root = add_mannequin(str(person.get("name") or "person"), collection)
                animate_person(root, person, start, end)
                visible_only(root, start, end)
                people.append(str(person.get("name") or "person"))
            add_label(f"{label}  {shot.get('camera') or ''}".strip(), collection, start, end)
            shots.append({"shot": shot, "label": label, "camera": cam, "start": start, "end": end, "people": people, "stage": stage})
            cursor = end + 2  # a beat between shots
            index += 1
    scene.frame_start = 1
    scene.frame_end = max(1, cursor - 2)
    if shots:
        scene.camera = shots[0]["camera"]
    return scene, shots


def render_shots(bundle, scene, shots, manifest):
    out_dir = os.path.join(bundle, "out")
    os.makedirs(out_dir, exist_ok=True)
    total = len(shots)
    fell_back = False
    for i, entry in enumerate(shots):
        scene.camera = entry["camera"]
        scene.frame_start = entry["start"]
        scene.frame_end = entry["end"]
        name = f"shot_{entry['label'].replace('.', '_')}"
        scene.render.filepath = os.path.join(out_dir, f"{name}.mp4")
        log(f"SHOT {i + 1}/{total} {entry['label']} ({entry['end'] - entry['start'] + 1} frames)")
        try:
            bpy.ops.render.render(animation=True)
        except Exception as err:
            if fell_back or scene.render.engine != "BLENDER_WORKBENCH":
                raise
            log(f"WARN Workbench render failed ({err})")
            cycles_fallback(scene)
            fell_back = True
            bpy.ops.render.render(animation=True)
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
        for i, scene_data in enumerate(scenes):
            number = scene_data.get("sceneNumber") or i + 1
            heading = scene_data.get("heading") or f"Scene {number}"
            log(f"BUILD scene file {i + 1}/{len(scenes)} {heading}")
            wipe_scene(scene)
            _, shots = build(film, bundle, only=scene_data)
            scene.name = f"{number:02d} {heading}"[:60]
            add_script_block({**film, "scenes": [scene_data]})
            add_sound_and_takes(scene, shots)
            add_act_markers(scene, film, shots)
            for entry in shots:
                entry["sceneHeading"] = heading
            path = os.path.join(scenes_dir, f"Scene_{number:02d}_{safe_file(heading)}.blend")
            reference = add_storyboard_reference(bundle)
            bpy.ops.wm.save_as_mainfile(filepath=path)
            if reference is not None:
                bpy.data.scenes.remove(reference)
            log(f"WROTE {path}")
            if not gui:
                render_shots(bundle, scene, shots, manifest)
        add_storyboard_reference(bundle)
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
    add_act_markers(scene, film, shots)
    headings = {}
    cursor = 0
    for i, sc in enumerate(film.get("scenes") or []):
        for _ in sc.get("shots") or []:
            headings[shots[cursor]["label"]] = sc.get("heading") or f"Scene {i + 1}"
            cursor += 1
    for entry in shots:
        entry["sceneHeading"] = headings.get(entry["label"])
    add_storyboard_reference(bundle)
    if gui:
        out_dir = os.path.join(bundle, "out")
        os.makedirs(out_dir, exist_ok=True)
        scene.render.filepath = os.path.join(out_dir, "previz.mp4")
        log(f"GUI ready: the film is one timeline, shot cameras on the markers. Render (Ctrl+F12) writes {scene.render.filepath}")
        return
    manifest = {"app": "iv-studio", "film": {"id": film.get("id"), "name": film.get("name")}, "fps": FPS, "shots": []}
    render_shots(bundle, scene, shots, manifest)
    out_dir = os.path.join(bundle, "out")
    with open(os.path.join(out_dir, "previz.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=1, ensure_ascii=False)
    log(f"DONE {len(manifest['shots'])} shots -> {out_dir}")


main()
