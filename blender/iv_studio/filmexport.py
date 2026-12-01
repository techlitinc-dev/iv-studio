# Export Film to Blender: one .blend per scene, carrying everything Techlit
# Studio knows about that scene — VSE timeline of its shots, a camera per shot,
# cast and place reference empties, storyboard sketches, every prompt as a
# text block, and custom properties throughout. Built in a throwaway scene in
# the current session, written with bpy.data.libraries.write, then cleaned up.
import json
import os
import re
import shutil

import bpy

from . import roundtrip

FPS = 24


def safe_name(text, fallback="untitled"):
    name = re.sub(r"[^\w\-]+", "_", (text or "").strip()).strip("_")
    return name or fallback


def shot_media(shot):
    """The take that lands on the timeline: finished > picked > first preview."""
    state = shot.get("state") or {}
    final = state.get("final") or {}
    if final.get("path") and os.path.exists(final["path"]):
        return final["path"], "final"
    candidates = [c for c in (state.get("candidates") or []) if c.get("path")]
    if not candidates:
        return None, None
    picked = state.get("picked")
    chosen = next((c for c in candidates if c.get("n") == picked), candidates[0])
    if chosen.get("path") and os.path.exists(chosen["path"]):
        return chosen["path"], f"preview {chosen.get('n')}"
    return None, None


def scene_media_files(film, scene, cast_faces):
    """Every local file a scene's .blend uses (for the copy step)."""
    files = set()
    for shot in scene.get("shots") or []:
        path, _ = shot_media(shot)
        if path:
            files.add(path)
        voice = (shot.get("voiceLine") or {}).get("file")
        if voice and os.path.exists(voice):
            files.add(voice)
        sketch = shot.get("sketch")
        if sketch and not shot.get("sketchStale") and os.path.exists(sketch):
            files.add(sketch)
    for name, face in cast_faces.items():
        if face and os.path.exists(face):
            files.add(face)
    for loc in film.get("locations") or []:
        for pic in loc.get("pictures") or []:
            if os.path.exists(pic):
                files.add(pic)
                break
    return files


def cast_face_map(film, characters):
    """cast name -> a face picture path (the film's own face, else the preset's)."""
    faces = {}
    presets = {c.get("id"): c for c in characters or []}
    for member in film.get("cast") or []:
        name = member.get("as") or member.get("characterId") or "cast"
        face = member.get("face")
        if not (face and os.path.exists(face)):
            preset = presets.get(member.get("characterId")) or {}
            pics = preset.get("pictures") or []
            face = next((p for p in pics if isinstance(p, str) and os.path.exists(p)), None)
        faces[name] = face
    return faces


def copy_scene_media(files, scene_dir):
    """Runs in a worker. Copies files into <scene_dir>/media, returns orig -> new."""
    media_dir = os.path.join(scene_dir, "media")
    os.makedirs(media_dir, exist_ok=True)
    mapping = {}
    for path in files:
        target = os.path.join(media_dir, os.path.basename(path))
        if os.path.abspath(target) != os.path.abspath(path):
            if not os.path.exists(target):
                shutil.copy2(path, target)
            mapping[path] = target
    return mapping


def _look_at(obj, target):
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def _lens_from(text):
    match = re.search(r"(\d{2,3})\s*mm", text or "")
    return int(match.group(1)) if match else 35


def _add_text(name, content, created):
    text = bpy.data.texts.new(name)
    text.write(content or "")
    created.append(text)
    return text


def _image_empty(name, image_path, collection, created_objects, created_images):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "IMAGE"
    obj.empty_display_size = 1.6
    if image_path and os.path.exists(image_path):
        try:
            img = bpy.data.images.load(image_path, check_existing=True)
            created_images.append(img)
            obj.data = img
        except Exception:
            obj["ivs_image"] = image_path
    else:
        obj.empty_display_type = "PLAIN_AXES"
    collection.objects.link(obj)
    created_objects.append(obj)
    return obj


def _text_strip(editor, name, content, channel, start, end, color=(0.05, 0.05, 0.08)):
    strip = roundtrip._strips(editor).new_effect(name, "TEXT", channel, start, length=end - start)
    strip.text = content
    if len(color) == 3:
        color = (*color, 1.0)
    if hasattr(strip, "color"):
        strip.color = color
    if hasattr(strip, "use_custom_color"):
        strip.use_custom_color = True
    if hasattr(strip, "font_size"):
        strip.font_size = 40
    if hasattr(strip, "align_x"):
        strip.align_x = "CENTER"
    return strip


