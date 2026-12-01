# Property groups: the state behind the addon's panels. Forms live on the
# Scene (per .blend file); the tool runner and UI state live on the
# WindowManager (per Blender window).
import bpy
from bpy.props import (
    BoolProperty,
    CollectionProperty,
    EnumProperty,
    FloatProperty,
    IntProperty,
    PointerProperty,
    StringProperty,
)

from .bridge import get_bridge

ASPECTS = [("16:9", "16:9", ""), ("9:16", "9:16", ""), ("1:1", "1:1", ""), ("4:3", "4:3", ""), ("3:4", "3:4", ""), ("3:2", "3:2", ""), ("2:3", "2:3", ""), ("21:9", "21:9", "")]


def character_items(self, context):
    items = [("none", "No character", "")]
    for c in get_bridge().characters:
        items.append((c.get("id", ""), c.get("name", c.get("id", "?")), c.get("trigger", "")))
    return items


def voice_items(self, context):
    items = []
    for v in get_bridge().voices:
        items.append((v.get("id", ""), v.get("name", v.get("id", "?")), v.get("kind", "")))
    return items or [("none", "No voices yet", "")]


def film_items(self, context):
    items = []
    for f in get_bridge().films:
        label = f.get("name", f.get("id", "?"))
        detail = f"{f.get('scenes', 0)} scenes · {f.get('shots', 0)} shots"
        items.append((f.get("id", ""), label, detail))
    return items or [("none", "No films found", "")]


class IVS_MediaItem(bpy.types.PropertyGroup):
    kind: EnumProperty(items=[("picture", "Picture", ""), ("video", "Video", ""), ("audio", "Audio", "")], default="picture")
    file: StringProperty(subtype="FILE_PATH")


class IVS_FileItem(bpy.types.PropertyGroup):
    file: StringProperty(subtype="FILE_PATH")


class IVS_ShotForm(bpy.types.PropertyGroup):
    engine: EnumProperty(
        items=[("h3", "MiniMax H3", "On this PC, free"), ("ltx", "LTX 2.5", "Quicker, good for cartoons; text or frames only"), ("seedance", "Seedance 2.5", "On Comfy.org credits, priced first")],
        default="h3",
    )
    mode: EnumProperty(
        items=[("text", "Text", "Prompt only"), ("frames", "First / last frame", ""), ("reference", "References", "Pictures, videos or audio guide the shot"), ("continue", "Continue", "Carry on from a video")],
        default="text",
    )
    prompt: StringProperty(name="Prompt", default="")
    use_text_block: BoolProperty(name="From text block", default=False, description="Read the prompt from a Text datablock (better for long prompts)")
    text_block: StringProperty(name="Text block", default="IVS Prompt")
    character: EnumProperty(items=character_items)
    with_characters: StringProperty(name="Also in shot", default="", description="Comma-separated character ids that join as face pictures")
    aspect: EnumProperty(items=ASPECTS, default="16:9")
    seconds: FloatProperty(name="Seconds", default=5.0, min=1.0, max=30.0)
    previews: IntProperty(name="Takes", default=2, min=1, max=3)
    speed: EnumProperty(
        items=[("saved", "Saved preset", "The one saved in Settings → Your PC"), ("quality", "Quality", ""), ("balanced", "Balanced", ""), ("fast", "Fast", ""), ("low", "Low memory", "")],
        default="saved",
    )
    megapixels: FloatProperty(name="Preview MP", default=0.0, min=0.0, max=2.5, description="0: from the speed preset")
    seed: IntProperty(name="Seed", default=4242, min=0)
    steps: IntProperty(name="Steps", default=0, min=0, max=20, description="0: from the speed preset")
    voice_line: StringProperty(name="Voice line", subtype="FILE_PATH", default="")
    first_frame: StringProperty(name="First frame", subtype="FILE_PATH", default="")
    last_frame: StringProperty(name="Last frame", subtype="FILE_PATH", default="")
    media: CollectionProperty(type=IVS_MediaItem)
    media_index: IntProperty(default=0)
    project_name: StringProperty(name="Group as", default="", description="Shots made here are grouped under this name in Techlit Studio")


class IVS_ImageForm(bpy.types.PropertyGroup):
    mode: EnumProperty(items=[("generate", "Generate", ""), ("edit", "Edit", "Change reference pictures")], default="generate")
    family: StringProperty(name="Family", default="", description="Model family id, e.g. qwen, zimage, sdxl (see the list in the panel)")
    model: StringProperty(name="Model", default="", description="A model file from the family; empty picks the family's default")
    prompt: StringProperty(name="Prompt", default="")
    negative: StringProperty(name="Negative", default="")
    refs: CollectionProperty(type=IVS_FileItem)
    aspect: EnumProperty(items=ASPECTS, default="1:1")
    megapixels: FloatProperty(name="MP", default=0.0, min=0.0, max=16.0, description="0: the family's default")
    count: IntProperty(name="Count", default=1, min=1, max=4)
    seed: IntProperty(name="Seed", default=0, min=0, description="0 picks one at random")
    steps: IntProperty(name="Steps", default=0, min=0, max=60, description="0: the family's default")


