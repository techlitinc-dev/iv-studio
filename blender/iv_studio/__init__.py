# Techlit Studio for Blender: the whole studio — shots, takes, finishes,
# pictures, voices, music, films — inside Blender, driven over MCP by the same
# service code the Techlit Studio app runs on. See blender/README.md.
import atexit

import bpy
from bpy.props import BoolProperty, StringProperty

from . import operators, panels, props
from .bridge import get_bridge

bl_info = {
    "name": "Techlit Studio",
    "author": "Infinite Variance",
    "version": (1, 0, 1),
    "blender": (4, 1, 0),
    "location": "3D Viewport > Sidebar (N) > Techlit Studio",
    "description": "Make AI films without leaving Blender: shots, takes, finishes, pictures, voices, music and whole films, driven by your own Techlit Studio",
    "doc_url": "https://github.com/hollisorg/iv-studio/tree/main/blender",
    "category": "Video",
}


class IVS_AddonPreferences(bpy.types.AddonPreferences):
    bl_idname = __package__

    repo_path: StringProperty(
        name="Dev checkout",
        subtype="DIR_PATH",
        default="",
        description="A Techlit Studio source folder (with out/main/mcp.js and node_modules/electron). Usually found by itself",
    )
    custom_command: StringProperty(
        name="Custom command",
        default="",
        description="Start the server yourself, e.g. /path/to/electron /path/to/mcp.js — overrides everything else",
    )
    data_dir: StringProperty(
        name="Data folder",
        subtype="DIR_PATH",
        default="",
        description="Techlit Studio's data folder, when it isn't the default one (empty: share the app's data)",
    )
    auto_connect: BoolProperty(name="Connect when Blender starts", default=True)

    def draw(self, context):
        layout = self.layout
        layout.prop(self, "repo_path")
        layout.prop(self, "custom_command")
        layout.prop(self, "data_dir")
        layout.prop(self, "auto_connect")
        layout.label(text="Techlit Studio itself must be installed (or a dev checkout built) — the add-on drives it.", icon="INFO")


def _auto_connect():
    prefs = bpy.context.preferences.addons.get(__package__)
    if prefs and prefs.preferences.auto_connect and get_bridge().status == "off":
        bpy.ops.ivstudio.connect()
    return None


def _on_exit():
    get_bridge().disconnect(silent=True)


def register():
    props.register()
    operators.register()
    panels.register()
    bpy.utils.register_class(IVS_AddonPreferences)
    atexit.register(_on_exit)
    if bpy.app.timers.is_registered(_auto_connect):
        bpy.app.timers.unregister(_auto_connect)
    bpy.app.timers.register(_auto_connect, first_interval=1.5)


def unregister():
    if bpy.app.timers.is_registered(_auto_connect):
        bpy.app.timers.unregister(_auto_connect)
    get_bridge().disconnect(silent=True)
    bpy.utils.unregister_class(IVS_AddonPreferences)
    panels.unregister()
    operators.unregister()
    props.unregister()
