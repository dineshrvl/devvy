"""Compile LaTeX to PDF for the Studio LaTeX editor.

POST /api/studio/latex/compile
    form fields: `source` (the .tex text), optional `engine`, optional `format`
    ("pdf" answers with the PDF or an HTTP error; "json" always answers 200 with
    {ok, pdf_base64, log, errors, warnings, engine, seconds} so the editor can show
    the log and jump to the failing lines), optional `files` (images, .bib, .sty or
    other files the document reads; saved beside it by file name).
GET  /api/studio/latex/engine

The source is written to a private temporary directory and compiled by Tectonic
(shipped in backend/bin by scripts/fetch_tectonic.py, or found on PATH), or by
pdflatex / xelatex from a TeX distribution. Tectonic runs with --untrusted, the
TeX Live engines with shell escape off and paranoid file access; every run has a
time limit. Tectonic reruns by itself until references settle; pdflatex is rerun
while its log asks for it. When no engine exists the route answers 501.
"""
import asyncio
import base64
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

router = APIRouter(prefix="/latex")

MAX_SOURCE_BYTES = 2 * 1024 * 1024
MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_FILES = 40
TIMEOUT_SECONDS = 120
# The first Tectonic run downloads the TeX support files it needs into its cache.
FIRST_RUN_TIMEOUT_SECONDS = 420
ENGINES = ("tectonic", "pdflatex", "xelatex")
BUNDLED_TECTONIC = Path(__file__).resolve().parent.parent / "bin" / ("tectonic.exe" if sys.platform == "win32" else "tectonic")

NOT_INSTALLED = (
    "The Full TeX engine is not installed with this backend, so the document cannot be compiled with real TeX. "
    "In the backend folder run `python scripts/fetch_tectonic.py` (it downloads Tectonic into backend/bin; "
    "nothing else to install), then press Compile again. A pdflatex or xelatex on PATH is used too when present. "
    "The preview engine and its PDF download work without it."
)


def find_engine(preferred: Optional[str] = None) -> Optional[Tuple[str, str]]:
    """Return (name, path) of the engine to use, or None when none is installed."""
    order = [preferred] if preferred in ENGINES else []
    order += [e for e in ENGINES if e not in order]
    for name in order:
        if name == "tectonic" and BUNDLED_TECTONIC.is_file() and os.access(BUNDLED_TECTONIC, os.X_OK):
            return name, str(BUNDLED_TECTONIC)
        path = shutil.which(name)
        if path:
            return name, path
    return None


