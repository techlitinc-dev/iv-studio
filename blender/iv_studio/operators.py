# Every button in the IV Studio sidebar. Operators start work; anything that
# waits on the server finishes in bridge callbacks on the main thread.
import json
import os

import bpy

from . import filmexport, roundtrip, shotexport
from .bridge import get_bridge
from .launch import describe_search, find_server


def _notice(text):
    wm = bpy.context.window_manager
    if wm:
        wm.ivs_notice = text
    print(f"[IV Studio] {text}")


def _show_result(title, payload):
    text = payload if isinstance(payload, str) else json.dumps(payload, indent=1, ensure_ascii=False, default=str)
    block = bpy.data.texts.get("IVS Result") or bpy.data.texts.new("IVS Result")
    block.clear()
    block.write(f"# {title}\n\n{text}")
    bridge = get_bridge()
    bridge.last_result = {"title": title, "text": text}


def _repo_default():
    # the addon ships inside this repository at blender/iv_studio/
    candidate = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return candidate if os.path.exists(os.path.join(candidate, "out", "main", "mcp.js")) else ""


def _prefs():
    addon = bpy.context.preferences.addons.get(__package__)
    return addon.preferences if addon else None


# ---------------- connection ----------------


class IVS_OT_connect(bpy.types.Operator):
    bl_idname = "ivstudio.connect"
    bl_label = "Connect to Techlit Studio"
    bl_description = "Start Techlit Studio's server and connect (same data as the app)"

    def execute(self, context):
        bridge = get_bridge()
        prefs = _prefs()
        spec = find_server(
            custom_command=getattr(prefs, "custom_command", "") if prefs else "",
            repo_path=getattr(prefs, "repo_path", "") if prefs else "",
            extra_repo=_repo_default(),
        )
        if spec is None:
            message = "No Techlit Studio found. " + describe_search()
            _notice(message)
            self.report({"ERROR"}, "No Techlit Studio found — set its folder in the add-on preferences.")
            return {"CANCELLED"}
        data_dir = getattr(prefs, "data_dir", "") if prefs else ""
        if data_dir:
            spec.env["IV_STUDIO_DATA"] = bpy.path.abspath(data_dir)
        _notice(f"Connecting: {spec.label}… (this can take a moment the first time)")
        self.report({"INFO"}, f"Connecting: {spec.label}")
        bridge.connect(spec, on_done=lambda ok: _notice(bridge.status_detail))
        return {"FINISHED"}


class IVS_OT_disconnect(bpy.types.Operator):
    bl_idname = "ivstudio.disconnect"
    bl_label = "Disconnect"
    bl_description = "Stop the server connection (renders already queued keep going)"

    def execute(self, context):
        get_bridge().disconnect()
        _notice("Disconnected.")
        return {"FINISHED"}


class IVS_OT_refresh(bpy.types.Operator):
    bl_idname = "ivstudio.refresh"
    bl_label = "Refresh"
    bl_description = "Reload characters, voices, renders, films, image models and setup status"

    def execute(self, context):
        get_bridge().refresh_all()
        return {"FINISHED"}


# ---------------- shots ----------------


def _form_prompt(form):
    if form.use_text_block:
        return shotexport.prompt_from_text_block(form.text_block)
    return form.prompt.strip()


def _shot_args(scene):
    form = scene.ivs_shot
    args = {
        "engine": form.engine,
        "mode": form.mode,
        "prompt": _form_prompt(form),
        "character": form.character or "none",
        "seconds": form.seconds,
        "previews": form.previews,
        "seed": form.seed,
    }
    if form.engine != "seedance":
        args["aspect"] = form.aspect
        if form.speed and form.speed != "saved":
            args["speed"] = form.speed
        if form.megapixels > 0:
            args["megapixels"] = form.megapixels
        if form.steps > 0:
            args["steps"] = form.steps
        others = [c.strip() for c in (form.with_characters or "").split(",") if c.strip()]
        if others:
            args["with"] = others
    media = []
    if form.mode == "frames":
        if form.first_frame:
            media.append({"kind": "picture", "file": bpy.path.abspath(form.first_frame)})
        if form.last_frame:
            media.append({"kind": "picture", "file": bpy.path.abspath(form.last_frame)})
    else:
        for item in form.media:
            if item.file:
                media.append({"kind": item.kind, "file": bpy.path.abspath(item.file)})
    if media:
        args["media"] = media
    if form.voice_line:
        args["voiceLine"] = bpy.path.abspath(form.voice_line)
    if form.project_name:
        args["projectName"] = form.project_name
    return args


