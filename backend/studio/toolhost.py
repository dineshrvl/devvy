"""Onboarded tools: the engine side of devvy-tool.json (manifest version 2).

A tool is a folder with devvy-tool.json, a frontend and a backend in any language
(docs/guide/onboard-a-tool.md). The engine keeps a library of the tools added on this computer,
launches their backends and speaks the contract with them:

- command:   the program gets {devvy, tool, inputs, options, outputDir} as JSON on stdin and prints
             {outputs} | {files} | {error} as JSON on stdout. File inputs are [{name, path}].
- http:      a local service the engine starts (`start`, PORT and DEVVY_TOOL_TOKEN set, 127.0.0.1)
             or a remote one (`url`, only to the hosts the manifest lists, no redirects). GET /health,
             optional GET /devvy/manifest, POST /run. File inputs are [{name, base64}]. A
             text/event-stream reply is read for its `result` event.
- container: `docker|podman run` with the port published on 127.0.0.1 only, a memory and process
             cap, all capabilities dropped; then as http.
- none:      client-side JavaScript; the app runs it in its sandbox, never the engine.

Safety: nothing runs before the person trusts the tool (trust.json holds the fingerprint of what
they saw: publisher, command, hosts, image, secrets, runtimes; any change asks again). Backends get
the engine's environment without its credentials, plus the variables the manifest declares and the
secrets it declares (and only those). Every run has a time limit; commands and services get a
memory cap (RLIMIT_DATA on Linux and macOS; containers get --memory). Never on the public server or a
remote runner (toolhost_routes.py refuses, public_guard.py never serves the area).

Library: <data dir>/tools/index.json. A folder with a minimal tool.json (the folder convention) is
read through the manifest `devvy-tool build` wrote to .devvy/devvy-tool.json; the engine never builds
or infers anything. Folders added with `dev` (devvy-tool dev, Add from a folder)
are used in place, so edits apply at once (and a changed manifest asks for trust again); zips, Git
repositories and bare manifests are copied into <data dir>/tools/<id>/<version>/.
"""
from __future__ import annotations

import atexit
import base64
import hashlib
import io
import json
import os
import re
import secrets as pysecrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import urlparse

WINDOWS = os.name == "nt"
MANIFEST_FILE = "devvy-tool.json"
MAX_ZIP = 200 * 1024 * 1024
MAX_ZIP_FILES = 5000
MAX_BUNDLE = 2_000_000
MAX_REPLY_FILES = 50 * 1024 * 1024
IDLE_STOP_S = 15 * 60

SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{1,47}$")
SEMVER = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$")
ENV_NAME = re.compile(r"^[A-Z_][A-Z0-9_]{0,63}$")
HEADER = re.compile(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$")
IMAGE = re.compile(r"^[a-z0-9][a-z0-9._/-]*(:[\w][\w.-]{0,127})?(@sha256:[a-f0-9]{64})?$")
REQUIREMENT = re.compile(r"^([a-z]+)\s*(?:(>=|<=|==|=|>|<|\^|~)\s*(\d+(?:\.\d+){0,2}))?$")
RUNTIMES = ("python", "node", "java", "go", "dotnet", "deno", "bun", "ruby", "php", "docker", "podman", "git")
BACKENDS = ("none", "command", "http", "container")
FRONTENDS = ("form", "webapp", "view")


class ToolError(Exception):
    """A problem to show the person as it is. `status` is the HTTP status for the routes."""

    def __init__(self, message: str, status: int = 400, code: str = ""):
        super().__init__(message)
        self.status = status
        self.code = code


# ------------------------------------------------------------------------------------------ manifest

def safe_rel(p: Any) -> bool:
    if not isinstance(p, str) or not p or len(p) > 300 or "\0" in p or "\\" in p:
        return False
    if p.startswith("/") or re.match(r"^[A-Za-z]:", p):
        return False
    return ".." not in p.split("/")


def host_allowed(netloc: str, hosts: List[str]) -> bool:
    h = netloc.lower()
    bare = re.sub(r":\d+$", "", h)
    for raw in hosts or []:
        x = str(raw).lower()
        if x.startswith("*."):
            if bare.endswith("." + re.sub(r":\d+$", "", x[2:])):
                return True
        elif (":" in x and x == h) or x == bare:
            return True
    return False


def _argv_ok(v: Any) -> bool:
    if not isinstance(v, list) or not v or len(v) > 50 or not all(isinstance(a, str) and len(a) <= 2000 and "\0" not in a for a in v):
        return False
    first = v[0]
    if not first.strip():
        return False
    return not ("/" in first or "\\" in first) or safe_rel(first[2:] if first.startswith("./") else first)


def check_manifest(data: Any, files: Optional[set] = None) -> Tuple[Optional[Dict[str, Any]], List[str]]:
    """The engine's check of a manifest: everything that decides what runs, where it connects and
    what it gets. (The full rules, for authors, are tools/devvy-tool/lib/manifest.mjs and the JSON
    Schema; both are stricter about presentation fields.) Returns (manifest with defaults, issues)."""
    issues: List[str] = []
    bad = lambda path, why: issues.append(f"{path}: {why}")  # noqa: E731
    if not isinstance(data, dict):
        return None, ["file: must be a JSON object"]
    if data.get("manifestVersion") != 2:
        bad("manifestVersion", "must be 2")
    if not isinstance(data.get("id"), str) or not SLUG.match(data["id"]):
        bad("id", "is required: 2 to 48 lowercase letters, digits and -")
    if not isinstance(data.get("name"), str) or not data["name"].strip() or len(data["name"]) > 80:
        bad("name", "is required (at most 80 characters)")
    if not isinstance(data.get("version"), str) or not SEMVER.match(data["version"]):
        bad("version", "is required: semver such as 1.0.0")
    owner = data.get("owner")
    if owner is not None and not (isinstance(owner, dict) and isinstance(owner.get("name"), str) and owner["name"].strip()):
        bad("owner.name", "is required when owner is given")
    named: List[Tuple[str, str]] = []
    f = data.get("frontend") or {"type": "form"}
    if not isinstance(f, dict) or f.get("type") not in FRONTENDS:
        bad("frontend.type", "must be form, webapp or view")
        f = {"type": "form"}
    if f.get("type") == "webapp":
        if not safe_rel(f.get("entry")) or not re.search(r"\.html?$", f.get("entry", ""), re.I):
            bad("frontend.entry", "must be an .html file in the tool folder")
        else:
            named.append(("frontend.entry", f["entry"].removeprefix("./")))
    b = data.get("backend")
    if b is None:
        if f.get("type") != "view":
            bad("backend", "is required")
        b = {"type": "none"}
    if not isinstance(b, dict) or b.get("type") not in BACKENDS:
        bad("backend.type", "must be none, command, http or container")
        b = {"type": "none"}
    out: Dict[str, Any] = {"type": b["type"]}
    if b["type"] != "none":
        out["timeoutSeconds"] = _num(b, "timeoutSeconds", 1, 600, 60, issues)
        out["memoryMB"] = _num(b, "memoryMB", 32, 16384, 2048, issues)
        env = b.get("env") or {}
        if not isinstance(env, dict) or not all(isinstance(k, str) and ENV_NAME.match(k) and not k.startswith("DEVVY_") and isinstance(v, str) for k, v in env.items()):
            bad("backend.env", "must be UPPER_CASE names (not DEVVY_…) with string values")
            env = {}
        if b.get("env") is not None:
            out["env"] = env
        sec = []
        for i, s in enumerate(b.get("secrets") or []):
            if not isinstance(s, dict) or not isinstance(s.get("name"), str) or not ENV_NAME.match(s["name"]) or s["name"].startswith("DEVVY_"):
                bad(f"backend.secrets[{i}].name", "must be an UPPER_CASE name (not DEVVY_…)")
                continue
            if s.get("header") is not None and not (isinstance(s["header"], str) and HEADER.match(s["header"])):
                bad(f"backend.secrets[{i}].header", "must be a header name")
            sec.append({"name": s["name"], "variable": s.get("variable") or s["name"], "header": s.get("header"),
                        "prefix": s.get("prefix") if isinstance(s.get("prefix"), str) else "", "required": s.get("required") is True})
        out["secrets"] = sec
    if b["type"] == "none" and b.get("script") is not None:
        if not safe_rel(b["script"]):
            bad("backend.script", "must be a .js file in the tool folder")
        else:
            out["script"] = b["script"].removeprefix("./")
            named.append(("backend.script", out["script"]))
    if b["type"] == "command":
        for k in ("command", "commandWindows"):
            if b.get(k) is not None:
                if _argv_ok(b[k]):
                    out[k] = b[k]
                else:
                    bad(f"backend.{k}", "must be the program and its arguments; a program path must be inside the tool folder")
        if "command" not in out and "backend.command" not in " ".join(issues):
            bad("backend.command", "is required")
        if b.get("cwd") is not None:
            out["cwd"] = _cwd(b, issues)
    if b["type"] == "http":
        hosts = [h.lower() for h in (b.get("hosts") or []) if isinstance(h, str)]
        if hosts:
            out["hosts"] = hosts
        out["healthPath"] = b.get("healthPath") if isinstance(b.get("healthPath"), str) and re.match(r"^/[\w./-]{0,200}$", b["healthPath"]) else "/health"
        if b.get("start") is not None and b.get("url") is not None:
            bad("backend.start", "give start or url, not both")
        elif b.get("start") is not None:
            for k in ("start", "startWindows"):
                if b.get(k) is not None:
                    if _argv_ok(b[k]):
                        out[k] = b[k]
                    else:
                        bad(f"backend.{k}", "must be the program and its arguments; a program path must be inside the tool folder")
            if b.get("cwd") is not None:
                out["cwd"] = _cwd(b, issues)
            out["startTimeoutSeconds"] = _num(b, "startTimeoutSeconds", 1, 300, 30, issues)
        elif isinstance(b.get("url"), str):
            u = urlparse(b["url"])
            local = u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1", "::1")
            if u.username or u.password or not (u.scheme == "https" or local) or not u.netloc:
                bad("backend.url", "must be an https:// address (or http://localhost)")
            elif not host_allowed(u.netloc, hosts):
                bad("backend.hosts", f"must list {u.netloc}, the host of the url")
            else:
                out["url"] = b["url"].rstrip("/")
        else:
            bad("backend.start", "is required (or url for a remote service)")
    if b["type"] == "container":
        if not (isinstance(b.get("image"), str) and IMAGE.match(b["image"])):
            bad("backend.image", "is required: an OCI image name")
        else:
            out["image"] = b["image"]
        if not (isinstance(b.get("port"), int) and 1 <= b["port"] <= 65535):
            bad("backend.port", "is required: the port inside the container")
        else:
            out["port"] = b["port"]
        out["engine"] = b.get("engine") if b.get("engine") in ("docker", "podman") else "docker"
        out["healthPath"] = b.get("healthPath") if isinstance(b.get("healthPath"), str) and re.match(r"^/[\w./-]{0,200}$", b["healthPath"]) else "/health"
        out["startTimeoutSeconds"] = _num(b, "startTimeoutSeconds", 1, 300, 120, issues)
    runtimes = []
    for i, r in enumerate(data.get("runtimes") or []):
        m = REQUIREMENT.match(r.strip()) if isinstance(r, str) else None
        if not m or m.group(1) not in RUNTIMES:
            bad(f"runtimes[{i}]", f"{r!r} is not a requirement such as java>=17")
        else:
            runtimes.append(re.sub(r"\s+", "", r))
    if b["type"] == "container" and not any(r.startswith(("docker", "podman")) for r in runtimes):
        runtimes.append(out.get("engine", "docker"))
    tests = data.get("tests") or "tests/contract.json"
    if not safe_rel(tests):
        bad("tests", "must be a path in the tool folder")
    if files is not None:
        for at, p in named:
            if p not in files:
                bad(at, f"names {p}, which is not in the tool folder")
    if issues:
        return None, issues
    m = {k: v for k, v in data.items() if k not in ("backend", "frontend", "runtimes", "tests")}
    m.update(frontend=f, backend=out, runtimes=runtimes, tests=tests.removeprefix("./"),
             inputs=data.get("inputs") or [], options=data.get("options") or [], outputs=data.get("outputs") or [])
    return m, []


def _num(b: Dict[str, Any], k: str, lo: float, hi: float, default: float, issues: List[str]) -> float:
    v = b.get(k)
    if v is None:
        return default
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
        issues.append(f"backend.{k}: must be a number from {lo} to {hi}")
        return default
    return v


def _cwd(b: Dict[str, Any], issues: List[str]) -> str:
    c = b.get("cwd")
    if c is None:
        return "."
    if not safe_rel(c):
        issues.append("backend.cwd: must be a folder inside the tool folder")
        return "."
    return c


def trust_material(m: Dict[str, Any]) -> Dict[str, Any]:
    """The same object as trustMaterial() in manifest.mjs: who publishes the tool and what it runs,
    where it connects and which secrets it gets."""
    b = m.get("backend") or {"type": "none"}
    backend = {k: b.get(k) for k in ("type", "command", "commandWindows", "start", "url", "hosts", "image", "cwd", "env")}
    backend["secrets"] = [{"name": s["name"], "variable": s.get("variable") or s["name"], "header": s.get("header")} for s in b.get("secrets") or []]
    return {"id": m["id"], "owner": (m.get("owner") or {}).get("name", ""), "backend": backend, "runtimes": m.get("runtimes") or []}


def _stable(v: Any) -> Any:
    """Drop None, as JSON.stringify drops undefined in the app's stableStringify."""
    if isinstance(v, dict):
        return {k: _stable(x) for k, x in v.items() if x is not None}
    if isinstance(v, list):
        return [_stable(x) for x in v]
    return v


def fingerprint(m: Dict[str, Any]) -> str:
    text = json.dumps(_stable(trust_material(m)), sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ------------------------------------------------------------------------------------------ runtimes

_PROBES = {
    "python": [["python", "--version"]] if WINDOWS else [["python3", "--version"], ["python", "--version"]],
    "node": [["node", "--version"]], "java": [["java", "-version"]], "go": [["go", "version"]],
    "dotnet": [["dotnet", "--version"]], "deno": [["deno", "--version"]], "bun": [["bun", "--version"]],
    "ruby": [["ruby", "--version"]], "php": [["php", "--version"]], "docker": [["docker", "--version"]],
    "podman": [["podman", "--version"]], "git": [["git", "--version"]],
}
_HINTS = {"python": "Install Python from python.org.", "node": "Install Node.js from nodejs.org.", "java": "Install a JDK, for example from adoptium.net.",
          "go": "Install Go from go.dev.", "dotnet": "Install the .NET SDK from dot.net.", "docker": "Install and start Docker.", "podman": "Install Podman."}
_probe_cache: Dict[str, Tuple[float, Optional[Dict[str, str]]]] = {}


def version_from(text: str) -> str:
    for pat in (r'version "(\d+(?:\.\d+)*)', r"go(\d+\.\d+(?:\.\d+)?)", r"(\d+\.\d+(?:\.\d+)?)", r"\b(\d+)\b"):
        m = re.search(pat, text)
        if m:
            return m.group(1)
    return ""


def probe(name: str) -> Optional[Dict[str, str]]:
    hit = _probe_cache.get(name)
    if hit and time.time() - hit[0] < 60:
        return hit[1]
    found = None
    for argv in _PROBES.get(name, []):
        exe = shutil.which(argv[0])
        if not exe:
            continue
        try:
            r = subprocess.run([exe, *argv[1:]], capture_output=True, text=True, timeout=15)
        except (OSError, subprocess.SubprocessError):
            continue
        v = version_from(f"{r.stdout}\n{r.stderr}")
        if v:
            found = {"command": exe, "version": v}
            break
    _probe_cache[name] = (time.time(), found)
    return found


def _cmp(a: str, b: str) -> int:
    pa = [int(x) if x.isdigit() else 0 for x in re.split(r"[.+_-]", a)]
    pb = [int(x) if x.isdigit() else 0 for x in re.split(r"[.+_-]", b)]
    for i in range(max(len(pa), len(pb), 3)):
        d = (pa[i] if i < len(pa) else 0) - (pb[i] if i < len(pb) else 0)
        if d:
            return 1 if d > 0 else -1
    return 0


def satisfies(found: str, op: str, want: str) -> bool:
    if not op:
        return True
    c = _cmp(found, want)
    n = len(want.split("."))
    same = lambda k: found.split(".")[:k] == want.split(".")[:k]  # noqa: E731
    return {">=": c >= 0, ">": c > 0, "<=": c <= 0, "<": c < 0, "=": same(n), "==": same(n), "^": c >= 0 and same(1), "~": c >= 0 and same(min(2, n))}.get(op, False)


def check_runtimes(reqs: List[str]) -> List[Dict[str, Any]]:
    out = []
    for text in reqs:
        m = REQUIREMENT.match(text.strip())
        if not m or m.group(1) not in RUNTIMES:
            out.append({"requirement": text, "name": text, "ok": False, "found": None, "message": f"{text} is not a known requirement."})
            continue
        name, op, want = m.group(1), m.group(2) or "", m.group(3) or ""
        got = probe(name)
        if not got:
            out.append({"requirement": text, "name": name, "ok": False, "found": None,
                        "message": f"{name} is not installed (the tool needs {text}). {_HINTS.get(name, '')} Devvy does not install it for you.".strip()})
            continue
        ok = satisfies(got["version"], op, want)
        out.append({"requirement": text, "name": name, "ok": ok, "found": got["version"],
                    "message": f"{name} {got['version']}" if ok else f"{name} {got['version']} is installed, but the tool needs {text}."})
    return out


# ------------------------------------------------------------------------------------------ library

def data_dir() -> Path:
    from connectors.paths import data_dir as dd
    return dd()


def lib_dir() -> Path:
    d = data_dir() / "tools"
    d.mkdir(parents=True, exist_ok=True)
    return d


_lock = threading.RLock()


def _read_json(p: Path, default: Any) -> Any:
    try:
        return json.loads(p.read_text("utf-8"))
    except (OSError, ValueError):
        return default


def _write_json(p: Path, value: Any) -> None:
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, indent=1), "utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, p)


def _index() -> Dict[str, Any]:
    v = _read_json(lib_dir() / "index.json", {})
    return v if isinstance(v, dict) else {}


def _trusted() -> Dict[str, str]:
    v = _read_json(lib_dir() / "trust.json", {})
    return v if isinstance(v, dict) else {}


def list_files(root: Path) -> List[str]:
    skip = {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", ".devvy-tool", "target", "obj"}
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in skip]
        for f in filenames:
            out.append(Path(dirpath, f).relative_to(root).as_posix())
    return sorted(out)


# The folder convention (docs/guide/onboard-a-tool.md): a tool folder may hold a minimal tool.json
# (or devvy-tool.json) without "manifestVersion"; `devvy-tool build` then writes the full manifest to
# .devvy/devvy-tool.json. The engine does not build or infer anything itself: it reads what the build
# wrote, so the app, the CLI and CI run exactly the same manifest.
CONFIG_FILES = ("tool.json", MANIFEST_FILE)
BUILT_MANIFEST = f".devvy/{MANIFEST_FILE}"


def manifest_path(root: Path) -> Path:
    """The manifest a tool folder runs with: a full devvy-tool.json or tool.json, else the built one.
    (A package from `devvy-tool build` holds the author's minimal tool.json and the full devvy-tool.json.)"""
    minimal = None
    for name in (MANIFEST_FILE, "tool.json"):
        p = root / name
        if not p.is_file():
            continue
        try:
            data = json.loads(p.read_text("utf-8"))
        except ValueError as e:
            raise ToolError(f"{name} is not valid JSON: {e}")
        if isinstance(data, dict) and ("manifestVersion" in data or "format" in data):
            return p
        minimal = minimal or name
    if minimal is None:
        raise ToolError(f"There is no {MANIFEST_FILE} or tool.json in {root}.")
    built = root / BUILT_MANIFEST
    if built.is_file():
        return built
    raise ToolError(f"{root} is a tool folder that is not built yet ({minimal} has no manifestVersion). "
                    f"Run \"devvy-tool build {root}\" (it writes {BUILT_MANIFEST}), then add the folder again.", 422, "not_built")


def read_folder(root: Path) -> Dict[str, Any]:
    p = manifest_path(root)
    try:
        data = json.loads(p.read_text("utf-8"))
    except ValueError as e:
        raise ToolError(f"{MANIFEST_FILE} is not valid JSON: {e}")
    m, issues = check_manifest(data, set(list_files(root)))
    if not m:
        raise ToolError(f"{p.relative_to(root).as_posix()} is not valid:\n" + "\n".join(f"• {i}" for i in issues[:20]), 422, "invalid_manifest")
    return m


def _is_tool_folder(folder: Path) -> bool:
    return any((folder / n).is_file() for n in CONFIG_FILES)


def find_root(folder: Path) -> Path:
    if _is_tool_folder(folder):
        return folder
    if _is_tool_folder(folder / "tool"):
        return folder / "tool"
    inside = sorted(d.name for d in folder.iterdir() if d.is_dir() and not d.name.startswith(".") and _is_tool_folder(d)) if folder.is_dir() else []
    if (folder / "tools").is_dir():
        inside += sorted(f"tools/{d.name}" for d in (folder / "tools").iterdir() if d.is_dir() and _is_tool_folder(d))
    if inside:
        raise ToolError(f"{folder} holds {len(inside)} tool(s) ({', '.join(inside[:8])}{'…' if len(inside) > 8 else ''}). Add one tool's folder.")
    raise ToolError(f"There is no {MANIFEST_FILE} or tool.json in {folder} or in its tool/ folder.")


def _entry(tool_id: str) -> Dict[str, Any]:
    e = _index().get(tool_id)
    if not e:
        raise ToolError(f'No tool "{tool_id}" is added on this computer.', 404, "not_found")
    return e


def load(tool_id: str) -> Tuple[Dict[str, Any], Path, Dict[str, Any]]:
    """The tool's current manifest (read again: a linked folder may have changed), root and entry."""
    e = _entry(tool_id)
    root = Path(e["root"])
    m = read_folder(root)
    if m["id"] != tool_id:
        raise ToolError(f'The folder now holds the tool "{m["id"]}", not "{tool_id}". Add it again.', 409)
    return m, root, e


def describe(tool_id: str) -> Dict[str, Any]:
    e = _entry(tool_id)
    try:
        m, root, _ = load(tool_id)
        fp = fingerprint(m)
        problem = None
    except ToolError as err:
        m, fp, problem = e.get("manifest"), "", str(err)
    return {"id": tool_id, "manifest": m, "root": e["root"], "source": e.get("source"), "linked": e.get("linked", False),
            "added": e.get("added"), "fingerprint": fp, "trusted": bool(fp) and _trusted().get(tool_id) == fp,
            "problem": problem}


def list_tools() -> List[Dict[str, Any]]:
    return [describe(i) for i in sorted(_index())]


def _record(m: Dict[str, Any], root: Path, source: Dict[str, Any], linked: bool) -> Dict[str, Any]:
    with _lock:
        idx = _index()
        old = idx.get(m["id"])
        if old and not old.get("linked") and Path(old["root"]) != root:
            _remove_copy(Path(old["root"]))
        idx[m["id"]] = {"root": str(root), "source": source, "linked": linked, "added": int(time.time()), "manifest": m}
        _write_json(lib_dir() / "index.json", idx)
    return describe(m["id"])


def _remove_copy(root: Path) -> None:
    try:
        if lib_dir().resolve() in root.resolve().parents:
            shutil.rmtree(root, ignore_errors=True)
    except OSError:
        pass


def remove(tool_id: str) -> None:
    services.stop(tool_id)
    with _lock:
        idx = _index()
        e = idx.pop(tool_id, None)
        if not e:
            raise ToolError(f'No tool "{tool_id}" is added on this computer.', 404)
        if not e.get("linked"):
            _remove_copy(Path(e["root"]))
        _write_json(lib_dir() / "index.json", idx)
        t = _trusted()
        if t.pop(tool_id, None):
            _write_json(lib_dir() / "trust.json", t)


def _copy_dest(m: Dict[str, Any], suffix: str) -> Path:
    d = lib_dir() / m["id"] / f"{m['version']}{suffix}-{pysecrets.token_hex(3)}"
    d.mkdir(parents=True)
    return d


def install_folder(path: str, dev: bool = True) -> Dict[str, Any]:
    folder = Path(os.path.expanduser(path)).resolve()
    if not folder.is_dir():
        raise ToolError(f"{path} is not a folder on this computer.")
    root = find_root(folder)
    m = read_folder(root)
    if dev:
        return _record(m, root, {"kind": "folder", "ref": str(root)}, linked=True)
    dest = _copy_dest(m, "")
    for rel in list_files(root):
        (dest / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(root / rel, dest / rel)
    return _record(read_folder(dest), dest, {"kind": "folder", "ref": str(root)}, linked=False)


def verify_zip(data: bytes, expected_sha256: Optional[str] = None, require_checksums: bool = False) -> Tuple[Dict[str, bytes], Dict[str, Any], bool]:
    """Read a tool package: its files (safe names only), its manifest, and whether checksums.sha256
    covered every file. A wrong sha256 or a file that differs from checksums.sha256 is refused."""
    if expected_sha256 and hashlib.sha256(data).hexdigest() != expected_sha256.lower():
        raise ToolError("The package's sha256 does not match what the catalog says. It was not installed.", 422, "checksum")
    if len(data) > MAX_ZIP:
        raise ToolError("The package is larger than 200 MB.", 413)
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ToolError("This is not a zip file.")
    files: Dict[str, bytes] = {}
    total = 0
    infos = [i for i in z.infolist() if not i.is_dir()]
    if len(infos) > MAX_ZIP_FILES:
        raise ToolError("The package holds too many files.")
    for i in infos:
        if not safe_rel(i.filename):
            raise ToolError(f"The package has an unsafe path: {i.filename}")
        total += i.file_size
        if total > MAX_ZIP:
            raise ToolError("The package unpacks to more than 200 MB.", 413)
        try:
            files[i.filename] = z.read(i)
        except (zipfile.BadZipFile, OSError, ValueError) as e:
            raise ToolError(f"The package is damaged ({i.filename}: {e}).", 422, "checksum")
    # A package may hold the tool at its top or in one folder (a GitHub source zip).
    if MANIFEST_FILE not in files:
        tops = {n.split("/", 1)[0] for n in files}
        if len(tops) == 1 and f"{next(iter(tops))}/{MANIFEST_FILE}" in files:
            pre = next(iter(tops)) + "/"
            files = {n[len(pre):]: v for n, v in files.items()}
    checked = False
    if "checksums.sha256" in files:
        listed = {}
        for line in files["checksums.sha256"].decode("utf-8", "replace").splitlines():
            mm = re.match(r"^([a-f0-9]{64})\s+\*?(.+)$", line.strip())
            if mm:
                listed[mm.group(2)] = mm.group(1)
        for name, content in files.items():
            if name == "checksums.sha256":
                continue
            if listed.get(name) != hashlib.sha256(content).hexdigest():
                raise ToolError(f"{name} does not match checksums.sha256: the package was changed after it was made.", 422, "checksum")
        missing = [n for n in listed if n not in files]
        if missing:
            raise ToolError(f"{missing[0]} is listed in checksums.sha256 but missing.", 422, "checksum")
        checked = True
    elif require_checksums:
        raise ToolError("The package has no checksums.sha256 (make it with devvy-tool pack).", 422, "checksum")
    if MANIFEST_FILE not in files and BUILT_MANIFEST in files:
        files[MANIFEST_FILE] = files[BUILT_MANIFEST]  # a zip of a built tool folder
    if MANIFEST_FILE not in files:
        if "tool.json" in files:
            raise ToolError("This is a tool folder that is not built. Run \"devvy-tool build\" and add the package it makes (dist/tools/<id>-<version>.zip).", 422, "not_built")
        raise ToolError(f"The package has no {MANIFEST_FILE}.")
    try:
        data_m = json.loads(files[MANIFEST_FILE].decode("utf-8"))
    except ValueError as e:
        raise ToolError(f"{MANIFEST_FILE} is not valid JSON: {e}")
    if isinstance(data_m, dict) and "manifestVersion" not in data_m and "format" not in data_m:
        if BUILT_MANIFEST in files:
            files[MANIFEST_FILE] = files[BUILT_MANIFEST]
            data_m = json.loads(files[MANIFEST_FILE].decode("utf-8"))
        else:
            raise ToolError("This is a tool folder that is not built. Run \"devvy-tool build\" and add the package it makes (dist/tools/<id>-<version>.zip).", 422, "not_built")
    m, issues = check_manifest(data_m, set(files))
    if not m:
        raise ToolError(f"{MANIFEST_FILE} is not valid:\n" + "\n".join(f"• {i}" for i in issues[:20]), 422, "invalid_manifest")
    return files, m, checked


def install_zip(data: bytes, expected_sha256: Optional[str] = None, source: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    files, m, checked = verify_zip(data, expected_sha256, require_checksums=bool(expected_sha256))
    dest = _copy_dest(m, "")
    for name, content in files.items():
        p = dest / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(content)
        if (name.startswith(("bin/", "backend/bin/", ".devvy/bin/")) or name in ("run", "backend/run")) and not WINDOWS:
            p.chmod(0o755)
    src = dict(source or {"kind": "zip"})
    src.update(sha256=hashlib.sha256(data).hexdigest(), checksums=checked)
    return _record(read_folder(dest), dest, src, linked=False)


GIT_URL = re.compile(r"^https://[A-Za-z0-9.-]+(:\d+)?/[\w./~-]+$")


def install_git(url: str, ref: str = "", run: Callable[..., Any] = subprocess.run) -> Dict[str, Any]:
    if not GIT_URL.match(url or "") or url.endswith("/") or "/../" in url:
        raise ToolError("Give the repository's https:// address, such as https://github.com/acme/checksum-tool.")
    if ref and not re.match(r"^[\w./-]{1,100}$", ref):
        raise ToolError("The branch or tag has characters a Git ref cannot have.")
    git = shutil.which("git")
    if not git:
        raise ToolError("Git is not installed on this computer. Install it, or download the repository as a zip and add that.")
    tmp = Path(tempfile.mkdtemp(prefix="devvy-git-"))
    try:
        argv = [git, "-c", "protocol.file.allow=never", "clone", "--depth", "1", "--no-recurse-submodules"]
        if ref:
            argv += ["--branch", ref]
        env = {k: v for k, v in os.environ.items() if not k.startswith("DEVVY_")}
        env["GIT_TERMINAL_PROMPT"] = "0"
        r = run([*argv, "--", url, str(tmp / "repo")], capture_output=True, text=True, timeout=180, env=env)
        if r.returncode != 0:
            raise ToolError(f"Git could not clone {url}: {(r.stderr or '').strip()[-400:]}")
        root = find_root(tmp / "repo")
        m = read_folder(root)
        dest = _copy_dest(m, "-git")
        for rel in list_files(root):
            (dest / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(root / rel, dest / rel)
        return _record(read_folder(dest), dest, {"kind": "git", "ref": url, "branch": ref or None}, linked=False)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def install_manifest(data: Any) -> Dict[str, Any]:
    m, issues = check_manifest(data, {MANIFEST_FILE})
    if not m:
        raise ToolError("The manifest is not valid:\n" + "\n".join(f"• {i}" for i in issues[:20]), 422, "invalid_manifest")
    dest = _copy_dest(m, "-manifest")
    (dest / MANIFEST_FILE).write_text(json.dumps(data, indent=2), "utf-8")
    return _record(read_folder(dest), dest, {"kind": "manifest"}, linked=False)


def bundle(tool_id: str) -> Dict[str, Any]:
    """The files the app needs to show and run the tool itself: the web app's folder and the
    client-side script, as base64, at most MAX_BUNDLE bytes."""
    m, root, _ = load(tool_id)
    want: List[str] = []
    if m["frontend"]["type"] == "webapp":
        folder = str(Path(m["frontend"]["entry"]).parent.as_posix())
        want += [f for f in list_files(root) if folder in ("", ".") or f.startswith(folder + "/")]
    if m["backend"].get("script"):
        want.append(m["backend"]["script"])
        # The app runs a client-side tool's contract tests itself (the live test panel).
        if m.get("tests") and (root / m["tests"]).is_file():
            want.append(m["tests"])
    out: Dict[str, str] = {}
    size = 0
    for rel in sorted(set(want)):
        data = (root / rel).read_bytes()
        size += len(data)
        if size > MAX_BUNDLE:
            raise ToolError(f"The tool's frontend is larger than {MAX_BUNDLE // 1_000_000} MB. Keep the web app's folder small (no source maps or node_modules).", 413)
        out[rel] = base64.b64encode(data).decode("ascii")
    return {"files": out, "size": size}


def trust(tool_id: str, seen: str) -> Dict[str, Any]:
    """Record that the person trusts the tool as they saw it. `seen` must be its current fingerprint."""
    m, _, _ = load(tool_id)
    fp = fingerprint(m)
    if seen != fp:
        raise ToolError("The tool changed since it was shown to you. Review it again.", 409, "changed")
    with _lock:
        t = _trusted()
        t[tool_id] = fp
        _write_json(lib_dir() / "trust.json", t)
    return describe(tool_id)


def untrust(tool_id: str) -> None:
    services.stop(tool_id)
    with _lock:
        t = _trusted()
        if t.pop(tool_id, None):
            _write_json(lib_dir() / "trust.json", t)


# ------------------------------------------------------------------------------------------ running

def _argv(root: Path, argv: List[str], argv_win: Optional[List[str]]) -> List[str]:
    a = list(argv_win if WINDOWS and argv_win else argv)
    if "/" in a[0] or "\\" in a[0]:
        a[0] = str((root / a[0]).resolve())
    else:
        found = shutil.which(a[0])
        if not found:
            raise ToolError(f"{a[0]} was not found on this computer. Install it (the tool needs it to run).", 424, "missing_program")
        a[0] = found
    return a


def _limits(memory_mb: float) -> Optional[Callable[[], None]]:
    if WINDOWS:
        return None  # pragma: no cover - no rlimit; the time limit still applies

    def apply() -> None:
        try:
            import resource
            cap = int(memory_mb) * 1024 * 1024
            resource.setrlimit(resource.RLIMIT_DATA, (cap, cap))
        except (ImportError, ValueError, OSError):
            pass
    return apply


def backend_env(m: Dict[str, Any], secret_values: Dict[str, str], extra: Dict[str, str]) -> Dict[str, str]:
    """The engine's environment without its credentials, the manifest's env, the declared secrets
    (only those, from the values the app resolved) and Devvy's own variables."""
    from .exec_routes import child_env
    env = child_env()
    for k in list(env):
        if k.startswith("DEVVY_SECRET_"):
            del env[k]  # other tools' and workflows' secrets: never
    env.update(m["backend"].get("env") or {})
    for s in m["backend"].get("secrets") or []:
        if s["name"] in secret_values:
            env[s["name"]] = secret_values[s["name"]]
    env.update(extra)
    env["DEVVY_TOOL_ID"] = m["id"]
    return env


def missing_secrets(m: Dict[str, Any], secret_values: Dict[str, str]) -> List[str]:
    return [s["variable"] for s in m["backend"].get("secrets") or [] if s.get("required") and not secret_values.get(s["name"])]


def _declared_secrets(m: Dict[str, Any], given: Dict[str, Any]) -> Dict[str, str]:
    names = {s["name"] for s in m["backend"].get("secrets") or []}
    return {k: str(v) for k, v in (given or {}).items() if k in names and isinstance(v, str)}


def _decode_files(files: Dict[str, Any]) -> Dict[str, List[Tuple[str, bytes]]]:
    out: Dict[str, List[Tuple[str, bytes]]] = {}
    for k, lst in (files or {}).items():
        items = []
        for f in lst if isinstance(lst, list) else []:
            if not isinstance(f, dict):
                continue
            name = re.sub(r"[^\w.\- ]", "_", str(f.get("name") or "file"))[:120] or "file"
            try:
                items.append((name, base64.b64decode(f.get("base64") or "", validate=True)))
            except ValueError:
                raise ToolError(f"File input {k} is not valid base64.")
        out[str(k)] = items
    return out


def run_command(m: Dict[str, Any], root: Path, req: Dict[str, Any], files: Dict[str, List[Tuple[str, bytes]]], secret_values: Dict[str, str],
                isolate: bool = False) -> Dict[str, Any]:
    """`isolate` (company server, several people): HOME and TMPDIR point into this run's own folder
    (mode 0700, removed afterwards), so one person's run never sees another's files."""
    from .exec_routes import run_process
    b = m["backend"]
    tmp = Path(tempfile.mkdtemp(prefix="devvy-tool-"))
    try:
        in_dir, out_dir = tmp / "in", tmp / "out"
        in_dir.mkdir()
        out_dir.mkdir()
        extra = {"DEVVY_OUTPUT_DIR": str(out_dir)}
        if isolate:
            for name in ("home", "tmp"):
                (tmp / name).mkdir()
            extra.update(HOME=str(tmp / "home"), TMPDIR=str(tmp / "tmp"), TMP=str(tmp / "tmp"), TEMP=str(tmp / "tmp"))
        inputs = dict(req.get("inputs") or {})
        for k, lst in files.items():
            inputs[k] = []
            for i, (name, data) in enumerate(lst):
                p = in_dir / f"{k}-{i}-{name}"
                p.write_bytes(data)
                inputs[k].append({"name": name, "path": str(p)})
        body = {"devvy": 1, "tool": m["id"], **{k: v for k, v in req.items() if k in ("options", "items")}, "inputs": inputs, "outputDir": str(out_dir)}
        argv = _argv(root, b["command"], b.get("commandWindows"))
        env = backend_env(m, secret_values, extra)
        r = run_process(argv, cwd=str((root / (b.get("cwd") or ".")).resolve()), env=env, stdin=json.dumps(body).encode("utf-8"),
                        timeout=float(b["timeoutSeconds"]), preexec=_limits(b["memoryMB"]))
        logs = r["stderr"].strip()
        if r["timedOut"]:
            return {"error": f"Stopped: the tool ran longer than {int(b['timeoutSeconds'])} seconds.", "logs": logs}
        reply = _last_json(r["stdout"])
        if not isinstance(reply, dict):
            return {"error": f"The program exited with code {r['exitCode']} without a JSON reply on stdout." + (f"\n{logs[-1500:]}" if logs else ""), "logs": logs}
        if r["exitCode"] not in (0, None) and not reply.get("error"):
            reply["error"] = f"The program exited with code {r['exitCode']}."
        reply["files"] = _collect_files(reply.get("files"), out_dir)
        reply["logs"] = logs
        return reply
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _last_json(text: str) -> Any:
    t = (text or "").strip()
    try:
        return json.loads(t)
    except ValueError:
        pass
    for line in reversed([l for l in t.splitlines() if l.strip()]):
        try:
            return json.loads(line)
        except ValueError:
            continue
    return None


def _collect_files(files: Any, out_dir: Path) -> List[Dict[str, Any]]:
    """Output files as base64: paths must be inside the run's output folder."""
    out, total = [], 0
    for f in files if isinstance(files, list) else []:
        if not isinstance(f, dict) or not isinstance(f.get("name"), str):
            continue
        name = re.sub(r"[\\/\0]", "_", f["name"])[:200]
        if isinstance(f.get("base64"), str):
            data_b64 = f["base64"]
            total += len(data_b64) * 3 // 4
        elif isinstance(f.get("path"), str):
            p = Path(f["path"]).resolve()
            if out_dir.resolve() not in p.parents or not p.is_file():
                continue
            data = p.read_bytes()
            total += len(data)
            data_b64 = base64.b64encode(data).decode("ascii")
        else:
            continue
        if total > MAX_REPLY_FILES:
            raise ToolError("The tool's output files are larger than 50 MB.", 413)
        out.append({"name": name, "mime": f.get("mime") if isinstance(f.get("mime"), str) else "", "base64": data_b64})
    return out


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Services:
    """Local HTTP services and containers the engine started, one per tool, stopped when idle."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._running: Dict[str, Dict[str, Any]] = {}

    def status(self) -> List[Dict[str, Any]]:
        with self._lock:
            return [{"id": k, "url": v["url"], "kind": v["kind"], "pid": v.get("pid"), "started": v["started"], "lastUsed": v["last"],
                     "fingerprint": v["fp"]} for k, v in self._running.items()]

    def _alive(self, s: Dict[str, Any]) -> bool:
        if s["kind"] == "process":
            return s["proc"].poll() is None
        return True

    def sweep(self, now: Optional[float] = None) -> None:
        now = now or time.time()
        with self._lock:
            for k in [k for k, v in self._running.items() if now - v["last"] > IDLE_STOP_S or not self._alive(v)]:
                self.stop(k)

    def ensure(self, m: Dict[str, Any], root: Path, secret_values: Dict[str, str]) -> Dict[str, Any]:
        self.sweep()
        fp = fingerprint(m)
        with self._lock:
            s = self._running.get(m["id"])
            if s and (s["fp"] != fp or not self._alive(s) or s.get("secrets") != secret_values):
                self.stop(m["id"])
                s = None
            if s:
                s["last"] = time.time()
                return s
            s = self._start(m, root, secret_values)
            s.update(fp=fp, secrets=secret_values)
            self._running[m["id"]] = s
            return s

    def _start(self, m: Dict[str, Any], root: Path, secret_values: Dict[str, str]) -> Dict[str, Any]:
        b = m["backend"]
        port = _free_port()
        token = pysecrets.token_urlsafe(24)
        log = tempfile.NamedTemporaryFile(prefix=f"devvy-tool-{m['id']}-", suffix=".log", delete=False)
        s: Dict[str, Any] = {"url": f"http://127.0.0.1:{port}", "token": token, "started": time.time(), "last": time.time(), "log": log.name}
        if b["type"] == "http":
            argv = _argv(root, b["start"], b.get("startWindows"))
            env = backend_env(m, secret_values, {"PORT": str(port), "DEVVY_PORT": str(port), "DEVVY_TOOL_TOKEN": token})
            kw: Dict[str, Any] = {}
            if WINDOWS:  # pragma: no cover
                kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
            else:
                kw["start_new_session"] = True
                kw["preexec_fn"] = _limits(b["memoryMB"])
            try:
                proc = subprocess.Popen(argv, cwd=str((root / (b.get("cwd") or ".")).resolve()), env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, **kw)
            except OSError as e:
                raise ToolError(f"Could not start {argv[0]}: {e}", 424)
            s.update(kind="process", proc=proc, pid=proc.pid)
        else:
            engine = shutil.which(b.get("engine", "docker"))
            if not engine:
                raise ToolError(f"{b.get('engine', 'docker')} is not installed or not on PATH. The tool runs in a container.", 424, "missing_program")
            env_args: List[str] = []
            for k, v in {**(b.get("env") or {}), **secret_values, "DEVVY_TOOL_TOKEN": token, "DEVVY_TOOL_ID": m["id"], "PORT": str(b["port"])}.items():
                env_args += ["-e", f"{k}={v}"]
            argv = [engine, "run", "-d", "--rm", "-p", f"127.0.0.1:{port}:{b['port']}", f"--memory={int(b['memoryMB'])}m", "--pids-limit=256",
                    "--cap-drop=ALL", "--security-opt=no-new-privileges", "--label=devvy.tool=" + m["id"], *env_args, b["image"]]
            r = subprocess.run(argv, capture_output=True, text=True, timeout=600)
            if r.returncode != 0:
                raise ToolError(f"{Path(engine).name} could not start {b['image']}: {r.stderr.strip()[-600:]}", 424)
            s.update(kind="container", container=r.stdout.strip(), engine=engine)
        deadline = time.time() + float(b.get("startTimeoutSeconds", 30))
        import httpx
        while time.time() < deadline:
            if s["kind"] == "process" and s["proc"].poll() is not None:
                break
            try:
                if httpx.get(s["url"] + b.get("healthPath", "/health"), timeout=2).status_code < 400:
                    return s
            except httpx.HTTPError:
                pass
            time.sleep(0.25)
        tail = Path(log.name).read_text("utf-8", "replace")[-1500:] if Path(log.name).exists() else ""
        self._kill(s)
        raise ToolError(f"The tool's service did not answer {b.get('healthPath', '/health')} within {int(b.get('startTimeoutSeconds', 30))} seconds." + (f"\n{tail}" if tail.strip() else ""), 504, "start_timeout")

    def _kill(self, s: Dict[str, Any]) -> None:
        if s["kind"] == "process":
            from .exec_routes import _kill_tree
            _kill_tree(s["proc"])
        else:
            subprocess.run([s["engine"], "rm", "-f", s["container"]], capture_output=True, timeout=60)
        try:
            os.unlink(s["log"])
        except OSError:
            pass

    def stop(self, tool_id: str) -> bool:
        with self._lock:
            s = self._running.pop(tool_id, None)
        if s:
            try:
                self._kill(s)
            except Exception:  # pragma: no cover - best effort
                pass
        return bool(s)

    def stop_all(self) -> None:
        for k in list(self._running):
            self.stop(k)


services = Services()
atexit.register(services.stop_all)


def call_http(url: str, body: Dict[str, Any], headers: Dict[str, str], timeout: float, hosts: Optional[List[str]] = None,
              on_progress: Optional[Callable[[Any], None]] = None) -> Dict[str, Any]:
    """POST /run with the contract body; follows no redirects; reads JSON or an SSE stream."""
    import httpx
    target = url.rstrip("/") + "/run"
    if hosts is not None and not host_allowed(urlparse(target).netloc, hosts):
        raise ToolError(f"{urlparse(target).netloc} is not one of the hosts this tool may connect to.", 403, "host")
    try:
        with httpx.Client(timeout=timeout, follow_redirects=False) as c:
            with c.stream("POST", target, json=body, headers={"Accept": "application/json, text/event-stream", **headers}) as r:
                ctype = r.headers.get("content-type", "")
                if 300 <= r.status_code < 400:
                    raise ToolError(f"The service answered with a redirect (HTTP {r.status_code}); tools may not be redirected.", 502)
                if "text/event-stream" in ctype:
                    reply = None
                    event, data = "message", []
                    for line in r.iter_lines():
                        if line.startswith("event:"):
                            event = line[6:].strip()
                        elif line.startswith("data:"):
                            data.append(line[5:].lstrip())
                        elif line == "":
                            if data:
                                try:
                                    value = json.loads("\n".join(data))
                                except ValueError:
                                    value = None
                                if event == "progress" and on_progress:
                                    on_progress(value)
                                elif event in ("result", "message") and isinstance(value, dict):
                                    reply = value
                            event, data = "message", []
                    if reply is None:
                        raise ToolError("The service's event stream ended without a result.", 502)
                    return reply
                raw = r.read()
                if len(raw) > MAX_REPLY_FILES * 2:
                    raise ToolError("The reply is too large.", 502)
                try:
                    reply = json.loads(raw or b"{}")
                except ValueError:
                    raise ToolError(f"The service answered HTTP {r.status_code} without JSON.", 502)
                if not isinstance(reply, dict):
                    raise ToolError("The service's reply is not a JSON object.", 502)
                if r.status_code >= 400 and not reply.get("error"):
                    reply["error"] = f"HTTP {r.status_code}"
                return reply
    except httpx.TimeoutException:
        raise ToolError(f"The service did not answer within {int(timeout)} seconds.", 504, "timeout")
    except httpx.HTTPError as e:
        raise ToolError(f"Could not reach the service: {e}", 502)


def _http_files(files: Dict[str, List[Tuple[str, bytes]]]) -> Dict[str, Any]:
    return {k: [{"name": n, "base64": base64.b64encode(d).decode("ascii")} for n, d in lst] for k, lst in files.items()}


def run_tool(tool_id: str, req: Dict[str, Any], secret_values: Optional[Dict[str, Any]] = None, require_trust: bool = True,
             caps: Optional[Dict[str, float]] = None, service_secrets: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Run an added tool once (or a bulk request {items}). Refused until the tool is trusted as it is now.

    Company server (company/runs.py): `caps` lowers the manifest's time and memory limits to the
    server's ({timeoutSeconds, memoryMB}) and runs commands isolated; `service_secrets` are the only
    secrets a shared local service or container is started with (organisation secrets: the service
    serves everyone), while each person's own secrets reach it only as the declared request headers."""
    m, root, _ = load(tool_id)
    if caps:
        m = {**m, "backend": dict(m["backend"])}
    b = m["backend"]
    if b["type"] == "none":
        raise ToolError("This tool runs in the app (its backend is client-side JavaScript), not in the engine.", 400, "client_side")
    if require_trust and _trusted().get(tool_id) != fingerprint(m):
        raise ToolError("Review and trust this tool before it runs: it starts a program or connects to a server.", 403, "untrusted")
    bad = [r for r in check_runtimes(m.get("runtimes") or []) if not r["ok"]]
    if bad:
        raise ToolError("\n".join(r["message"] for r in bad), 424, "runtime")
    if caps:
        b["timeoutSeconds"] = min(float(b["timeoutSeconds"]), float(caps.get("timeoutSeconds", b["timeoutSeconds"])))
        b["memoryMB"] = min(float(b["memoryMB"]), float(caps.get("memoryMB", b["memoryMB"])))
    secrets_ = _declared_secrets(m, secret_values or {})
    miss = missing_secrets(m, secrets_)
    if miss:
        raise ToolError(f"Set the secret variable{'s' if len(miss) > 1 else ''} {', '.join(miss)} in the active environment, and allow this tool to use them.", 400, "secrets")
    files = _decode_files(req.get("files") or {})
    body = {k: v for k, v in req.items() if k in ("inputs", "options", "items")}
    if isinstance(body.get("items"), list) and not (m.get("bulk") or {}).get("supported"):
        # The backend takes one request at a time: run each item.
        return {"items": [run_tool(tool_id, {"inputs": it.get("inputs") or {}, "options": it.get("options") or {}}, secret_values, require_trust, caps, service_secrets)
                          for it in body["items"][:1000] if isinstance(it, dict)]}
    t0 = time.monotonic()
    if b["type"] == "command":
        reply = run_command(m, root, body, files, secrets_, isolate=bool(caps))
    else:
        headers = {s["header"]: f"{s.get('prefix') or ''}{secrets_[s['name']]}" for s in b.get("secrets") or [] if s.get("header") and s["name"] in secrets_}
        http_body = {"devvy": 1, "tool": m["id"], **body, "inputs": {**(body.get("inputs") or {}), **_http_files(files)}}
        if b["type"] == "http" and b.get("url"):
            reply = call_http(b["url"], http_body, headers, float(b["timeoutSeconds"]), hosts=b.get("hosts") or [])
        else:
            s = services.ensure(m, root, secrets_ if service_secrets is None else _declared_secrets(m, service_secrets))
            headers["X-Devvy-Tool-Token"] = s["token"]
            reply = call_http(s["url"], http_body, headers, float(b["timeoutSeconds"]))
            s["last"] = time.time()
        reply["files"] = _collect_files(reply.get("files"), Path(tempfile.gettempdir()) / "__none__") if reply.get("files") else []
    reply["durationMs"] = int((time.monotonic() - t0) * 1000)
    return reply


# ------------------------------------------------------------------------------------------ contract

def check_reply(reply: Any, m: Dict[str, Any]) -> List[str]:
    """The same checks as checkReply() in manifest.mjs."""
    if not isinstance(reply, dict):
        return ["the reply is not a JSON object"]
    if isinstance(reply.get("error"), str):
        return []
    problems = []
    if all(reply.get(k) is None for k in ("outputs", "files", "items")):
        problems.append("the reply has none of outputs, files, items or error")
    outs = reply.get("outputs")
    if outs is not None:
        if not isinstance(outs, dict):
            problems.append("outputs must be an object, by output id")
        else:
            declared = {o.get("id"): o for o in m.get("outputs") or [] if isinstance(o, dict)}
            for k, v in outs.items():
                spec = declared.get(k)
                if declared and not spec:
                    problems.append(f"outputs.{k} is not declared in the manifest's outputs")
                    continue
                kind = (spec or {}).get("kind", "text")
                if spec and kind in ("text", "code", "html") and not isinstance(v, str):
                    problems.append(f"outputs.{k} must be a string (kind {kind})")
                if spec and kind == "table" and not (isinstance(v, dict) and isinstance(v.get("columns"), list) and isinstance(v.get("rows"), list)):
                    problems.append(f"outputs.{k} must be {{columns, rows}} (kind table)")
    return problems


def _subset(want: Any, got: Any) -> bool:
    if isinstance(want, dict):
        return isinstance(got, dict) and all(_subset(v, got.get(k)) for k, v in want.items())
    if isinstance(want, list):
        return isinstance(got, list) and len(want) == len(got) and all(_subset(a, b) for a, b in zip(want, got))
    return want == got


def contract_test(tool_id: str, secret_values: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """The live test panel: the same checks as `devvy-tool test`, run by the engine. For a trusted tool."""
    checks: List[Dict[str, Any]] = []
    add = lambda name, ok, detail="", skipped=False: checks.append({"name": name, "ok": ok, "detail": detail, "skipped": skipped})  # noqa: E731
    m, root, _ = load(tool_id)
    add("devvy-tool.json is valid", True, f"{m['id']} {m['version']}")
    rts = check_runtimes(m.get("runtimes") or [])
    for r in rts:
        add(f"needs {r['requirement']}", r["ok"], r["message"])
    if any(not r["ok"] for r in rts):
        return checks
    b = m["backend"]
    if b["type"] == "none":
        add("backend", True, "client-side JavaScript: the app runs these tests in its sandbox", True)
        return checks
    if _trusted().get(tool_id) != fingerprint(m):
        add("trusted", False, "Trust the tool first: the tests start its backend.")
        return checks
    import httpx
    secrets_ = _declared_secrets(m, secret_values or {})
    if b["type"] in ("http", "container"):
        try:
            if b.get("url"):
                base, hdr = b["url"], {}
            else:
                s = services.ensure(m, root, secrets_)
                base, hdr = s["url"], {"X-Devvy-Tool-Token": s["token"]}
            add("start the backend" if not b.get("url") else "reach the remote service", True, base)
            r = httpx.get(base + b.get("healthPath", "/health"), timeout=10, follow_redirects=False)
            add(f"GET {b.get('healthPath', '/health')}", r.status_code < 400, f"HTTP {r.status_code}")
            mr = httpx.get(base + "/devvy/manifest", headers=hdr, timeout=10, follow_redirects=False)
            if mr.status_code == 404:
                add("GET /devvy/manifest", True, "not provided (optional)", True)
            else:
                try:
                    same = mr.json().get("id") == m["id"]
                except ValueError:
                    same = False
                add("GET /devvy/manifest", mr.status_code < 400 and same, "matches devvy-tool.json" if same else f"HTTP {mr.status_code}, id differs or not JSON")
            if not b.get("url"):
                nr = httpx.post(base + "/run", json={}, timeout=10)
                add("refuses requests without the Devvy token", nr.status_code in (401, 403), f"HTTP {nr.status_code}")
        except (ToolError, httpx.HTTPError) as e:
            add("start the backend", False, str(e))
            return checks
    cases = []
    tf = root / m.get("tests", "tests/contract.json")
    if tf.is_file():
        try:
            cases = json.loads(tf.read_text("utf-8")).get("cases") or []
        except ValueError as e:
            add("contract tests file", False, f"not valid JSON: {e}")
    else:
        add("contract tests file", True, f"no {m.get('tests')}: add sample runs there", True)
    for c in cases[:50]:
        name = str(c.get("name") or "case")
        files = {}
        for k, paths in (c.get("files") or {}).items():
            files[k] = []
            for p in paths if isinstance(paths, list) else [paths]:
                if not safe_rel(p) or not (root / p).is_file():
                    add(name, False, f"test file {p} is not in the tool folder")
                    continue
                files[k].append({"name": Path(p).name, "base64": base64.b64encode((root / p).read_bytes()).decode("ascii")})
        try:
            reply = run_tool(tool_id, {"inputs": c.get("inputs") or {}, "options": c.get("options") or {}, "files": files}, secret_values)
        except ToolError as e:
            reply = {"error": str(e)}
        want = c.get("expect") or {}
        if want.get("error"):
            add(name, isinstance(reply.get("error"), str), f"error: {reply.get('error')}" if reply.get("error") else "expected an error")
            continue
        if reply.get("error"):
            add(name, False, f"error: {reply['error']}")
            continue
        problems = check_reply(reply, m)
        if want.get("outputs") is not None and not _subset(want["outputs"], reply.get("outputs")):
            problems.append(f"outputs {json.dumps(reply.get('outputs'))[:300]} do not match {json.dumps(want['outputs'])[:300]}")
        for n in want.get("files") or []:
            if not any(f.get("name") == n for f in reply.get("files") or []):
                problems.append(f'no file "{n}" in the reply')
        add(name, not problems, "; ".join(problems))
    return checks
