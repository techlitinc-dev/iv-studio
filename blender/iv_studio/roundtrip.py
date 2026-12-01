# Media between Techlit Studio and Blender: renders in (as image, textured
# plane or VSE strip), frames and previs clips out. bpy calls live here and
# only ever run on the main thread; downloads run in bridge workers.
import os
import re
import tempfile
import urllib.request

import bpy

VIDEO_EXT = (".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v")
AUDIO_EXT = (".wav", ".mp3", ".flac", ".ogg", ".aac", ".m4a")

_SESSION_DIR = None


def session_dir():
    global _SESSION_DIR
    if _SESSION_DIR is None or not os.path.isdir(_SESSION_DIR):
        _SESSION_DIR = tempfile.mkdtemp(prefix="ivs-blender-")
    return _SESSION_DIR


def kind_of(path):
    ext = os.path.splitext(path or "")[1].lower()
    if ext in VIDEO_EXT:
        return "video"
    if ext in AUDIO_EXT:
        return "audio"
    return "picture"


def local_or_download(path, url):
    """Runs in a worker. Returns a local file path, downloading the cloud copy
    when the local one is gone (cloud renders live on the pod until brought over)."""
    if path and os.path.exists(path):
        return path
    if not url:
        raise FileNotFoundError(path or "no file")
    name = os.path.basename(url.split("?")[0]) or "render"
    match = re.search(r"[?&]filename=([^&]+)", url)
    if match:
        name = urllib.request.unquote(match.group(1))
    target = os.path.join(session_dir(), name)
    if os.path.exists(target):
        return target
    urllib.request.urlretrieve(url, target)
    return target


def _safe_name(label, fallback="IV Studio"):
    name = re.sub(r"[^\w\- ]+", "", (label or "")).strip()
    return name or fallback


def import_image(path, label=""):
    img = bpy.data.images.load(path, check_existing=True)
    if label:
        img.name = _safe_name(label, img.name)
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == "IMAGE_EDITOR":
                area.spaces.active.image = img
    return img


def import_plane(path, label=""):
    img = bpy.data.images.load(path, check_existing=True)
    w, h = img.size[0] or 16, img.size[1] or 9
    size = 2.0
    mesh = bpy.data.meshes.new(_safe_name(label, "IVS Plate"))
    half_w, half_h = size * (w / max(w, h)), size * (h / max(w, h))
    mesh.from_pydata(
        [(-half_w, -half_h, 0), (half_w, -half_h, 0), (half_w, half_h, 0), (-half_w, half_h, 0)],
        [],
        [(0, 1, 2, 3)],
    )
    mesh.update()
    uv = mesh.uv_layers.new(name="UVMap")
    for i, loop in enumerate(mesh.loops):
        uv.data[i].uv = [(0, 0), (1, 0), (1, 1), (0, 1)][loop.vertex_index]
    obj = bpy.data.objects.new(mesh.name, mesh)
    mat = bpy.data.materials.new(mesh.name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    emission = nodes.new("ShaderNodeEmission")
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = img
    mat.node_tree.links.new(tex.outputs["Color"], emission.inputs["Color"])
    mat.node_tree.links.new(emission.outputs["Emission"], out.inputs["Surface"])
    obj.data.materials.append(mat)
    obj["ivs_source"] = path
    context_collection = bpy.context.scene.collection
    context_collection.objects.link(obj)
    obj.location = bpy.context.scene.cursor.location
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    return obj


def _strips(editor):
    return getattr(editor, "strips", None) or editor.sequences


def _free_channel(editor, start, end):
    used = set()
    for strip in _strips(editor):
        if strip.frame_final_start < end and strip.frame_final_end > start:
            used.add(strip.channel)
    channel = 1
    while channel in used:
        channel += 1
    return channel


def import_vse(scene, path, label=""):
    editor = scene.sequence_editor_create()
    kind = kind_of(path)
    start = scene.frame_current
    fps = scene.render.fps / scene.render.fps_base
    if kind == "video":
        strip = _strips(editor).new_movie(_safe_name(label), path, 1, start)
        strip.channel = _free_channel(editor, start, start + int(strip.frame_final_duration or fps * 5))
    elif kind == "audio":
        strip = _strips(editor).new_sound(_safe_name(label), path, 1, start)
        strip.channel = _free_channel(editor, start, start + int(strip.frame_final_duration or fps * 5))
    else:
        strip = _strips(editor).new_image(_safe_name(label), path, 1, start)
        strip.frame_final_end = start + max(1, int(fps * 5))
        strip.channel = _free_channel(editor, start, strip.frame_final_end)
    strip["ivs_source"] = path
    return strip


def import_media(path, mode, label="", scene=None):
    """mode: IMAGE | PLANE | VSE. Returns a short description of what happened."""
    scene = scene or bpy.context.scene
    if mode == "IMAGE":
        img = import_image(path, label)
        return f"Loaded image {img.name}"
    if mode == "PLANE":
        obj = import_plane(path, label)
        return f"Added plane {obj.name}"
    strip = import_vse(scene, path, label)
    return f"Added {kind_of(path)} strip {strip.name} to the VSE at frame {int(strip.frame_final_start)}"


def render_still(out_path):
    """Render the current frame with the scene camera to out_path (PNG)."""
    scene = bpy.context.scene
    old_path, old_format = scene.render.filepath, scene.render.image_settings.file_format
    scene.render.filepath = out_path
    scene.render.image_settings.file_format = "PNG"
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        scene.render.filepath, scene.render.image_settings.file_format = old_path, old_format
    return out_path


def _newest_file(folder, since, extensions):
    found = []
    for name in os.listdir(folder):
        full = os.path.join(folder, name)
        if os.path.splitext(name)[1].lower() in extensions and os.path.getmtime(full) >= since - 1:
            found.append(full)
    return max(found, key=os.path.getmtime) if found else None


def render_previs(scene, engine, out_dir, base="previs"):
    """Render the scene's frame range as an H.264 mp4. Returns the file path."""
    import time

    os.makedirs(out_dir, exist_ok=True)
    image_settings = scene.render.image_settings
    old = (
        scene.render.engine,
        scene.render.filepath,
        image_settings.file_format,
        getattr(image_settings, "media_type", None),
    )
    scene.render.engine = engine
    scene.render.filepath = os.path.join(out_dir, base)
    # Blender 5.x: video is a media type (FFMPEG is then implicit); 4.x: FFMPEG is the file format
    try:
        image_settings.media_type = "VIDEO"
    except (AttributeError, TypeError):
        image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "HIGH"
    scene.render.ffmpeg.audio_codec = "NONE"
    started = time.time()
    try:
        bpy.ops.render.render(animation=True)
    finally:
        scene.render.engine, scene.render.filepath = old[0], old[1]
        if old[3] is not None:
            try:
                image_settings.media_type = old[3]
            except (AttributeError, TypeError):
                pass
        image_settings.file_format = old[2]
    path = _newest_file(out_dir, started, (".mp4",))
    if not path:
        raise FileNotFoundError("The previs render produced no mp4.")
    return path