def build_scene_blend(film, scene_data, index, scene_dir, mapping, characters, write=True):
    """Build one scene's .blend in a throwaway bpy scene and write it out.
    Main thread only. Returns a per-scene summary dict."""
    from mathutils import Vector

    film_name = film.get("name") or "Film"
    heading = scene_data.get("heading") or f"Scene {index + 1}"
    shots = scene_data.get("shots") or []
    cast_faces = film.get("_cast_faces") or {}

    created_objects, created_images, created_texts, created_cams, created_cols = [], [], [], [], []

    scene = bpy.data.scenes.new(f"Scene_{index + 1:02d}")
    scene.render.fps = FPS
    scene["ivs_film_id"] = film.get("id", "")
    scene["ivs_film_name"] = film_name
    scene["ivs_scene_id"] = scene_data.get("id", "")
    scene["ivs_heading"] = heading
    scene["ivs_place"] = scene_data.get("place") or scene_data.get("location") or ""
    scene["ivs_time"] = scene_data.get("time") or ""
    scene["ivs_look"] = (film.get("look") or {}).get("notes", "")
    scene["ivs_animator_notes"] = scene_data.get("animatorNotes") or ""
    scene["ivs_aspect"] = film.get("aspect", "16:9")

    def collection(name):
        col = bpy.data.collections.new(name)
        scene.collection.children.link(col)
        created_cols.append(col)
        return col

    col_shots = collection("SHOTS")
    col_cast = collection("CAST")
    col_places = collection("PLACES")
    col_board = collection("STORYBOARD")

    editor = scene.sequence_editor_create()
    cursor = 1
    placed = 0
    missing = []
    shot_rows = []

    for j, shot in enumerate(shots):
        label = f"SH{j + 1:03d}"
        seconds = float(shot.get("seconds") or 5)
        frames = max(1, int(round(seconds * FPS)))
        start, end = cursor, cursor + frames

        holder = bpy.data.objects.new(label, None)
        holder.empty_display_type = "CUBE"
        holder.empty_display_size = 0.6
        holder.location = (j * 3.0, 0, 0)
        col_shots.objects.link(holder)
        created_objects.append(holder)
        holder["ivs_shot_id"] = shot.get("id", "")
        holder["ivs_action"] = shot.get("action", "")
        holder["ivs_camera"] = shot.get("camera", "")
        holder["ivs_staging"] = shot.get("staging", "")
        holder["ivs_speaker"] = shot.get("speaker", "")
        holder["ivs_line"] = shot.get("line", "")
        holder["ivs_animator_notes"] = shot.get("animatorNotes", "")
        holder["ivs_seconds"] = seconds
        holder["ivs_status"] = (shot.get("state") or {}).get("status", "draft")
        holder["ivs_frame_start"] = start
        character_names = shot.get("characters") or []
        holder["ivs_characters"] = ", ".join(character_names)
        preset = next((c for c in characters or [] if c.get("name") in character_names), None)
        holder["ivs_character_id"] = (preset or {}).get("id", "")

        prompt_text = _add_text(f"{label}_prompt", shot.get("prompt") or shot.get("action") or "", created_texts)
        holder["ivs_prompt_text"] = prompt_text.name

        cam_data = bpy.data.cameras.new(f"{label}_camera")
        created_cams.append(cam_data)
        cam_data.lens = _lens_from(shot.get("camera"))
        cam = bpy.data.objects.new(f"{label}_camera", cam_data)
        cam.location = (j * 3.0, -5.0, 1.6)
        _look_at(cam, Vector((j * 3.0, 0, 1.0)))
        col_shots.objects.link(cam)
        created_objects.append(cam)
        cam["ivs_shot_id"] = shot.get("id", "")
        cam["ivs_camera_move"] = shot.get("camera", "")
        cam["ivs_prompt_text"] = prompt_text.name
        cam["ivs_character_id"] = holder["ivs_character_id"]
        cam["ivs_seconds"] = seconds

        media_path, media_kind = shot_media(shot)
        media_path = mapping.get(media_path, media_path)
        if media_path and os.path.exists(media_path):
            try:
                strip = roundtrip._strips(editor).new_movie(label, media_path, 1, start)
                strip.channel = 1
                end = max(end, int(strip.frame_final_end))
                strip["ivs_shot_id"] = shot.get("id", "")
                strip["ivs_take"] = media_kind
                placed += 1
            except Exception as e:
                missing.append(f"{label}: {e}")
        else:
            _text_strip(editor, label, f"{label}\n{shot.get('action', '')[:180]}", 1, start, end)
            missing.append(f"{label}: no take yet (placeholder card)")

        voice = (shot.get("voiceLine") or {}).get("file")
        voice = mapping.get(voice, voice)
        if voice and os.path.exists(voice):
            try:
                sound = roundtrip._strips(editor).new_sound(f"{label}_line", voice, 2, start)
                sound["ivs_shot_id"] = shot.get("id", "")
            except Exception:
                pass
        line = (shot.get("line") or "").strip()
        if line:
            who = shot.get("speaker") or ""
            _text_strip(editor, f"{label}_words", f"{who}: {line}" if who else line, 3, start, end, color=(0.02, 0.05, 0.02))
        direction = [f"{heading} · {label}", shot.get("action") or "", shot.get("camera") or "", shot.get("staging") or "", scene_data.get("animatorNotes") or "", shot.get("animatorNotes") or ""]
        notes = _text_strip(editor, f"{label}_direction", "\n".join(part for part in direction if part), 4, start, end, color=(0.08, 0.06, 0.02))
        if hasattr(notes, "font_size"):
            notes.font_size = 24
        notes["ivs_shot_id"] = shot.get("id", "")
        notes["ivs_animator_notes"] = shot.get("animatorNotes", "")

        sketch = shot.get("sketch")
        sketch = mapping.get(sketch, sketch)
        if sketch and not shot.get("sketchStale") and os.path.exists(sketch):
            board = _image_empty(f"{label}_sketch", sketch, col_board, created_objects, created_images)
            board.location = (j * 3.0, 6.0, 1.5)

        shot_rows.append(f"| {label} | {shot.get('action', '')[:80]} | {shot.get('camera', '')[:40]} | {seconds:.0f}s | {media_kind or '—'} |")
        cursor = end

    scene.frame_start = 1
    scene.frame_end = max(cursor - 1, FPS * 5)
    if shots:
        scene.camera = next((o for o in col_shots.objects if o.type == "CAMERA"), None)

    x = 0.0
    for name, face in cast_faces.items():
        member = next((m for m in film.get("cast") or [] if (m.get("as") or m.get("characterId")) == name), {})
        empty = _image_empty(f"CAST_{safe_name(name)}", mapping.get(face, face), col_cast, created_objects, created_images)
        empty.location = (x, 12.0, 1.2)
        empty["ivs_cast_name"] = name
        empty["ivs_character_id"] = member.get("characterId") or ""
        empty["ivs_outfit"] = member.get("outfit") or ""
        empty["ivs_description"] = member.get("description") or ""
        x += 2.5

    x = 0.0
    for loc in film.get("locations") or []:
        pics = [p for p in (loc.get("pictures") or []) if os.path.exists(mapping.get(p, p))]
        empty = _image_empty(f"PLACE_{safe_name(loc.get('name'))}", mapping.get(pics[0], pics[0]) if pics else None, col_places, created_objects, created_images)
        empty.location = (x, 18.0, 1.5)
        empty["ivs_place_name"] = loc.get("name", "")
        empty["ivs_description"] = loc.get("description", "")
        x += 3.0

    script_lines = [f"{film_name} — {heading}", ""]
    if scene_data.get("animatorNotes"):
        script_lines.extend([f"Scene instructions: {scene_data['animatorNotes']}", ""])
    for j, shot in enumerate(shots):
        script_lines.append(f"SHOT {j + 1} ({shot.get('seconds', 5):.0f}s) — {shot.get('camera', '')}")
        script_lines.append(shot.get("action", ""))
        if shot.get("staging"):
            script_lines.append(f"Blocking: {shot['staging']}")
        if shot.get("line"):
            script_lines.append(f"{shot.get('speaker', '')}: {shot['line']}")
        if shot.get("animatorNotes"):
            script_lines.append(f"Animator instructions: {shot['animatorNotes']}")
        script_lines.append("")
    _add_text("SCRIPT", "\n".join(script_lines), created_texts)

    summary = {"scene": heading, "shots": len(shots), "placed": placed, "missing": missing, "blend": None}

    if write:
        os.makedirs(scene_dir, exist_ok=True)
        blend_path = os.path.join(scene_dir, f"Scene_{index + 1:02d}.blend")
        datablocks = {scene, *created_texts}
        bpy.data.libraries.write(blend_path, datablocks, path_remap="RELATIVE", fake_user=False)
        summary["blend"] = blend_path

    bpy.data.scenes.remove(scene)
    for datablock in created_objects + created_images + created_texts + created_cams + created_cols:
        try:
            bpy.data.batch_remove([datablock])
        except Exception:
            pass
    return summary


def write_film_root(film, root, shotlist_md):
    os.makedirs(root, exist_ok=True)
    payload = {k: v for k, v in film.items() if not k.startswith("_")}
    with open(os.path.join(root, "film.json"), "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1, ensure_ascii=False)
    if shotlist_md:
        with open(os.path.join(root, "shotlist.md"), "w", encoding="utf-8") as fh:
            fh.write(shotlist_md)


def film_root(out_dir, film_name):
    base = os.path.abspath(bpy.path.abspath(out_dir or "//"))
    return os.path.join(base, safe_name(film_name, "Film"))
