# The IV Studio sidebar in the 3D viewport (press N). Panels read the bridge's
# caches; everything redraws when the bridge's timer lands new data.
import bpy

from .bridge import ACTIVE, get_bridge

CATEGORY = "IV Studio"


def _connected():
    return get_bridge().status == "on"


def _status_icon():
    return {"on": "CHECKMARK", "starting": "TIME", "error": "ERROR"}.get(get_bridge().status, "RADIOBUT_OFF")


class IVS_PT_root(bpy.types.Panel):
    bl_label = "Techlit Studio"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = CATEGORY

    def draw(self, context):
        import textwrap

        layout = self.layout
        bridge = get_bridge()
        box = layout.box()
        box.label(text={"on": "Connected", "starting": "Connecting…", "error": "Connection failed", "off": "Not connected"}[bridge.status], icon=_status_icon())
        for line in textwrap.wrap(bridge.status_detail, 44)[:4]:
            box.label(text=line)
        if bridge.status == "on":
            row = box.row(align=True)
            row.operator("ivstudio.refresh", icon="FILE_REFRESH")
            row.operator("ivstudio.disconnect", icon="CANCEL")
        elif bridge.status != "starting":
            box.operator("ivstudio.connect", icon="LINKED")
            box.label(text="Server not found? Set its folder in the", icon="INFO")
            box.label(text="add-on's preferences, then Connect.")
        wm = context.window_manager
        if wm.ivs_notice:
            for line in textwrap.wrap(wm.ivs_notice, 44)[:4]:
                layout.label(text=line, icon="INFO")


class IVSChild:
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = CATEGORY
    bl_parent_id = "IVS_PT_root"

    @classmethod
    def poll(cls, context):
        return _connected()


class IVS_PT_create(IVSChild, bpy.types.Panel):
    bl_label = "Create · Shot"

    def draw(self, context):
        layout = self.layout
        form = context.scene.ivs_shot
        col = layout.column(align=True)
        col.prop(form, "engine", text="")
        col.prop(form, "mode", text="")
        col.prop(form, "character", text="")
        row = col.row(align=True)
        row.prop(form, "use_text_block", text="")
        sub = row.row(align=True)
        sub.enabled = form.use_text_block
        sub.prop(form, "text_block", text="")
        row.operator("ivstudio.prompt_block", text="", icon="GREASEPENCIL")
        if not form.use_text_block:
            col.prop(form, "prompt", text="")
        grid = col.grid_flow(columns=3, even_columns=True, align=True)
        grid.prop(form, "aspect", text="")
        grid.prop(form, "seconds", text="")
        grid.prop(form, "previews", text="")
        grid = col.grid_flow(columns=3, even_columns=True, align=True)
        if form.engine != "seedance":
            grid.prop(form, "speed", text="")
        grid.prop(form, "seed", text="")
        col.prop(form, "project_name", text="")

        if form.mode == "frames":
            box = layout.box()
            box.label(text="Frames")
            box.prop(form, "first_frame", text="First")
            box.prop(form, "last_frame", text="Last")
        elif form.mode in ("reference", "continue"):
            box = layout.box()
            row = box.row(align=True)
            row.label(text="References")
            row.operator("ivstudio.media_add", text="", icon="ADD")
            for i, item in enumerate(form.media):
                row = box.row(align=True)
                row.prop(item, "kind", text="")
                row.prop(item, "file", text="")
                row.operator("ivstudio.media_remove", text="", icon="REMOVE").index = i

        row = layout.row(align=True)
        row.operator("ivstudio.use_viewport_frame", text="Frame as first", icon="RENDER_STILL").target = "FIRST"
        row.operator("ivstudio.use_viewport_frame", text="Frame as ref", icon="RENDER_STILL").target = "REF"
        layout.prop(context.scene.ivs_shot, "voice_line", text="Voice line")
        layout.operator("ivstudio.hunt", icon="PLAY")


class IVS_PT_takes(IVSChild, bpy.types.Panel):
    bl_label = "Takes"

    def draw(self, context):
        layout = self.layout
        bridge = get_bridge()
        job = bridge.jobs.get(bridge.last_previews_job or "")
        if not job:
            layout.label(text="Hunt a shot and its takes land here.", icon="INFO")
            return
        layout.label(text=f"{job['label']} — {job['status']}{' · ' + job['progress'] if job['progress'] else ''}", icon="TIME" if job["status"] in ACTIVE else "CHECKMARK")
        previews = [o for o in (job.get("outputs") or []) if o.get("kind") in ("preview", "final", None)]
        if not previews:
            for other in bridge.recent_jobs(4):
                if other["id"] != job["id"] and other.get("outputs"):
                    previews = other["outputs"]
                    break
        for out in previews:
            path = out.get("path") or ""
            label = out.get("label") or f"take {out.get('candidate', '?')}"
            row = layout.row(align=True)
            row.label(text=label[:28], icon="FILE_MOVIE" if path.endswith(".mp4") else "FILE")
            for mode, icon in (("VSE", "SEQ_STRIP"), ("PLANE", "MESH_PLANE"), ("IMAGE", "IMAGE_DATA")):
                op = row.operator("ivstudio.import_render", text="", icon=icon)
                op.path, op.url, op.label, op.mode = path, out.get("url") or "", label, mode
            if job["kind"] == "previews" and out.get("candidate"):
                op = row.operator("ivstudio.finish_candidate", text="", icon="CHECKMARK")
                op.job_id, op.candidate = job["id"], int(out["candidate"])