def _hunt_done(result):
    if not result["ok"]:
        _notice(f"Hunt failed: {result['error']}")
        _show_result("Hunt failed", result["text"] or result["error"])
        return
    bridge = get_bridge()
    value = result["value"] if isinstance(result["value"], dict) else {}
    job = value.get("job") if isinstance(value.get("job"), dict) else value
    job_id = bridge.absorb_job(job, fallback_label="Blender hunt")
    if job_id:
        bridge.last_previews_job = job_id
        _notice(f"Hunting — job {job_id} is in the Queue panel.")
    else:
        _notice("Hunt started.")
        _show_result("Hunt", result["value"] if result["value"] is not None else result["text"])


def _max_usd(value):
    if not isinstance(value, dict):
        return None
    for key in ("maxUsd", "usd", "max", "totalUsd", "priceUsd"):
        if isinstance(value.get(key), (int, float)):
            return float(value[key])
    return None


class IVS_OT_hunt(bpy.types.Operator):
    bl_idname = "ivstudio.hunt"
    bl_label = "Hunt"
    bl_description = "Render preview takes of this shot (the prompt checker runs first)"

    def execute(self, context):
        bridge = get_bridge()
        if bridge.status != "on":
            _notice("Connect first.")
            return {"CANCELLED"}
        args = _shot_args(context.scene)
        if not args["prompt"]:
            _notice("Write a prompt first (or point at a text block).")
            return {"CANCELLED"}
        if args["engine"] == "seedance":
            _notice("Pricing the Seedance render…")

            def priced(result):
                if not result["ok"]:
                    _notice(f"Could not price it: {result['error']}")
                    return
                value = result["value"] if isinstance(result["value"], dict) else {}
                bridge.pending_paid = {"tool": "generate_previews", "args": args, "price": value}
                bpy.ops.ivstudio.paid_confirm("INVOKE_DEFAULT")

            bridge.submit("price_shot", dict(args), on_done=priced)
            return {"FINISHED"}
        bridge.submit("generate_previews", args, on_done=_hunt_done)
        return {"FINISHED"}


class IVS_OT_paid_confirm(bpy.types.Operator):
    bl_idname = "ivstudio.paid_confirm"
    bl_label = "Paid render"
    bl_description = "Confirm a render that costs Comfy.org credits"

    def invoke(self, context, event):
        return context.window_manager.invoke_props_dialog(self, width=420)

    def draw(self, context):
        pending = get_bridge().pending_paid or {}
        price = pending.get("price") or {}
        usd = _max_usd(price)
        layout = self.layout
        layout.label(text="This render spends Comfy.org credits.", icon="ERROR")
        if usd is not None:
            layout.label(text=f"Price: up to ${usd:.2f}")
        else:
            layout.label(text="Price (from ComfyUI):")
        text = json.dumps(price, indent=1, default=str)[:800]
        for line in text.splitlines()[:12]:
            layout.label(text=line)

    def execute(self, context):
        bridge = get_bridge()
        pending, bridge.pending_paid = bridge.pending_paid, None
        if not pending:
            return {"CANCELLED"}
        args = dict(pending["args"])
        usd = _max_usd(pending.get("price"))
        if usd is not None:
            args["confirm_cost"] = usd
        if pending["tool"] == "generate_previews":
            bridge.submit("generate_previews", args, on_done=_hunt_done)
        else:
            bridge.submit(pending["tool"], args, on_done=lambda r: _finish_done(pending.get("label", "Render"), r))
        return {"FINISHED"}


class IVS_OT_prompt_block(bpy.types.Operator):
    bl_idname = "ivstudio.prompt_block"
    bl_label = "Prompt in a text block"
    bl_description = "Create/open the prompt text block and read the prompt from it"

    def execute(self, context):
        form = context.scene.ivs_shot
        name = form.text_block or "IVS Prompt"
        block = bpy.data.texts.get(name) or bpy.data.texts.new(name)
        if not block.as_string().strip() and form.prompt.strip():
            block.write(form.prompt)
        form.text_block = block.name
        form.use_text_block = True
        for window in context.window_manager.windows:
            for area in window.screen.areas:
                if area.type == "TEXT_EDITOR":
                    area.spaces.active.text = block
        _notice(f"Prompt lives in text block “{block.name}” — open it in any Text Editor.")
        return {"FINISHED"}


