# Minimal MCP (Model Context Protocol) stdio client, standard library only.
# Speaks newline-delimited JSON-RPC 2.0 with the Techlit Studio MCP server
# (out/main/mcp.js run under ELECTRON_RUN_AS_NODE=1), the same server Claude
# Desktop and Codex use, so Blender sees the same projects, jobs and data as
# the Techlit Studio window. No bpy imports here: this module is testable with
# a plain python3.
import json
import os
import subprocess
import threading
import time
from collections import deque

PROTOCOL_VERSION = "2025-06-18"
CLIENT_INFO = {"name": "iv-studio-blender", "version": "1.0.0"}


class MCPError(Exception):
    def __init__(self, message, *, tool_error=False, payload=None):
        super().__init__(message)
        self.tool_error = tool_error
        self.payload = payload


class MCPClient:
    def __init__(self, command, env=None, cwd=None):
        self.command = list(command)
        self.env = dict(env or {})
        self.cwd = cwd
        self.proc = None
        self._next_id = 0
        self._pending = {}
        self._pending_lock = threading.Lock()
        self._write_lock = threading.Lock()
        self._reader = None
        self._stderr_drain = None
        self.stderr_tail = deque(maxlen=40)
        self.notifications = deque(maxlen=100)
        self.server_info = {}
        self.alive = False

    def start(self, timeout=60):
        env = dict(os.environ)
        env.update(self.env)
        kwargs = {}
        if os.name == "nt":
            kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        self.proc = subprocess.Popen(
            self.command,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=self.cwd,
            env=env,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            **kwargs,
        )
        self.alive = True
        self._reader = threading.Thread(target=self._read_loop, daemon=True, name="ivs-mcp-reader")
        self._reader.start()
        self._stderr_drain = threading.Thread(target=self._stderr_loop, daemon=True, name="ivs-mcp-stderr")
        self._stderr_drain.start()
        result = self.request(
            "initialize",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": CLIENT_INFO,
            },
            timeout=timeout,
        )
        self.server_info = result.get("serverInfo") or {}
        self.notify("notifications/initialized")
        return self

    def _stderr_loop(self):
        try:
            for line in self.proc.stderr:
                self.stderr_tail.append(line.rstrip())
        except Exception:
            pass

    def _read_loop(self):
        try:
            for line in self.proc.stdout:
                line = line.strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                self._dispatch(msg)
        except Exception:
            pass
        finally:
            self.alive = False
            self._fail_all(MCPError("The Techlit Studio server stopped."))

    def _dispatch(self, msg):
        if "id" in msg and ("result" in msg or "error" in msg):
            with self._pending_lock:
                slot = self._pending.pop(msg["id"], None)
            if slot is not None:
                slot["response"] = msg
                slot["event"].set()
            return
        if "id" in msg and "method" in msg:
            # A server-to-client request (ping, sampling, elicitation...). Answer
            # ping; refuse the rest so the server never hangs waiting on us.
            if msg["method"] == "ping":
                self._send({"jsonrpc": "2.0", "id": msg["id"], "result": {}})
            else:
                self._send(
                    {
                        "jsonrpc": "2.0",
                        "id": msg["id"],
                        "error": {"code": -32601, "message": f"Blender client does not support {msg['method']}"},
                    }
                )
            return
        if "method" in msg:
            self.notifications.append(msg)

    def _fail_all(self, exc):
        with self._pending_lock:
            pending, self._pending = self._pending, {}
        for slot in pending.values():
            slot["error"] = exc
            slot["event"].set()

    def _send(self, msg):
        data = json.dumps(msg) + "\n"
        with self._write_lock:
            if not self.proc or self.proc.stdin is None:
                raise MCPError("The Techlit Studio server is not running.")
            try:
                self.proc.stdin.write(data)
                self.proc.stdin.flush()
            except (BrokenPipeError, OSError) as e:
                self.alive = False
                raise MCPError(f"Could not reach the Techlit Studio server: {e}")

    def request(self, method, params=None, timeout=300):
        if not self.alive:
            raise MCPError("The Techlit Studio server is not running.")
        with self._pending_lock:
            self._next_id += 1
            rid = self._next_id
            slot = {"event": threading.Event(), "response": None, "error": None}
            self._pending[rid] = slot
        self._send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}})
        if not slot["event"].wait(timeout):
            with self._pending_lock:
                self._pending.pop(rid, None)
            raise MCPError(f"{method} timed out after {timeout}s.")
        if slot["error"] is not None:
            raise slot["error"]
        msg = slot["response"]
        if "error" in msg:
            err = msg["error"] or {}
            raise MCPError(err.get("message") or f"{method} failed", payload=err)
        return msg.get("result") or {}

    def notify(self, method, params=None):
        try:
            self._send({"jsonrpc": "2.0", "method": method, "params": params or {}})
        except MCPError:
            pass

    def list_tools(self, timeout=120):
        tools, cursor = [], None
        while True:
            params = {"cursor": cursor} if cursor else {}
            result = self.request("tools/list", params, timeout=timeout)
            tools.extend(result.get("tools") or [])
            cursor = result.get("nextCursor")
            if not cursor:
                return tools

    def call_tool(self, name, arguments=None, timeout=600):
        """Returns {ok, value, text, error}. value is structuredContent when the
        server sends it, else the text content parsed as JSON when possible."""
        try:
            result = self.request(
                "tools/call", {"name": name, "arguments": arguments or {}}, timeout=timeout
            )
        except MCPError as e:
            if e.tool_error:
                raise
            return {"ok": False, "value": None, "text": str(e), "error": str(e)}
        content = result.get("content") or []
        text = "\n".join(c.get("text", "") for c in content if isinstance(c, dict) and c.get("type") == "text")
        value = result.get("structuredContent")
        if value is None and text:
            try:
                value = json.loads(text)
            except ValueError:
                value = None
        if result.get("isError"):
            return {"ok": False, "value": value, "text": text, "error": text or "Tool call failed."}
        return {"ok": True, "value": value, "text": text, "error": None}

    def close(self):
        self.alive = False
        proc, self.proc = self.proc, None
        if proc is None:
            return
        try:
            if proc.stdin:
                proc.stdin.close()
        except Exception:
            pass
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        self._fail_all(MCPError("The Techlit Studio server was closed."))


def wait_for(predicate, timeout, interval=0.1):
    end = time.time() + timeout
    while time.time() < end:
        if predicate():
            return True
        time.sleep(interval)
    return predicate()
