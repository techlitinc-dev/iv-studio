# Blender -> Shots: turn the current scene (or a shot camera from a film
# export) into a Techlit Studio hunt. The render happens in the operator on
# the main thread; these helpers read the shot context and build tool args.
import bpy

ASPECT_RATIOS = {"16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1.0, "4:3": 4 / 3, "3:4": 3 / 4, "3:2": 3 / 2, "2:3": 2 / 3, "21:9": 21 / 9}


def closest_aspect(scene):
    res_x = scene.render.resolution_x * scene.render.pixel_aspect_x
    res_y = scene.render.resolution_y * scene.render.pixel_aspect_y
    ratio = res_x / max(res_y, 1)
    return min(ASPECT_RATIOS, key=lambda name: abs(ASPECT_RATIOS[name] - ratio))


def scene_seconds(scene):
    fps = scene.render.fps / scene.render.fps_base
    seconds = (scene.frame_end - scene.frame_start + 1) / max(fps, 1)
    return max(1, min(15, int(round(seconds))))


def prompt_from_text_block(name):
    text = bpy.data.texts.get(name or "")
    return text.as_string().strip() if text else ""


def shot_context(scene):
    """What to send. A shot camera from a film export carries its own prompt
    text block, character and seconds; otherwise the Create panel's form does."""
    form = scene.ivs_shot
    cam = scene.camera
    ctx = {
        "label": "Blender shot",
        "prompt": "",
        "character": form.character or "none",
        "with": [c.strip() for c in (form.with_characters or "").split(",") if c.strip()],
        "seconds": None,
        "project_name": form.project_name or "",
        "source": "form",
    }
    if cam and cam.get("ivs_prompt_text"):
        prompt = prompt_from_text_block(cam["ivs_prompt_text"])
        if prompt:
            ctx["prompt"] = prompt
            ctx["label"] = cam.name
            ctx["source"] = "camera"
            ctx["character"] = cam.get("ivs_character_id") or ctx["character"]
            ctx["seconds"] = int(cam.get("ivs_seconds") or 0) or None
            if scene.get("ivs_film_name"):
                ctx["project_name"] = f"{scene['ivs_film_name']} · {scene.get('ivs_heading') or scene.name}"
            holder = _shot_holder(scene, cam.get("ivs_shot_id"))
            if holder is not None and ctx["character"] == "none":
                ctx["character"] = holder.get("ivs_character_id") or "none"
    if not ctx["prompt"]:
        ctx["prompt"] = prompt_from_text_block(form.text_block) if form.use_text_block else form.prompt.strip()
    return ctx


def _shot_holder(scene, shot_id):
    if not shot_id:
        return None
    for obj in scene.objects:
        if obj.get("ivs_shot_id") == shot_id and obj.type == "EMPTY":
            return obj
    return None


def build_args(ctx, form, media_file, media_kind):
    """generate_previews arguments for a previs send. media_kind: video ->
    References mode (H3 follows the clip); picture -> First frame mode."""
    if media_kind == "video":
        mode = "reference"
        prompt = ctx["prompt"]
        if "<Video 1>" not in prompt:
            prompt = f"{prompt.rstrip()}\nFollow <Video 1> for the staging, camera and timing.".strip()
        media = [{"kind": "video", "file": media_file}]
    else:
        mode = "frames"
        prompt = ctx["prompt"]
        media = [{"kind": "picture", "file": media_file}]
    args = {
        "engine": form.engine,
        "mode": mode,
        "prompt": prompt,
        "character": ctx["character"] or "none",
        "seconds": ctx["seconds"] or int(round(form.seconds)),
        "previews": form.previews,
        "seed": form.seed,
        "media": media,
    }
    if form.engine != "seedance":
        args["aspect"] = form.aspect
        if form.speed and form.speed != "saved":
            args["speed"] = form.speed
        if form.megapixels > 0:
            args["megapixels"] = form.megapixels
        if form.steps > 0:
            args["steps"] = form.steps
    if ctx["with"] and form.engine == "h3":
        args["with"] = ctx["with"]
    if ctx["project_name"]:
        args["projectName"] = ctx["project_name"]
    if form.voice_line:
        args["voiceLine"] = form.voice_line
    return args