class IVS_OT_media_add(bpy.types.Operator):
    bl_idname = "ivstudio.media_add"
    bl_label = "Add reference"
    bl_description = "Add a reference picture, video or audio file to the shot"

    def execute(self, context):
        context.scene.ivs_shot.media.add()
        return {"FINISHED"}


class IVS_OT_media_remove(bpy.types.Operator):
    bl_idname = "ivstudio.media_remove"
    bl_label = "Remove reference"

    index: bpy.props.IntProperty(default=-1)

    def execute(self, context):
        media = context.scene.ivs_shot.media
        index = self.index if self.index >= 0 else context.scene.ivs_shot.media_index
        if 0 <= index < len(media):
            media.remove(index)
        return {"FINISHED"}


class IVS_OT_use_viewport_frame(bpy.types.Operator):
    bl_idname = "ivstudio.use_viewport_frame"
    bl_label = "Use current frame"
    bl_description = "Render the current frame with the scene camera and attach it to the shot"

    target: bpy.props.EnumProperty(items=[("FIRST", "First frame", ""), ("REF", "Reference", "")], default="FIRST")

    def execute(self, context):
        form = context.scene.ivs_shot
        path = os.path.join(roundtrip.session_dir(), f"frame_{context.scene.frame_current:05d}.png")
        try:
            roundtrip.render_still(path)
        except Exception as e:
            _notice(f"Render failed: {e}")
            return {"CANCELLED"}
        if self.target == "FIRST":
            form.first_frame = path
            if form.mode == "text":
                form.mode = "frames"
            _notice("Current frame is the shot's first frame.")
        else:
            item = form.media.add()
            item.kind = "picture"
            item.file = path
            if form.mode == "text":
                form.mode = "reference"
            _notice("Current frame added as a reference.")
        return {"FINISHED"}


class IVS_OT_finish_candidate(bpy.types.Operator):
    bl_idname = "ivstudio.finish_candidate"
    bl_label = "Finish take"
    bl_description = "Finish this take at full size (DLSS 5 or SeedVR2)"

    job_id: bpy.props.StringProperty()
    candidate: bpy.props.IntProperty(default=1, min=1, max=3)
    enhancer: bpy.props.EnumProperty(items=[("dlss", "DLSS 5", "Quick sharpen"), ("seedvr2", "SeedVR2", "Restores fine detail")], default="dlss")
    upscale2x: bpy.props.BoolProperty(name="RTX 2×", default=False)
    fps: bpy.props.EnumProperty(items=[("0", "Keep fps", ""), ("48", "48", ""), ("60", "60", ""), ("120", "120", "")], default="0")

    def invoke(self, context, event):
        return context.window_manager.invoke_props_dialog(self, width=320)

    def execute(self, context):
        bridge = get_bridge()
        args = {
            "jobId": self.job_id,
            "candidate": self.candidate,
            "enhancer": self.enhancer,
            "upscale2x": self.upscale2x,
            "fps": int(self.fps),
        }
        bridge.submit("finish_candidate", args, on_done=lambda r: _finish_done(f"Finish take {self.candidate}", r))
        return {"FINISHED"}


def _finish_done(label, result):
    if not result["ok"]:
        _notice(f"{label} failed: {result['error']}")
        _show_result(f"{label} failed", result["text"] or result["error"])
        return
    bridge = get_bridge()
    value = result["value"] if isinstance(result["value"], dict) else {}
    job = value.get("job") if isinstance(value.get("job"), dict) else value
    job_id = bridge.absorb_job(job, fallback_label=label)
    _notice(f"{label}: {'job ' + job_id + ' queued' if job_id else 'done'}.")
    if not job_id:
        _show_result(label, result["value"] if result["value"] is not None else result["text"])


class IVS_OT_cancel_job(bpy.types.Operator):
    bl_idname = "ivstudio.cancel_job"
    bl_label = "Cancel"
    bl_description = "Cancel this render"

    job_id: bpy.props.StringProperty()

    def execute(self, context):
        get_bridge().submit("cancel_job", {"jobId": self.job_id}, on_done=lambda r: _notice("Cancelled." if r["ok"] else f"Cancel failed: {r['error']}"))
        return {"FINISHED"}


# ---------------- images / audio ----------------


