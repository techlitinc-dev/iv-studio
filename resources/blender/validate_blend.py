import json
import os
import sys

import bpy


def strips_of(scene):
    editor = scene.sequence_editor
    if not editor:
        return []
    strips = getattr(editor, "strips", None)
    if strips is None:
        strips = editor.sequences
    return [
        {
            "name": strip.name,
            "type": strip.type,
            "start": int(strip.frame_start),
            "end": int(strip.frame_final_end),
            "channel": int(strip.channel),
            "file": getattr(strip, "filepath", "") or "",
            "shotId": strip.get("ivs_shot_id") or "",
            "beatId": strip.get("ivs_beat_id") or "",
            "audioKind": strip.get("ivs_audio_kind") or "",
        }
        for strip in strips
    ]


def scene_info(scene):
    brief = bpy.data.texts.get("SCENE_BRIEF")
    guide = bpy.data.texts.get("SCENE_GUIDE")
    return {
        "name": scene.name,
        "sceneId": scene.get("ivs_scene_id") or "",
        "location": scene.get("ivs_location") or "",
        "actId": scene.get("ivs_act_id") or "",
        "revision": int(scene.get("ivs_revision") or 1),
        "previousBlend": scene.get("ivs_previous_blend") or "",
        "previousUserEdited": bool(scene.get("ivs_previous_user_edited")),
        "shotCount": int(scene.get("ivs_shot_count") or 0),
        "frameStart": int(scene.frame_start),
        "frameEnd": int(scene.frame_end),
        "fps": int(scene.render.fps),
        "objects": [{"name": obj.name, "type": obj.type, "parent": obj.parent.name if obj.parent else None, "location": [float(v) for v in obj.location], "rotation": [float(v) for v in obj.rotation_euler], "scale": [float(v) for v in obj.scale], "designType": obj.get("ivs_design_type") or "", "linkedMesh": bool(obj.data and getattr(obj.data, "users", 0) > 1)} for obj in scene.objects],
        "collections": [collection.name for collection in bpy.data.collections],
        "cameras": [
            {
                "name": obj.name,
                "shotId": obj.get("ivs_shot_id") or "",
                "frameStart": int(obj.get("ivs_frame_start") or 0),
                "frameEnd": int(obj.get("ivs_frame_end") or 0),
                "beatId": obj.get("ivs_beat_id") or "",
                "lensMm": float(obj.data.lens),
                "focusObject": obj.data.dof.focus_object.name if obj.data.dof.focus_object else None,
                "animated": bool(obj.animation_data and obj.animation_data.action),
            }
            for obj in scene.objects if obj.type == "CAMERA"
        ],
        "people": [{"name": obj.name, "role": obj.get("ivs_role") or "legacy"} for obj in scene.objects if obj.get("ivs_placeholder") or (obj.name.startswith("P_") and obj.parent is None)],
        "markers": [{"name": marker.name, "frame": int(marker.frame), "camera": marker.camera.name if marker.camera else None} for marker in scene.timeline_markers],
        "strips": strips_of(scene),
        "texts": [text.name for text in bpy.data.texts],
        "sceneBrief": brief.as_string() if brief else "",
        "sceneGuide": guide.as_string() if guide else "",
        "renderPath": scene.render.filepath,
    }


def review_slate(scene, frame):
    data = bpy.data.curves.new("Review_slate", "FONT")
    data.align_x = "LEFT"
    fps = int(scene.render.fps or 24)
    total = max(0, frame - 1)
    seconds, number = divmod(total, fps)
    hours, remainder = divmod(seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    data.body = f"{scene.name}  |  {hours:02d}:{minutes:02d}:{seconds:02d}:{number:02d}"
    obj = bpy.data.objects.new("Review_slate", data)
    obj.parent = scene.camera
    width = scene.camera.data.sensor_width / max(1.0, scene.camera.data.lens)
    height = width * scene.render.resolution_y / max(1, scene.render.resolution_x)
    obj.location = (-0.46 * width, -0.43 * height, -1)
    data.size = 0.045 * height
    scene.collection.objects.link(obj)
    return obj


def render_previews(scene, out_dir, frames):
    os.makedirs(out_dir, exist_ok=True)
    scene.render.use_sequencer = False
    scene.render.resolution_x = 640
    scene.render.resolution_y = 360
    try:
        scene.render.image_settings.media_type = "IMAGE"
    except (AttributeError, TypeError):
        scene.render.image_settings.file_format = "PNG"
    paths = []
    for frame in frames:
        scene.frame_set(frame)
        for marker in sorted(scene.timeline_markers, key=lambda item: item.frame):
            if marker.camera and marker.frame <= frame:
                scene.camera = marker.camera
        path = os.path.join(out_dir, f"review_{frame:06d}.png")
        scene.render.filepath = path
        slate = review_slate(scene, frame)
        try:
            bpy.ops.render.render(write_still=True)
        except Exception:
            scene.render.engine = "CYCLES"
            scene.cycles.samples = 8
            scene.cycles.use_denoising = False
            bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(slate, do_unlink=True)
        if os.path.exists(path):
            paths.append(path)
    return paths


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if not args:
        raise SystemExit("Usage: blender -b --python validate_blend.py -- <scene.blend> [--text NAME] [--previews DIR] [--frames 1,20,40]")
    path = os.path.abspath(args[0])
    bpy.ops.wm.open_mainfile(filepath=path)
    working = next(scene for scene in bpy.data.scenes if not scene.get("ivs_reference_only"))
    result = {
        "file": path,
        "working": scene_info(working),
        "references": [scene_info(scene) for scene in bpy.data.scenes if scene.get("ivs_reference_only")],
    }
    if "--text" in args:
        name = args[args.index("--text") + 1]
        text = bpy.data.texts.get(name)
        result["textBlock"] = {"name": name, "found": bool(text), "content": text.as_string() if text else ""}
    if "--previews" in args:
        out_dir = os.path.abspath(args[args.index("--previews") + 1])
        if "--frames" in args:
            frames = [int(value) for value in args[args.index("--frames") + 1].split(",") if value.strip()]
        else:
            first, last = working.frame_start, working.frame_end
            frames = sorted(set((first, first + (last - first) // 2, last)))
        result["reviewPreviews"] = render_previews(working, out_dir, frames)
    print(f"IVS_VALIDATION {json.dumps(result, ensure_ascii=False)}", flush=True)


main()