def tectonic_cache_ready(path: str) -> bool:
    """False when Tectonic has not downloaded its support files yet, so the next run will be slow."""
    try:
        out = subprocess.run([path, "-X", "show", "user-cache-dir"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, timeout=10, shell=False).stdout.decode("utf-8", "replace").strip()
        cache = Path(out.splitlines()[-1]) if out else None
        if not cache or not cache.is_dir():
            return False
        # A used cache holds format files and bundle data; an empty or missing one means a first run.
        return any(p.is_file() and p.stat().st_size > 100_000 for p in cache.rglob("*"))
    except Exception:
        return True


def build_command(name: str, path: str, workdir: str) -> List[str]:
    if name == "tectonic":
        # --untrusted turns off shell escape and every other feature that can run commands.
        return [path, "--untrusted", "--keep-logs", "--chatter", "minimal", "--outdir", workdir, "main.tex"]
    return [path, "-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "-file-line-error",
            f"-output-directory={workdir}", "main.tex"]


_FILE_LINE = re.compile(r"^(?:(error|warning):\s*)?(?:\./)?([^\s:]+):(\d+):\s*(.*)$", re.I)
# File-reading commands that point outside the working directory. TeX can build paths in other ways, so this
# is a guard against the obvious cases, not a sandbox; the engine itself also runs with --untrusted.
_OUTSIDE_PATH = re.compile(
    r"\\(?:input|include|includegraphics|includepdf|verbatiminput|lstinputlisting|bibliography|addbibresource|openin\b[^=]*=|usepackage|RequirePackage|documentclass|subfile|import)"
    r"\s*(?:\[[^\]]*\])?\s*\{?\s*(?:[A-Za-z]:[\\/]|[/~]|(?:[^}\s]*/)?\.\./)")
_LATEX_WARNING = re.compile(r"^(?:LaTeX|Package|Class)(?: \S+)? Warning: (.*?)(?: on input line (\d+))?\.?$")
_BOX_WARNING = re.compile(r"^((?:Over|Under)full \\[hv]box .*?) at lines (\d+)--\d+")


def parse_issues(text: str) -> Tuple[List[Dict], List[Dict]]:
    """Errors and warnings with source lines, read from engine output and the TeX log."""
    errors: List[Dict] = []
    warnings: List[Dict] = []
    seen = set()

    def add(kind: List[Dict], line: Optional[int], message: str, file: str = "main.tex", context: str = ""):
        message = message.strip()
        key = (id(kind), line, message)
        if not message or key in seen or len(kind) >= 200:
            return
        seen.add(key)
        kind.append({"line": line, "message": message, "file": file, "context": context.strip()})

    lines = text.replace("\r\n", "\n").split("\n")
    for i, raw in enumerate(lines):
        line = raw.rstrip()
        m = _FILE_LINE.match(line)
        if m:
            level, file, num, msg = m.group(1), m.group(2), int(m.group(3)), m.group(4)
            context = ""
            # TeX prints the place as "l.12 text read so far" a few lines below.
            for follow in lines[i + 1:i + 8]:
                c = re.match(r"^l\.(\d+)\s?(.*)$", follow)
                if c:
                    context = c.group(2)
                    break
            if file != "main.tex":
                msg, num = f"{file}:{num}: {msg}", None
            add(warnings if (level or "").lower() == "warning" else errors, num, msg, file, context)
            continue
        if line.startswith("! "):
            num, context = None, ""
            for follow in lines[i + 1:i + 12]:
                c = re.match(r"^l\.(\d+)\s?(.*)$", follow)
                if c:
                    num, context = int(c.group(1)), c.group(2)
                    break
            msg = line[2:]
            # "! LaTeX Error: ..." may continue on the next line.
            if msg.endswith("Error:") and i + 1 < len(lines):
                msg += " " + lines[i + 1].strip()
            add(errors, num, msg, context=context)
            continue
        if line.lower().startswith("error:"):
            add(errors, None, line[6:])
            continue
        if line.lower().startswith("warning:"):
            add(warnings, None, line[8:])
            continue
        w = _LATEX_WARNING.match(line)
        if w:
            msg, num = w.group(1), w.group(2)
            if num is None and i + 1 < len(lines):
                cont = re.search(r"on input line (\d+)", lines[i + 1])
                if cont:
                    num = cont.group(1)
                    msg = (msg + " " + lines[i + 1].strip()).split(" on input line")[0]
            add(warnings, int(num) if num else None, msg)
            continue
        b = _BOX_WARNING.match(line)
        if b:
            add(warnings, int(b.group(2)), b.group(1))
    # The same error is reported once by the engine and once in the log: keep one, with its context.
    noise = ("something bad happened inside", "unrecoverable error", "halted on potentially-recoverable error")
    merged: Dict[Tuple, Dict] = {}
    for e in errors:
        if any(n in e["message"] for n in noise):
            continue
        key = (e["line"], e["message"].rstrip(".").lower())
        if key not in merged or (e["context"] and not merged[key]["context"]):
            merged[key] = e
    with_line = {k[1] for k in merged if k[0]}
    errors = [e for k, e in merged.items() if k[0] or k[1] not in with_line]
    return errors, warnings


def error_summary(log: str) -> str:
    """The useful part of a LaTeX log: error lines with a little context."""
    lines = log.replace("\r\n", "\n").split("\n")
    picked: List[str] = []
    for i, line in enumerate(lines):
        if line.startswith("!") or re.match(r"^(error:\s*)?(\./)?main\.tex:\d+:", line) or line.lower().startswith("error:"):
            picked.extend(l for l in lines[i:i + 4] if l.strip())
            if len(picked) > 40:
                break
    text = "\n".join(picked) if picked else "\n".join(l for l in lines[-25:] if l.strip())
    return text[:4000]


def safe_name(name: str) -> Optional[str]:
    """A plain file name for an attached file, or None when it must not be written."""
    base = Path(name.replace("\\", "/")).name
    if not base or base.startswith(".") or base.lower() in {"main.tex", "main.pdf", "main.log", "main.aux"}:
        return None
    if not re.match(r"^[\w][\w .()+-]{0,120}$", base):
        return None
    return base


def run_compile(source: str, engine: Tuple[str, str], files: Optional[List[Tuple[str, bytes]]] = None) -> Dict:
    """Compile and return {ok, pdf, log, output, engine, seconds, timed_out}. Never raises for TeX errors."""
    name, path = engine
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="devvy-latex-") as workdir:
        Path(workdir, "main.tex").write_text(source, encoding="utf-8")
        for fname, data in files or []:
            Path(workdir, fname).write_bytes(data)
        from studio.exec_routes import without_engine_credentials
        env = without_engine_credentials(dict(os.environ))
        # TeX Live: "paranoid" file access. No reading or writing outside the working directory, no dotfiles.
        env.update({"openin_any": "p", "openout_any": "p", "shell_escape": "f", "TEXMFOUTPUT": workdir})
        cmd = build_command(name, path, workdir)
        timeout = TIMEOUT_SECONDS
        if name == "tectonic" and not tectonic_cache_ready(path):
            timeout = FIRST_RUN_TIMEOUT_SECONDS
        output = ""
        timed_out = False
        log_file = Path(workdir, "main.log")
        # Tectonic reruns by itself until references settle. pdflatex is rerun while the log asks for it.
        for _ in range(1 if name == "tectonic" else 4):
            try:
                proc = subprocess.run(cmd, cwd=workdir, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                      stderr=subprocess.STDOUT, timeout=timeout, shell=False)
            except subprocess.TimeoutExpired as e:
                timed_out = True
                output = (e.stdout or b"").decode("utf-8", errors="replace")
                break
            output = proc.stdout.decode("utf-8", errors="replace")
            if proc.returncode != 0:
                break
            log_now = log_file.read_text(encoding="utf-8", errors="replace") if log_file.exists() else ""
            if not re.search(r"Rerun to get|Rerun LaTeX|No file main\.(toc|aux|lof|lot)", log_now):
                break
        log = log_file.read_text(encoding="utf-8", errors="replace") if log_file.exists() else ""
        pdf_file = Path(workdir, "main.pdf")
        pdf = pdf_file.read_bytes() if pdf_file.exists() and pdf_file.stat().st_size > 0 and not timed_out else None
        if timed_out:
            output += (f"\nerror: The run was stopped after {timeout} seconds. Check the document for an endless loop. "
                       "If this was the first compile, the engine was still downloading TeX files: try again.")
        return {"ok": pdf is not None, "pdf": pdf, "log": log, "output": output, "engine": name,
                "seconds": round(time.monotonic() - started, 2), "timed_out": timed_out}