class IVS_OT_make_image(bpy.types.Operator):
    bl_idname = "ivstudio.make_image"
    bl_label = "Make picture"
    bl_description = "Render picture(s) with the picked image model"

    def execute(self, context):
        bridge = get_bridge()
        form = context.scene.ivs_image
        if not form.prompt.strip():
            _notice("Write a prompt first.")
            return {"CANCELLED"}
        args = {"model": form.model or form.family, "prompt": form.prompt.strip(), "mode": form.mode, "count": form.count, "aspect": form.aspect}
        if form.negative.strip():
            args["negative"] = form.negative.strip()
        if form.megapixels > 0:
            args["megapixels"] = form.megapixels
        if form.seed > 0:
            args["seed"] = form.seed
        if form.steps > 0:
            args["steps"] = form.steps
        refs = [bpy.path.abspath(item.file) for item in form.refs if item.file]
        if refs:
            args["refs"] = refs
        if not form.model and not form.family:
            _notice("Pick a model family first (the list is under the form).")
            return {"CANCELLED"}

        def done(result):
            if not result["ok"]:
                _notice(f"Picture failed: {result['error']}")
                _show_result("Picture failed", result["text"] or result["error"])
                return
            bridge2 = get_bridge()
            value = result["value"] if isinstance(result["value"], dict) else {}
            job = value.get("job") if isinstance(value.get("job"), dict) else value
            job_id = bridge2.absorb_job(job, fallback_label="Picture")
            _notice(f"Picture: {'job ' + job_id + ' queued' if job_id else 'done'}.")
            if not job_id:
                _show_result("Picture", result["value"] if result["value"] is not None else result["text"])
                bridge2.refresh_renders()

        bridge.submit("make_image", args, on_done=done)
        return {"FINISHED"}


class IVS_OT_use_family(bpy.types.Operator):
    bl_idname = "ivstudio.use_family"
    bl_label = "Use this family"

    family: bpy.props.StringProperty()
    model: bpy.props.StringProperty(default="")

    def execute(self, context):
        form = context.scene.ivs_image
        form.family = self.family
        form.model = self.model
        return {"FINISHED"}


class IVS_OT_speak_line(bpy.types.Operator):
    bl_idname = "ivstudio.speak_line"
    bl_label = "Speak it"
    bl_description = "Say this line in the picked voice (kept in Audio → Lines)"

    def execute(self, context):
        bridge = get_bridge()
        form = context.scene.ivs_audio
        if not form.speak_text.strip():
            _notice("Type a line first.")
            return {"CANCELLED"}
        args = {"text": form.speak_text.strip()}
        if form.voice and form.voice != "none":
            args["voiceId"] = form.voice
        elif form.voice_character and form.voice_character != "none":
            args["character"] = form.voice_character

        def done(result):
            if result["ok"]:
                _notice("Line spoken — it's in Audio → Lines and the Library.")
                _show_result("Spoken line", result["value"] if result["value"] is not None else result["text"])
                bridge.refresh_renders()
            else:
                _notice(f"Speak failed: {result['error']}")
                _show_result("Speak failed", result["text"] or result["error"])

        bridge.submit("speak_line", args, on_done=done, timeout=300)
        _notice("Speaking…")
        return {"FINISHED"}


class IVS_OT_make_music(bpy.types.Operator):
    bl_idname = "ivstudio.make_music"
    bl_label = "Make music"
    bl_description = "Make a song or instrumental on this PC"

    def execute(self, context):
        bridge = get_bridge()
        form = context.scene.ivs_audio
        if not form.music_caption.strip():
            _notice("Describe the style first.")
            return {"CANCELLED"}
        args = {"engine": form.music_engine, "caption": form.music_caption.strip(), "instrumental": form.instrumental}
        if form.music_lyrics.strip():
            args["lyrics"] = form.music_lyrics.strip()
        if form.music_seconds > 0:
            args["seconds"] = form.music_seconds

        def done(result):
            if result["ok"]:
                value = result["value"] if isinstance(result["value"], dict) else {}
                job = value.get("job") if isinstance(value.get("job"), dict) else value
                job_id = bridge.absorb_job(job, fallback_label="Music")
                _notice(f"Music: {'job ' + job_id + ' queued' if job_id else 'done'}.")
                if not job_id:
                    _show_result("Music", result["value"] if result["value"] is not None else result["text"])
                    bridge.refresh_renders()
            else:
                _notice(f"Music failed: {result['error']}")
                _show_result("Music failed", result["text"] or result["error"])

        bridge.submit("make_music", args, on_done=done)
        return {"FINISHED"}


# ---------------- library / import ----------------