class IVS_PT_image(IVSChild, bpy.types.Panel):
    bl_label = "Create · Image"

    def draw(self, context):
        layout = self.layout
        form = context.scene.ivs_image
        bridge = get_bridge()
        families = (bridge.image_models or {}).get("families") or []
        if families:
            box = layout.box()
            for fam in families:
                row = box.row(align=True)
                ready = fam.get("ready")
                row.label(text=f"{fam.get('label', fam.get('id'))}", icon="CHECKMARK" if ready else "ERROR")
                op = row.operator("ivstudio.use_family", text="Use")
                op.family = fam.get("id", "")
                models = fam.get("models") or []
                op.model = models[0].get("file", models[0]) if models and isinstance(models[0], dict) else (models[0] if models else "")
        col = layout.column(align=True)
        col.prop(form, "mode", text="")
        col.prop(form, "family", text="Family")
        col.prop(form, "model", text="Model")
        col.prop(form, "prompt", text="")
        if form.mode == "edit":
            col.prop(form, "negative", text="")
        grid = col.grid_flow(columns=3, even_columns=True, align=True)
        grid.prop(form, "aspect", text="")
        grid.prop(form, "count", text="")
        grid.prop(form, "seed", text="")
        layout.operator("ivstudio.make_image", icon="IMAGE_DATA")


class IVS_PT_audio(IVSChild, bpy.types.Panel):
    bl_label = "Audio"

    def draw(self, context):
        layout = self.layout
        form = context.scene.ivs_audio
        box = layout.box()
        box.label(text="Speak a line", icon="USER")
        col = box.column(align=True)
        col.prop(form, "voice", text="")
        col.prop(form, "voice_character", text="")
        col.prop(form, "speak_text", text="")
        box.operator("ivstudio.speak_line", icon="PLAY")
        box = layout.box()
        box.label(text="Music", icon="FILE_SOUND")
        col = box.column(align=True)
        col.prop(form, "music_engine", text="")
        col.prop(form, "music_caption", text="")
        col.prop(form, "music_lyrics", text="")
        row = col.row(align=True)
        row.prop(form, "music_seconds", text="")
        row.prop(form, "instrumental", text="")
        box.operator("ivstudio.make_music", icon="PLAY")


class IVS_PT_export(IVSChild, bpy.types.Panel):
    bl_label = "Film ⇄ Blender"

    def draw(self, context):
        layout = self.layout
        scene = context.scene
        # the one-click way home; always visible (the operator says what's missing when there's no link)
        box = layout.box()
        if scene.get("ivs_bundle"):
            box.label(text="This file came from an IV Studio bundle", icon="FILE_BLEND")
        else:
            box.label(text="No bundle link in this scene (Import builds one)", icon="INFO")
        box.operator("ivstudio.export_to_studio", icon="EXPORT")
        form = scene.ivs_export
        box = layout.box()
        box.label(text="Export film → scene .blends", icon="OUTLINER")
        col = box.column(align=True)
        col.prop(form, "film", text="")
        col.prop(form, "out_dir", text="")
        row = col.row(align=True)
        row.prop(form, "copy_media", text="")
        row.prop(form, "make_animatic", text="")
        col.prop(form, "open_after", text="")
        box.operator("ivstudio.export_film", icon="EXPORT")

        send = context.scene.ivs_send
        box = layout.box()
        box.label(text="Blender → Shots (hunt from this scene)", icon="CAMERA_DATA")
        col = box.column(align=True)
        col.prop(send, "previs_engine", text="")
        col.prop(send, "send_mode", text="")
        col.prop(send, "previews", text="")
        row = box.row(align=True)
        row.operator("ivstudio.send_shot", icon="RENDER_ANIMATION")
        row.operator("ivstudio.send_all_shots", icon="RENDER_ANIMATION")