def compile_source(source: str, engine: Tuple[str, str]) -> bytes:
    """Compile and return the PDF, or raise an HTTP error that carries the useful part of the log."""
    r = run_compile(source, engine)
    if r["timed_out"]:
        raise HTTPException(status_code=408, detail=f"The LaTeX run was stopped for taking too long. "
                            "Check the document for an endless loop, or for packages that still have to be downloaded.")
    if not r["ok"]:
        log, output = r["log"], r["output"]
        detail = error_summary(output if re.search(r"^error:", output, re.M) else (log or output)) or error_summary(output)
        raise HTTPException(status_code=422, detail=f"LaTeX could not build the document ({r['engine']}).\n\n{detail}")
    return r["pdf"]


@router.get("/engine")
async def engine_info():
    """Which LaTeX engine will be used, if any, and whether its first run still has files to download."""
    found = find_engine()
    first_run = False
    if found and found[0] == "tectonic":
        first_run = not await asyncio.to_thread(tectonic_cache_ready, found[1])
    return {"available": found is not None, "engine": found[0] if found else None,
            "bundled": bool(found and found[1] == str(BUNDLED_TECTONIC)), "first_run": first_run,
            "message": None if found else NOT_INSTALLED}


@router.post("/compile")
async def compile_latex(source: str = Form(...), engine: Optional[str] = Form(None), format: str = Form("pdf"),
                        files: List[UploadFile] = File(default=[])):
    if not source.strip():
        raise HTTPException(status_code=400, detail="The document is empty.")
    if len(source.encode("utf-8")) > MAX_SOURCE_BYTES:
        raise HTTPException(status_code=413, detail="The document is larger than 2 MB, which is more than this tool compiles.")
    if "\\documentclass" not in source:
        raise HTTPException(status_code=400, detail="The document has no \\documentclass line. A LaTeX file starts with "
                            "\\documentclass{article} and puts its text between \\begin{document} and \\end{document}.")
    outside = _OUTSIDE_PATH.search(source)
    if outside:
        line = source.count("\n", 0, outside.start()) + 1
        raise HTTPException(status_code=400, detail=f"Line {line} reads a file from outside the document's folder "
                            "(an absolute path, ~ or ..). Attach the file and refer to it by its name alone.")
    found = find_engine(engine)
    if not found:
        raise HTTPException(status_code=501, detail=NOT_INSTALLED)
    extra: List[Tuple[str, bytes]] = []
    for up in (files or [])[:MAX_FILES]:
        fname = safe_name(up.filename or "")
        if not fname:
            raise HTTPException(status_code=400, detail=f"The attached file name {up.filename!r} cannot be used. "
                                "Use plain names such as figure1.png or refs.bib.")
        data = await up.read()
        if len(data) > MAX_FILE_BYTES:
            raise HTTPException(status_code=413, detail=f"{fname} is larger than 25 MB.")
        extra.append((fname, data))
    if format != "json":
        if extra:
            r = await asyncio.to_thread(run_compile, source, found, extra)
            if not r["ok"]:
                raise HTTPException(status_code=422, detail=f"LaTeX could not build the document ({r['engine']}).\n\n"
                                    f"{error_summary(r['output'] + chr(10) + r['log'])}")
            pdf = r["pdf"]
        else:
            pdf = await asyncio.to_thread(compile_source, source, found)
        return Response(content=pdf, media_type="application/pdf",
                        headers={"Content-Disposition": 'inline; filename="document.pdf"', "X-Latex-Engine": found[0]})
    r = await asyncio.to_thread(run_compile, source, found, extra)
    errors, warnings = parse_issues(r["output"] + "\n" + r["log"])
    if not r["ok"] and not errors:
        errors = [{"line": None, "message": error_summary(r["output"] or r["log"]) or "The engine stopped without a message.",
                   "file": "main.tex", "context": ""}]
    full_log = (r["output"].strip() + "\n\n" + r["log"]).strip()
    return {"ok": r["ok"], "pdf_base64": base64.b64encode(r["pdf"]).decode("ascii") if r["pdf"] else None,
            "errors": errors if not r["ok"] else [], "warnings": warnings, "log": full_log[-400_000:],
            "engine": r["engine"], "seconds": r["seconds"], "timed_out": r["timed_out"]}