class IVS_OT_import_render(bpy.types.Operator):
    bl_idname = "ivstudio.import_render"
    bl_label = "Import"
    bl_description = "Bring this render into Blender"

    path: bpy.props.StringProperty()
    url: bpy.props.StringProperty(default="")
    label: bpy.props.StringProperty(default="")
    mode: bpy.props.EnumProperty(items=[("IMAGE", "Image", ""), ("PLANE", "Plane", ""), ("VSE", "VSE strip", "")], default="VSE")

    def execute(self, context):
        bridge = get_bridge()

        def fetched(path, error):
            if error is not None:
                _notice(f"Could not get the file: {error}")
                return
            try:
                what = roundtrip.import_media(path, self.mode, self.label or os.path.basename(path))
                _notice(what)
            except Exception as e:
                _notice(f"Import failed: {e}")

        bridge.submit_fn(lambda: roundtrip.local_or_download(self.path, self.url), on_done=fetched)
        return {"FINISHED"}


class IVS_OT_open_path(bpy.types.Operator):
    bl_idname = "ivstudio.open_path"
    bl_label = "Show in folder"

    path: bpy.props.StringProperty()

    def execute(self, context):
        folder = self.path if os.path.isdir(self.path) else os.path.dirname(self.path)
        if not folder or not os.path.isdir(folder):
            _notice("That folder doesn't exist (a cloud render may not be on this PC).")
            return {"CANCELLED"}
        bpy.ops.wm.path_open(filepath=folder)
        return {"FINISHED"}


class IVS_OT_library_more(bpy.types.Operator):
    bl_idname = "ivstudio.library_more"
    bl_label = "Show more"

    def execute(self, context):
        context.window_manager.ivs_library_show += 20
        return {"FINISHED"}


# ---------------- Blender -> Shots ----------------


def _send_hunt(bridge, args, label):
    def done(result):
        if not result["ok"]:
            _notice(f"{label}: {result['error']}")
            _show_result(f"{label} failed", result["text"] or result["error"])
            return
        value = result["value"] if isinstance(result["value"], dict) else {}
        job = value.get("job") if isinstance(value.get("job"), dict) else value
        job_id = bridge.absorb_job(job, fallback_label=label)
        if job_id:
            bridge.last_previews_job = job_id
        _notice(f"{label}: hunting{' (job ' + job_id + ')' if job_id else ''}.")

    bridge.submit("generate_previews", args, on_done=done)


def _prepare_then_hunt(bridge, args, media_file, label):
    def prepared(result):
        path = media_file
        if result["ok"] and isinstance(result["value"], dict):
            path = result["value"].get("file") or result["value"].get("path") or media_file
        args["media"] = [{"kind": args["media"][0]["kind"], "file": path}]
        _send_hunt(bridge, args, label)

    bridge.submit("prepare_media", {"file": media_file, "fitH3": 1}, on_done=prepared)


def _send_one(scene, send_form, context_info, on_done=None):
    """Render this scene's previs and send one hunt. Main thread (render)."""
    bridge = get_bridge()
    form = scene.ivs_shot
    label = context_info["label"]
    try:
        if send_form.send_mode == "video":
            media_file = roundtrip.render_previs(scene, send_form.previs_engine, roundtrip.session_dir(), base=label)
        else:
            media_file = roundtrip.render_still(os.path.join(roundtrip.session_dir(), f"{label}_first.png"))
    except Exception as e:
        _notice(f"{label}: render failed: {e}")
        if on_done:
            on_done(False)
        return
    args = shotexport.build_args(context_info, form, media_file, "video" if send_form.send_mode == "video" else "picture")
    args["aspect"] = shotexport.closest_aspect(scene)
    _prepare_then_hunt(bridge, args, media_file, label)
    if on_done:
        on_done(True)


class IVS_OT_send_shot(bpy.types.Operator):
    bl_idname = "ivstudio.send_shot"
    bl_label = "Send shot to Techlit Studio"
    bl_description = "Render a previs from this scene's camera and hunt takes of it"

    def execute(self, context):
        bridge = get_bridge()
        if bridge.status != "on":
            _notice("Connect first.")
            return {"CANCELLED"}
        scene = context.scene
        if not scene.camera:
            _notice("This scene has no camera.")
            return {"CANCELLED"}
        info = shotexport.shot_context(scene)
        if not info["prompt"]:
            _notice("No prompt: write one in Create · Shot or the shot's text block.")
            return {"CANCELLED"}
        _notice(f"Rendering previs for {info['label']}…")
        _send_one(scene, scene.ivs_send, info)
        return {"FINISHED"}