class IVS_PT_queue(IVSChild, bpy.types.Panel):
    bl_label = "Queue"

    def draw(self, context):
        layout = self.layout
        bridge = get_bridge()
        jobs = bridge.recent_jobs(10)
        if not jobs:
            layout.label(text="Nothing rendering.", icon="CHECKMARK")
            return
        for job in jobs:
            row = layout.row(align=True)
            icon = {"success": "CHECKMARK", "error": "ERROR", "cancelled": "CANCEL"}.get(job["status"], "TIME")
            text = f"{job['label'][:30]} — {job['status']}"
            if job["status"] in ACTIVE and job["progress"]:
                text += f" · {job['progress']}"
            row.label(text=text, icon=icon)
            if job["status"] in ACTIVE:
                row.operator("ivstudio.cancel_job", text="", icon="X").job_id = job["id"]
            elif job.get("outputs"):
                first = job["outputs"][0]
                op = row.operator("ivstudio.import_render", text="", icon="IMPORT")
                op.path, op.url, op.label, op.mode = first.get("path") or "", first.get("url") or "", job["label"], "VSE"


class IVS_PT_library(IVSChild, bpy.types.Panel):
    bl_label = "Library"

    def draw(self, context):
        layout = self.layout
        bridge = get_bridge()
        wm = context.window_manager
        row = layout.row(align=True)
        row.prop(wm, "ivs_library_filter", text="", icon="VIEWZOOM")
        row.operator("ivstudio.refresh", text="", icon="FILE_REFRESH")
        needle = (wm.ivs_library_filter or "").lower()
        items = [r for r in bridge.renders if needle in (r.get("label") or "").lower()]
        if not items:
            layout.label(text="Nothing yet — hunt a shot or make a picture.", icon="INFO")
            return
        show = wm.ivs_library_show
        for item in items[:show]:
            box = layout.box()
            row = box.row(align=True)
            row.label(text=(item.get("label") or "?")[:36], icon="FILE_MOVIE" if (item.get("path") or "").endswith(".mp4") else "FILE")
            row.label(text=(item.get("at") or "")[:10])
            row = box.row(align=True)
            for mode, icon, text in (("VSE", "SEQ_STRIP", "VSE"), ("PLANE", "MESH_PLANE", "Plane"), ("IMAGE", "IMAGE_DATA", "Image")):
                op = row.operator("ivstudio.import_render", text=text, icon=icon)
                op.path, op.url, op.label, op.mode = item.get("path") or "", item.get("url") or "", item.get("label") or "", mode
            row.operator("ivstudio.open_path", text="", icon="FILE_FOLDER").path = item.get("path") or ""
        if len(items) > show:
            layout.operator("ivstudio.library_more", text=f"Show more ({len(items) - show} left)")


class IVS_PT_tools(IVSChild, bpy.types.Panel):
    bl_label = "All tools"

    def draw(self, context):
        layout = self.layout
        bridge = get_bridge()
        runner = context.window_manager.ivs_tools
        layout.prop(runner, "filter", text="", icon="VIEWZOOM")
        needle = (runner.filter or "").lower()
        matches = [t for t in bridge.tools if needle in t.get("name", "").lower() or needle in (t.get("description") or "").lower()]
        box = layout.box()
        for tool in matches[:12]:
            row = box.row(align=True)
            row.label(text=tool["name"], icon="TOOL_SETTINGS")
            row.operator("ivstudio.tool_pick", text="Use").name = tool["name"]
        if len(matches) > 12:
            box.label(text=f"…and {len(matches) - 12} more — type to narrow.")
        if not runner.selected:
            return
        tool = next((t for t in bridge.tools if t.get("name") == runner.selected), None)
        box = layout.box()
        box.label(text=runner.selected, icon="PLAY")
        if tool:
            desc = (tool.get("description") or "")[:160]
            if desc:
                box.label(text=desc)
        col = box.column(align=True)
        for item in runner.args:
            row = col.row(align=True)
            label = item.name + (" *" if item.required else "")
            sub = row.row(align=True)
            sub.prop(item, "value", text=label)
            if item.kind == "enum" and item.choices:
                row.label(text=f"[{item.choices[:40]}]")
            elif item.kind in ("json",):
                row.label(text="(JSON)")
        box.prop(runner, "extra_json", text="")
        row = box.row(align=True)
        row.operator("ivstudio.tool_run", icon="PLAY")
        row.operator("ivstudio.tool_copy", icon="COPYDOWN")
        layout.label(text="Full results land in the “IVS Result” text block.", icon="INFO")


CLASSES = [
    IVS_PT_root,
    IVS_PT_create,
    IVS_PT_takes,
    IVS_PT_image,
    IVS_PT_audio,
    IVS_PT_export,
    IVS_PT_queue,
    IVS_PT_library,
    IVS_PT_tools,
]


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