class IVS_AudioForm(bpy.types.PropertyGroup):
    speak_text: StringProperty(name="Line", default="")
    voice: EnumProperty(items=voice_items)
    voice_character: EnumProperty(items=character_items)
    music_engine: EnumProperty(items=[("minimax", "MiniMax Music 3", "Full songs"), ("ace", "ACE-Step 1.5", "A draft in seconds")], default="minimax")
    music_caption: StringProperty(name="Style", default="")
    music_lyrics: StringProperty(name="Lyrics", default="")
    music_seconds: IntProperty(name="Seconds", default=0, min=0, max=300, description="0: the lyrics decide")
    instrumental: BoolProperty(name="Instrumental", default=False)
    sound_desc: StringProperty(name="Sound", default="")


class IVS_ArgItem(bpy.types.PropertyGroup):
    name: StringProperty()
    kind: StringProperty()  # string | integer | number | boolean | enum | json
    required: BoolProperty(default=False)
    description: StringProperty()
    choices: StringProperty()  # enum values, comma separated
    value: StringProperty()


class IVS_ToolRunner(bpy.types.PropertyGroup):
    filter: StringProperty(name="Filter", default="")
    selected: StringProperty(name="Tool", default="")
    args: CollectionProperty(type=IVS_ArgItem)
    extra_json: StringProperty(name="Extra JSON", default="", description='More arguments as a JSON object, e.g. {"force": true}')


class IVS_ExportForm(bpy.types.PropertyGroup):
    film: EnumProperty(items=film_items)
    out_dir: StringProperty(name="Folder", subtype="DIR_PATH", default="//")
    copy_media: BoolProperty(name="Copy media", default=True, description="Copy the scene's videos and pictures next to its .blend (portable, uses more disk); off references Techlit Studio's files")
    make_animatic: BoolProperty(name="Animatic", default=False, description="Also render the storyboard animatic into the film folder (takes a little while)")
    open_after: BoolProperty(name="Open first scene", default=False, description="Open Scene 01's .blend when the export finishes (replaces the current file)")


class IVS_SendForm(bpy.types.PropertyGroup):
    previs_engine: EnumProperty(
        items=[("BLENDER_WORKBENCH", "Workbench", "Fast greybox previs"), ("BLENDER_EEVEE_NEXT", "Eevee", "Looks closer to final, slower")],
        default="BLENDER_WORKBENCH",
    )
    send_mode: EnumProperty(
        items=[("video", "Previs video", "The shot renders in References mode following your previs clip"), ("first_frame", "First frame", "The shot opens on a rendered still")],
        default="video",
    )
    previews: IntProperty(name="Takes", default=2, min=1, max=3)
    include_faces: BoolProperty(name="Face pictures", default=True, description="Attach the cast's face pictures as references")


CLASSES = [
    IVS_MediaItem,
    IVS_FileItem,
    IVS_ShotForm,
    IVS_ImageForm,
    IVS_AudioForm,
    IVS_ArgItem,
    IVS_ToolRunner,
    IVS_ExportForm,
    IVS_SendForm,
]


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.ivs_shot = PointerProperty(type=IVS_ShotForm)
    bpy.types.Scene.ivs_image = PointerProperty(type=IVS_ImageForm)
    bpy.types.Scene.ivs_audio = PointerProperty(type=IVS_AudioForm)
    bpy.types.Scene.ivs_export = PointerProperty(type=IVS_ExportForm)
    bpy.types.Scene.ivs_send = PointerProperty(type=IVS_SendForm)
    bpy.types.WindowManager.ivs_tools = PointerProperty(type=IVS_ToolRunner)
    bpy.types.WindowManager.ivs_library_filter = StringProperty(default="", name="Search")
    bpy.types.WindowManager.ivs_library_show = IntProperty(default=20)
    bpy.types.WindowManager.ivs_notice = StringProperty(default="")


def unregister():
    del bpy.types.WindowManager.ivs_notice
    del bpy.types.WindowManager.ivs_library_show
    del bpy.types.WindowManager.ivs_library_filter
    del bpy.types.WindowManager.ivs_tools
    del bpy.types.Scene.ivs_send
    del bpy.types.Scene.ivs_export
    del bpy.types.Scene.ivs_audio
    del bpy.types.Scene.ivs_image
    del bpy.types.Scene.ivs_shot
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