class IVS_OT_send_all_shots(bpy.types.Operator):
    bl_idname = "ivstudio.send_all_shots"
    bl_label = "Send all shots"
    bl_description = "Hunt every shot camera in this scene (one previs render each)"

    def execute(self, context):
        bridge = get_bridge()
        if bridge.status != "on":
            _notice("Connect first.")
            return {"CANCELLED"}
        scene = context.scene
        cameras = [o for o in scene.objects if o.type == "CAMERA" and o.get("ivs_prompt_text")]
        if not cameras:
            _notice("No shot cameras here (cameras from a film export carry prompts).")
            return {"CANCELLED"}
        old_camera, old_start, old_end = scene.camera, scene.frame_start, scene.frame_end
        sent = 0
        try:
            for cam in cameras:
                scene.camera = cam
                start = None
                holder = shotexport._shot_holder(scene, cam.get("ivs_shot_id"))
                if holder is not None and holder.get("ivs_frame_start"):
                    start = int(holder["ivs_frame_start"])
                    seconds = float(cam.get("ivs_seconds") or 5)
                    scene.frame_start = start
                    scene.frame_end = start + max(1, int(round(seconds * scene.render.fps))) - 1
                info = shotexport.shot_context(scene)
                if info["prompt"]:
                    _send_one(scene, scene.ivs_send, info)
                    sent += 1
        finally:
            scene.camera, scene.frame_start, scene.frame_end = old_camera, old_start, old_end
        _notice(f"Sent {sent} shot(s) to Techlit Studio.")
        return {"FINISHED"}


# ---------------- film export ----------------


class IVS_OT_export_film(bpy.types.Operator):
    bl_idname = "ivstudio.export_film"
    bl_label = "Export film to Blender"
    bl_description = "One .blend per scene, with its shots, takes, cast, places, prompts and timeline"

    def execute(self, context):
        bridge = get_bridge()
        if bridge.status != "on":
            _notice("Connect first.")
            return {"CANCELLED"}
        form = context.scene.ivs_export
        if not form.film or form.film == "none":
            _notice("Pick a film (Refresh if the list is empty).")
            return {"CANCELLED"}
        _notice("Reading the film…")

        def got_film(result):
            if not result["ok"] or not isinstance(result["value"], dict):
                _notice(f"Could not read the film: {result['error']}")
                return
            film = result["value"]
            bridge.submit_fn(lambda: _prepare_film(bridge, film, form), on_done=lambda prep, err: _build_film(context, film, form, prep, err))

        bridge.submit("get_film", {"filmId": form.film}, on_done=got_film)
        return {"FINISHED"}


def _prepare_film(bridge, film, form):
    """Worker: shot list text, optional animatic, media copies. Returns plain data."""
    prep = {"shotlist": "", "animatic": None, "mappings": {}}
    try:
        listed = bridge.client.call_tool("export_shot_list", {"filmId": film.get("id"), "format": "md"}, timeout=120)
        value = listed.get("value")
        prep["shotlist"] = value.get("text") if isinstance(value, dict) else (listed.get("text") or "")
    except Exception:
        pass
    if form.make_animatic:
        try:
            made = bridge.client.call_tool("make_animatic", {"filmId": film.get("id")}, timeout=900)
            value = made.get("value")
            if made.get("ok") and isinstance(value, dict):
                prep["animatic"] = value.get("file") or value.get("path")
        except Exception:
            pass
    faces = filmexport.cast_face_map(film, get_bridge().characters)
    film["_cast_faces"] = faces
    root = filmexport.film_root(form.out_dir, film.get("name"))
    for index, scene_data in enumerate(film.get("scenes") or []):
        if not form.copy_media:
            prep["mappings"][index] = {}
            continue
        files = filmexport.scene_media_files(film, scene_data, faces)
        scene_dir = os.path.join(root, f"Scene_{index + 1:02d}_{filmexport.safe_name(scene_data.get('heading'))}")
        prep["mappings"][index] = filmexport.copy_scene_media(files, scene_dir)
    return prep


