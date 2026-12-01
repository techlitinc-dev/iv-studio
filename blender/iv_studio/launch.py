# Finds a Techlit Studio MCP server to drive: the installed app, a dev checkout
# of this repository, or a command the user typed. Pure standard library.
import os
import shlex
import sys

APP_NAMES = ("Techlit Studio", "IV Studio")


class ServerSpec:
    def __init__(self, command, env=None, label=""):
        self.command = list(command)
        self.env = dict(env or {})
        self.label = label

    def __repr__(self):
        return f"ServerSpec({self.label}: {' '.join(self.command)})"


def _exists(path):
    return bool(path) and os.path.exists(path)


def _split_command(text):
    text = (text or "").strip()
    if not text:
        return None
    if os.name == "nt":
        parts = shlex.split(text, posix=False)
        return [p.strip('"').strip("'") for p in parts]
    return shlex.split(text)


def _electron_binary(repo):
    dist = os.path.join(repo, "node_modules", "electron", "dist")
    if sys.platform == "darwin":
        return os.path.join(dist, "Electron.app", "Contents", "MacOS", "Electron")
    if os.name == "nt":
        return os.path.join(dist, "electron.exe")
    return os.path.join(dist, "electron")


def repo_spec(repo):
    """A dev checkout: electron binary from node_modules, server from out/main."""
    mcp = os.path.join(repo, "out", "main", "mcp.js")
    binary = _electron_binary(repo)
    if _exists(mcp) and _exists(binary):
        return ServerSpec([binary, mcp], {"ELECTRON_RUN_AS_NODE": "1"}, f"dev checkout {repo}")
    return None


def packaged_spec(binary, asar_root, label):
    mcp = os.path.join(asar_root, "out", "main", "mcp.js")
    if _exists(binary) and _exists(mcp):
        return ServerSpec([binary, mcp], {"ELECTRON_RUN_AS_NODE": "1"}, label)
    return None


def windows_specs():
    local = os.environ.get("LOCALAPPDATA", "")
    pf = os.environ.get("ProgramFiles", r"C:\Program Files")
    specs = []
    for root in {os.path.join(local, "Programs"), pf}:
        for name in APP_NAMES:
            base = os.path.join(root, name)
            spec = packaged_spec(
                os.path.join(base, f"{name}.exe"),
                os.path.join(base, "resources", "app.asar"),
                f"installed app ({base})",
            )
            if spec:
                specs.append(spec)
    return specs


def macos_specs():
    specs = []
    for root in ("/Applications", os.path.expanduser("~/Applications")):
        for name in APP_NAMES:
            base = os.path.join(root, f"{name}.app")
            spec = packaged_spec(
                os.path.join(base, "Contents", "MacOS", name),
                os.path.join(base, "Contents", "Resources", "app.asar"),
                f"installed app ({base})",
            )
            if spec:
                specs.append(spec)
    return specs


def data_dirs():
    """The app's data folder under both its names (productName and appId-era)."""
    if sys.platform == "darwin":
        base = os.path.expanduser("~/Library/Application Support")
    elif os.name == "nt":
        base = os.environ.get("APPDATA", "")
    else:
        base = os.environ.get("XDG_CONFIG_HOME", os.path.expanduser("~/.config"))
    return [os.path.join(base, name) for name in APP_NAMES]


def data_dir():
    for candidate in data_dirs():
        if os.path.isdir(candidate):
            return candidate
    return data_dirs()[0]


def linux_specs():
    # The app rewrites <data folder>/mcp-start.sh on every start when it runs as
    # an AppImage: it mounts the AppImage, runs its bundled server and unmounts.
    specs = []
    for folder in data_dirs():
        starter = os.path.join(folder, "mcp-start.sh")
        if _exists(starter):
            specs.append(ServerSpec(["/bin/sh", starter], {}, f"AppImage ({starter})"))
    return specs


def dev_checkout_specs(home=None):
    """A built checkout of this repository in a usual place: ~/iv-studio,
    ~/Documents/<anything>/iv-studio and so on."""
    home = home or os.path.expanduser("~")
    roots = [home]
    for name in ("Documents", "Projects", "projects", "dev", "Dev", "code", "Code", "src", "work", "apps", "Apps"):
        path = os.path.join(home, name)
        if os.path.isdir(path):
            roots.append(path)
    seen = set()
    for root in roots:
        candidates = [os.path.join(root, "iv-studio")]
        try:
            candidates += [os.path.join(root, child, "iv-studio") for child in os.listdir(root)]
        except OSError:
            pass
        for repo in candidates:
            if repo in seen:
                continue
            seen.add(repo)
            spec = repo_spec(repo)
            if spec:
                return [spec]
    return []


def find_server(custom_command="", repo_path="", extra_repo=""):
    """Search order: the user's own command, an explicit dev checkout, the repo
    this addon ships in, the installed app, then a built checkout in a usual
    place. Returns a ServerSpec or None."""
    parts = _split_command(custom_command)
    if parts:
        env = {}
        if any(p.endswith("mcp.js") for p in parts) and not any("ELECTRON_RUN_AS_NODE" in p for p in parts):
            env["ELECTRON_RUN_AS_NODE"] = "1"
        return ServerSpec(parts, env, "custom command")
    if repo_path:
        spec = repo_spec(os.path.expanduser(repo_path))
        if spec:
            return spec
    if extra_repo:
        spec = repo_spec(extra_repo)
        if spec:
            return spec
    if os.name == "nt":
        found = windows_specs()
    elif sys.platform == "darwin":
        found = macos_specs()
    else:
        found = linux_specs()
    if found:
        return found[0]
    scanned = dev_checkout_specs()
    return scanned[0] if scanned else None


def describe_search():
    return (
        "Looked for: a custom command (add-on preferences), a dev checkout "
        "(out/main/mcp.js plus node_modules/electron) in the usual places, the installed "
        "Techlit Studio app, and the AppImage starter script in the data folder. Set the "
        "checkout or command in the add-on's preferences (Edit > Preferences > Add-ons > Techlit Studio)."
    )
