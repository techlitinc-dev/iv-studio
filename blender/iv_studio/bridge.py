# Owns the MCP client inside Blender. Worker threads do the blocking I/O; a
# bpy.app.timers callback drains finished calls on the main thread, so no
# worker ever touches bpy. Panels read the caches below after each redraw.
import queue
import threading
import time
import traceback

import bpy

from .mcp_client import MCPClient, MCPError

ACTIVE = ("queued", "running", "pending", "started")


class Bridge:
    def __init__(self):
        self.client = None
        self.spec = None
        self.status = "off"  # off | starting | on | error
        self.status_detail = "Not connected."
        self.server_info = {}
        self.tools = []
        self.characters = []
        self.voices = []
        self.renders = []
        self.films = []
        self.image_models = {}
        self.setup = None
        self.jobs = {}
        self.job_order = []
        self.last_previews_job = None
        self.last_result = None
        self.pending_paid = None
        self._results = queue.Queue()
        self._timers_on = False
        self._poll_busy = False
        self._closed = False
        self._drain_cb = self._drain_timer
        self._poll_cb = self._poll_timer

    # ---------- lifecycle ----------

    def connect(self, spec, on_done=None):
        if self.status == "starting":
            return
        self.disconnect(silent=True)
        self.spec = spec
        self.status = "starting"
        self.status_detail = f"Starting {spec.label}…"
        self._ensure_timers()

        def work():
            client = MCPClient(spec.command, env=spec.env)
            try:
                client.start(timeout=90)
                tools = client.list_tools()
            except Exception as e:
                tail = " | ".join(list(client.stderr_tail)[-3:])
                if tail:
                    e = f"{e} — server said: {tail}"
                self._post(lambda: self._connected(None, spec, e, on_done))
                return
            self._post(lambda: self._connected(client, spec, None, on_done, tools))

        threading.Thread(target=work, daemon=True, name="ivs-connect").start()

    def _connected(self, client, spec, error, on_done, tools=None):
        if error is not None:
            tail = ""
            self.status = "error"
            self.status_detail = f"{error}{tail}"
            self.client = None
        else:
            self.client = client
            self.tools = tools or []
            self.status = "on"
            name = (client.server_info or {}).get("name", "Techlit Studio")
            version = (client.server_info or {}).get("version", "")
            self.status_detail = f"Connected to {name} {version} · {len(self.tools)} tools"
            self.refresh_all()
        redraw_all()
        if on_done:
            on_done(self.status == "on")

    def disconnect(self, silent=False):
        client, self.client = self.client, None
        if client is not None:
            try:
                client.close()
            except Exception:
                pass
        if not silent:
            self.status = "off"
            self.status_detail = "Not connected."
            redraw_all()

    # ---------- calling ----------

    def submit(self, name, args=None, on_done=None, timeout=600):
        """Call an MCP tool. on_done(result) runs on the main thread with
        result = {ok, value, text, error}."""
        client = self.client
        if client is None or self.status != "on":
            result = {"ok": False, "value": None, "text": "Not connected.", "error": "Not connected."}
            if on_done:
                self._post(lambda: on_done(result))
            return

        def work():
            try:
                result = client.call_tool(name, args or {}, timeout=timeout)
            except Exception as e:
                result = {"ok": False, "value": None, "text": str(e), "error": str(e)}
            if on_done:
                self._post(lambda: on_done(result))

        threading.Thread(target=work, daemon=True, name=f"ivs-call-{name}").start()

    def submit_fn(self, fn, on_done=None):
        """Run fn() in a worker (downloads, file probes). on_done((value, error))."""
        def work():
            try:
                self._post(lambda: on_done(fn(), None))
            except Exception as e:
                traceback.print_exc()
                if on_done:
                    self._post(lambda: on_done(None, e))

        threading.Thread(target=work, daemon=True, name="ivs-fn").start()

    # ---------- refreshes ----------

    def refresh_all(self):
        self.refresh_setup()
        self.refresh_characters()
        self.refresh_voices()
        self.refresh_renders()
        self.refresh_image_models()
        self.refresh_films()

    def refresh_films(self):
        def done(r):
            value = r["value"]
            if r["ok"]:
                items = value.get("items") if isinstance(value, dict) else value
                self.films = items if isinstance(items, list) else []
                redraw_all()

        self.submit("list_films", on_done=done)

    def refresh_setup(self):
        self.submit("check_setup", on_done=lambda r: self._store("setup", r, "setup"))

    def refresh_characters(self):
        def done(r):
            if r["ok"] and isinstance(r["value"], dict):
                self.characters = r["value"].get("items") or []
                redraw_all()

        self.submit("list_characters", on_done=done)

    def refresh_voices(self):
        def done(r):
            if r["ok"] and isinstance(r["value"], dict):
                self.voices = r["value"].get("items") or []
                redraw_all()

        self.submit("list_voices", on_done=done)

    def refresh_renders(self, limit=60):
        def done(r):
            if r["ok"] and isinstance(r["value"], dict):
                self.renders = r["value"].get("items") or []
                redraw_all()

        self.submit("list_renders", {"limit": limit}, on_done=done)

    def refresh_image_models(self):
        def done(r):
            value = r["value"] if isinstance(r["value"], dict) else None
            if value:
                self.image_models = value
                redraw_all()

        self.submit("list_image_models", on_done=done)

    def _store(self, attr, result, label):
        if result["ok"]:
            setattr(self, attr, result["value"])
        else:
            self.status_detail = f"{label}: {result['error']}"
        redraw_all()

    # ---------- jobs ----------

    def register_job(self, job_id, label, kind="render"):
        if not job_id:
            return
        self.jobs[job_id] = {
            "id": job_id,
            "label": label or job_id,
            "kind": kind,
            "status": "queued",
            "progress": "",
            "outputs": [],
            "error": None,
            "started": time.time(),
        }
        if job_id not in self.job_order:
            self.job_order.append(job_id)
        redraw_all()

    def active_jobs(self):
        return [self.jobs[i] for i in self.job_order if self.jobs[i]["status"] in ACTIVE]

    def recent_jobs(self, count=12):
        return [self.jobs[i] for i in self.job_order][::-1][:count]

    def absorb_job(self, value, fallback_label=""):
        """Register/update a job from a tool result that returns a job object."""
        if not isinstance(value, dict):
            return None
        job_id = value.get("id") or value.get("jobId")
        if not job_id:
            return None
        if job_id not in self.jobs:
            self.register_job(job_id, value.get("name") or fallback_label or job_id, value.get("kind") or "render")
        self._apply_job(value)
        return job_id

    def _apply_job(self, value):
        job_id = value.get("id") or value.get("jobId")
        job = self.jobs.get(job_id)
        if not job:
            return
        status = (value.get("status") or job["status"] or "").lower()
        job["status"] = status or job["status"]
        progress = value.get("progress")
        if isinstance(progress, dict):
            value_n, max_n = progress.get("value"), progress.get("max")
            label = progress.get("label") or progress.get("step") or ""
            job["progress"] = f"{label} {value_n}/{max_n}".strip() if value_n is not None else str(label)
        outputs = value.get("outputs")
        if isinstance(outputs, list):
            job["outputs"] = outputs
        if value.get("error"):
            job["error"] = value["error"]
        if job["status"] not in ACTIVE and job["kind"] == "previews":
            self.refresh_renders()

    def poll_jobs(self):
        if self._poll_busy or self.client is None:
            return
        active = self.active_jobs()
        if not active:
            return
        self._poll_busy = True
        ids = [j["id"] for j in active]

        def done(results):
            self._poll_busy = False
            for result in results:
                if result["ok"] and isinstance(result["value"], dict):
                    self._apply_job(result["value"])
            redraw_all()

        def work():
            results = []
            for job_id in ids:
                try:
                    results.append(self.client.call_tool("get_job", {"jobId": job_id}, timeout=60))
                except Exception as e:
                    results.append({"ok": False, "value": None, "text": str(e), "error": str(e)})
            self._post(lambda: done(results))

        threading.Thread(target=work, daemon=True, name="ivs-poll").start()

    # ---------- timers ----------

    def _ensure_timers(self):
        if self._timers_on:
            return
        self._timers_on = True
        if not bpy.app.timers.is_registered(self._drain_cb):
            bpy.app.timers.register(self._drain_cb, first_interval=0.1, persistent=True)
        if not bpy.app.timers.is_registered(self._poll_cb):
            bpy.app.timers.register(self._poll_cb, first_interval=2.0, persistent=True)

    def _drain_timer(self):
        if self.status == "off":
            self._timers_on = False
            return None
        ran = False
        while True:
            try:
                callback = self._results.get_nowait()
            except queue.Empty:
                break
            try:
                callback()
            except Exception:
                traceback.print_exc()
            ran = True
        if ran:
            redraw_all()
        return 0.15

    def _poll_timer(self):
        if self.status == "off":
            self._timers_on = False
            return None
        try:
            self.poll_jobs()
        except Exception:
            traceback.print_exc()
        return 2.0

    def _post(self, callback):
        self._results.put(callback)


def redraw_all():
    try:
        wm = bpy.context.window_manager
        for window in wm.windows:
            for area in window.screen.areas:
                area.tag_redraw()
    except Exception:
        pass


_BRIDGE = None


def get_bridge():
    global _BRIDGE
    if _BRIDGE is None:
        _BRIDGE = Bridge()
    return _BRIDGE