def _build_film(context, film, form, prep, error):
    if error is not None:
        _notice(f"Export failed while preparing: {error}")
        return
    root = filmexport.film_root(form.out_dir, film.get("name"))
    filmexport.write_film_root(film, root, (prep or {}).get("shotlist") or "")
    summaries = []
    characters = get_bridge().characters
    for index, scene_data in enumerate(film.get("scenes") or []):
        scene_dir = os.path.join(root, f"Scene_{index + 1:02d}_{filmexport.safe_name(scene_data.get('heading'))}")
        try:
            summaries.append(filmexport.build_scene_blend(film, scene_data, index, scene_dir, (prep or {}).get("mappings", {}).get(index, {}), characters))
        except Exception as e:
            summaries.append({"scene": scene_data.get("heading"), "error": str(e)})
    animatic = (prep or {}).get("animatic")
    if animatic and os.path.exists(animatic):
        try:
            import shutil

            shutil.copy2(animatic, os.path.join(root, "animatic.mp4"))
        except Exception:
            pass
    lines = [f"Exported to {root}"]
    for s in summaries:
        if "error" in s:
            lines.append(f"• {s['scene']}: failed — {s['error']}")
        else:
            lines.append(f"• {s['scene']}: {s['shots']} shots, {s['placed']} on the timeline → {os.path.basename(s['blend'])}")
    _show_result("Film export", "\n".join(lines))
    _notice(lines[0])
    if form.open_after and summaries and summaries[0].get("blend"):
        bpy.ops.wm.open_mainfile(filepath=summaries[0]["blend"])


# ---------------- tool runner ----------------


class IVS_OT_tool_pick(bpy.types.Operator):
    bl_idname = "ivstudio.tool_pick"
    bl_label = "Use this tool"

    name: bpy.props.StringProperty()

    def execute(self, context):
        bridge = get_bridge()
        runner = context.window_manager.ivs_tools
        tool = next((t for t in bridge.tools if t.get("name") == self.name), None)
        if not tool:
            return {"CANCELLED"}
        runner.selected = tool["name"]
        runner.args.clear()
        schema = tool.get("inputSchema") or {}
        required = set(schema.get("required") or [])
        for key, prop in (schema.get("properties") or {}).items():
            item = runner.args.add()
            item.name = key
            item.required = key in required
            item.description = (prop.get("description") or "")[:400]
            enum = prop.get("enum")
            kind = prop.get("type")
            if enum:
                item.kind = "enum"
                item.choices = ", ".join(str(v) for v in enum)
            elif kind in ("integer", "number", "boolean", "string"):
                item.kind = kind
                item.choices = ""
            else:
                item.kind = "json"
                item.choices = ""
            default = prop.get("default")
            item.value = "" if default is None else (json.dumps(default) if isinstance(default, (list, dict)) else str(default))
        _notice(f"{tool['name']}: fill the form and Run.")
        return {"FINISHED"}


class IVS_OT_tool_run(bpy.types.Operator):
    bl_idname = "ivstudio.tool_run"
    bl_label = "Run tool"
    bl_description = "Call this Techlit Studio tool with the form's arguments"

    def execute(self, context):
        bridge = get_bridge()
        if bridge.status != "on":
            _notice("Connect first.")
            return {"CANCELLED"}
        runner = context.window_manager.ivs_tools
        if not runner.selected:
            _notice("Pick a tool first.")
            return {"CANCELLED"}
        args, problem = _parse_args(runner)
        if problem:
            _notice(problem)
            return {"CANCELLED"}
        name = runner.selected
        _notice(f"Running {name}…")

        def done(result):
            title = f"{name} {'failed' if not result['ok'] else 'result'}"
            _show_result(title, result["value"] if result["value"] is not None else (result["text"] or result["error"]))
            if result["ok"]:
                value = result["value"] if isinstance(result["value"], dict) else {}
                job = value.get("job") if isinstance(value.get("job"), dict) else value
                get_bridge().absorb_job(job, fallback_label=name)
            _notice(title)

        bridge.submit(name, args, on_done=done, timeout=900)
        return {"FINISHED"}


def _parse_args(runner):
    args = {}
    for item in runner.args:
        raw = (item.value or "").strip()
        if not raw:
            if item.required and item.kind != "boolean":
                return None, f"“{item.name}” is required."
            continue
        try:
            if item.kind == "integer":
                args[item.name] = int(float(raw))
            elif item.kind == "number":
                args[item.name] = float(raw)
            elif item.kind == "boolean":
                low = raw.lower()
                if low in ("true", "1", "yes", "on"):
                    args[item.name] = True
                elif low in ("false", "0", "no", "off"):
                    args[item.name] = False
                else:
                    return None, f"“{item.name}”: true or false, not “{raw}”."
            elif item.kind == "json":
                args[item.name] = json.loads(raw)
            else:
                args[item.name] = raw
        except (ValueError, json.JSONDecodeError) as e:
            return None, f"“{item.name}”: {e}"
    extra = (runner.extra_json or "").strip()
    if extra:
        try:
            more = json.loads(extra)
            if not isinstance(more, dict):
                return None, "Extra JSON must be an object, like {\"force\": true}."
            args.update(more)
        except json.JSONDecodeError as e:
            return None, f"Extra JSON: {e}"
    return args, None


class IVS_OT_tool_copy(bpy.types.Operator):
    bl_idname = "ivstudio.tool_copy"
    bl_label = "Copy result"

    def execute(self, context):
        result = get_bridge().last_result
        if not result:
            return {"CANCELLED"}
        context.window_manager.clipboard = result["text"]
        _notice("Result copied.")
        return {"FINISHED"}


# ---------------- bundle round trip: Export to IV Studio ----------------


class IVS_OT_export_to_studio(bpy.types.Operator):
    bl_idname = "ivstudio.export_to_studio"
    bl_label = "Export to IV Studio"
    bl_description = "Render any missing shot clips into the bundle's out folder and attach them to their shots as guidance videos — Film it then follows your camera move and blocking"

    def execute(self, context):
        bridge = get_bridge()
        if bridge.status != "on":
            _notice("Connect first.")
            return {"CANCELLED"}
        scene = context.scene
        bundle = scene.get("ivs_bundle")
        film_id = scene.get("ivs_film_id")
        if not bundle or not film_id:
            _notice("This file didn't come from an IV Studio bundle (no ivs_bundle on the scene). Use Send shot instead.")
            return {"CANCELLED"}
        # render the shots that have no clip yet, with the scene's own settings (your set, your engine)
        out_dir = os.path.join(bundle, "out")
        os.makedirs(out_dir, exist_ok=True)
        cams = [o for o in scene.objects if o.type == "CAMERA" and o.get("ivs_shot_id")]
        if not cams:
            _notice("No shot cameras here (they carry ivs_shot_id).")
            return {"CANCELLED"}
        old_cam, old_start, old_end, old_path = scene.camera, scene.frame_start, scene.frame_end, scene.render.filepath
        rendered = 0
        try:
            for cam in cams:
                label = str(cam.get("ivs_label") or cam.name)
                name = f"shot_{label.replace('.', '_')}.mp4"
                if os.path.exists(os.path.join(out_dir, name)):
                    continue
                scene.camera = cam
                scene.frame_start = int(cam.get("ivs_frame_start") or scene.frame_start)
                scene.frame_end = int(cam.get("ivs_frame_end") or scene.frame_end)
                scene.render.filepath = os.path.join(out_dir, name)
                _notice(f"Rendering {label}…")
                bpy.ops.render.render(animation=True)
                rendered += 1
        finally:
            scene.camera, scene.frame_start, scene.frame_end, scene.render.filepath = old_cam, old_start, old_end, old_path

        def done(result):
            if not result["ok"]:
                _notice(f"Export to IV Studio failed: {result['error']}")
                _show_result("Export to IV Studio failed", result["text"] or result["error"])
                return
            value = result["value"] if isinstance(result["value"], dict) else {}
            attached = value.get("attached") or []
            missed = value.get("missed") or []
            _notice(
                f"Exported to IV Studio: {len(attached)} guidance clip{'s' if len(attached) != 1 else ''} attached"
                + (f" ({rendered} rendered now)" if rendered else "")
                + (f", {len(missed)} matched no shot ({', '.join(missed)})" if missed else "")
                + ". Film it follows them now."
            )
            _show_result("Export to IV Studio", json.dumps(value, indent=1))

        bridge.submit("attach_guidance", {"filmId": film_id, "bundleDir": bundle}, on_done=done, timeout=600)
        return {"FINISHED"}


CLASSES = [
    IVS_OT_connect,
    IVS_OT_disconnect,
    IVS_OT_refresh,
    IVS_OT_hunt,
    IVS_OT_paid_confirm,
    IVS_OT_prompt_block,
    IVS_OT_media_add,
    IVS_OT_media_remove,
    IVS_OT_use_viewport_frame,
    IVS_OT_finish_candidate,
    IVS_OT_cancel_job,
    IVS_OT_make_image,
    IVS_OT_use_family,
    IVS_OT_speak_line,
    IVS_OT_make_music,
    IVS_OT_import_render,
    IVS_OT_open_path,
    IVS_OT_library_more,
    IVS_OT_send_shot,
    IVS_OT_send_all_shots,
    IVS_OT_export_film,
    IVS_OT_export_to_studio,
    IVS_OT_tool_pick,
    IVS_OT_tool_run,
    IVS_OT_tool_copy,
]


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
