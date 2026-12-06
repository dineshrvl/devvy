"""A neutral workbook model shared by every spreadsheet source, with file codecs and a three-way merge.

    {"title": "...", "sheets": [{
        "name": "Sheet1", "id": 0,                    # id only for Google Sheets
        "cells": {"A1": {"v": 12.5, "f": "=B1*2", "z": "0.00", "w": "12.50",
                         "s": {"b": true, "i": true, "u": true, "st": true, "c": "#112233", "bg": "#ffee00",
                               "h": "left|center|right", "va": "top|middle|bottom", "wrap": true, "sz": 11, "font": "Arial"}}},
        "merges": ["A1:B2"], "frozen": {"rows": 1, "cols": 0},
        "colWidths": {"0": 120}, "rowHeights": {"0": 30},       # pixels, zero-based index
        "rows": 1000, "cols": 26, "hidden": false}]}

`v` is the value (for a formula cell, the last calculated value), `f` the formula with its leading
"=", `z` the number format, `w` the text as displayed, `s` the basic style. Dates are serial
numbers with a date format, as in Excel and Google Sheets.
"""
from __future__ import annotations

import copy
import csv
import hashlib
import io
import json
import re
from typing import Any, Dict, List, Optional, Tuple

Model = Dict[str, Any]
TABULAR = ("xlsx", "csv", "tsv")
_A1 = re.compile(r"^([A-Z]+)(\d+)$")
_NUM = re.compile(r"^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$")
MAX_STYLE_ONLY_CELLS = 200_000


# -- addresses ----------------------------------------------------------------------------
def col_name(c: int) -> str:
    s = ""
    c += 1
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def col_index(name: str) -> int:
    n = 0
    for ch in name:
        n = n * 26 + ord(ch) - 64
    return n - 1


def a1(r: int, c: int) -> str:
    return f"{col_name(c)}{r + 1}"


def rc(addr: str) -> Tuple[int, int]:
    m = _A1.match(addr)
    if not m:
        raise ValueError(f"Bad cell address {addr!r}")
    return int(m.group(2)) - 1, col_index(m.group(1))


def empty_model(names=("Sheet1",)) -> Model:
    return {"sheets": [{"name": n, "cells": {}} for n in names]}


def sheet_by_name(model: Model, name: str) -> Optional[dict]:
    for s in model.get("sheets", []):
        if s.get("name") == name:
            return s
    return None


def extent(sheet: dict) -> Tuple[int, int]:
    """(rows, cols) needed to hold every cell."""
    rows = cols = 0
    for addr in sheet.get("cells", {}):
        r, c = rc(addr)
        rows, cols = max(rows, r + 1), max(cols, c + 1)
    return rows, cols


# -- normal forms and hashing ---------------------------------------------------------------
def _norm_num(x):
    if isinstance(x, bool):
        return x
    if isinstance(x, int):
        return x
    if isinstance(x, float):
        if x != x or x in (float("inf"), float("-inf")):
            return str(x)
        if x.is_integer() and abs(x) < 1e15:
            return int(x)
        return float(f"{x:.15g}")
    return x


def norm_formula(f: str) -> str:
    """Formulas compare without regard to letter case outside string literals."""
    parts = f.strip().split('"')
    return '"'.join(p.upper() if i % 2 == 0 else p for i, p in enumerate(parts))


def display(cell: Optional[dict]) -> str:
    """The text a person sees in the cell."""
    if not cell:
        return ""
    if cell.get("w") is not None:
        return str(cell["w"])
    v = cell.get("v")
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    v = _norm_num(v)
    return str(v)


def content_of(cell: Optional[dict], text_mode: bool = False):
    """What the cell holds: its formula, or its value. Calculated values of formulas are ignored."""
    if not cell:
        return None
    if text_mode:
        return display(cell) or None
    if cell.get("f"):
        return ["f", norm_formula(str(cell["f"]))]
    v = cell.get("v")
    if v is None or v == "":
        return None
    return ["v", _norm_num(v)]


def format_of(cell: Optional[dict]):
    if not cell:
        return None
    z = cell.get("z")
    z = None if z in (None, "", "General") else z
    s = {k: v for k, v in (cell.get("s") or {}).items() if v not in (None, False, "")}
    if not z and not s:
        return None
    return [z, json.dumps(s, sort_keys=True)]


def _layout(sheet: dict):
    fr = sheet.get("frozen") or {}
    return [sorted(sheet.get("merges") or []), [int(fr.get("rows") or 0), int(fr.get("cols") or 0)],
            sorted((str(k), int(v)) for k, v in (sheet.get("colWidths") or {}).items())]


def model_hash(model: Model, *, formats: bool = True, text_mode: bool = False) -> str:
    h = hashlib.sha256()
    for sheet in model.get("sheets", []):
        rows = []
        for addr in sorted(sheet.get("cells", {})):
            cell = sheet["cells"][addr]
            c = content_of(cell, text_mode)
            f = format_of(cell) if formats and not text_mode else None
            if c is not None or f is not None:
                rows.append([addr, c, f])
        h.update(json.dumps([sheet.get("name"), rows, _layout(sheet) if formats and not text_mode else None],
                            sort_keys=True, ensure_ascii=False).encode("utf-8"))
    return h.hexdigest()


def bytes_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# -- CSV / TSV ------------------------------------------------------------------------------
def from_csv(data: bytes, delimiter: str = ",", name: str = "Sheet1") -> Model:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")
    cells = {}
    for r, row in enumerate(csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)):
        for c, value in enumerate(row):
            if value != "":
                cells[a1(r, c)] = {"v": value}
    return {"sheets": [{"name": name, "cells": cells}]}


def to_csv(model: Model, delimiter: str = ",", sheet: Optional[str] = None) -> bytes:
    sheets = model.get("sheets", [])
    sh = (sheet_by_name(model, sheet) if sheet else None) or (sheets[0] if sheets else {"cells": {}})
    rows, cols = extent(sh)
    grid = [[""] * cols for _ in range(rows)]
    for addr, cell in sh.get("cells", {}).items():
        r, c = rc(addr)
        grid[r][c] = display(cell)
    for row in grid:
        while row and row[-1] == "":
            row.pop()
    out = io.StringIO(newline="")
    csv.writer(out, delimiter=delimiter, lineterminator="\n").writerows(grid)
    return out.getvalue().encode("utf-8")


def typed(text: str):
    """Guess the value a person meant when typing `text` into a spreadsheet (used for CSV into typed stores)."""
    t = text.strip()
    if t.upper() in ("TRUE", "FALSE"):
        return t.upper() == "TRUE"
    if _NUM.match(t) and not (len(t) > 1 and t[0] == "0" and t[1].isdigit()) and len(t.lstrip("-").split(".")[0]) < 16:
        try:
            return _norm_num(float(t))
        except ValueError:
            pass
    return text


# -- XLSX -----------------------------------------------------------------------------------
def _rgb(color) -> Optional[str]:
    try:
        if color is not None and color.type == "rgb" and isinstance(color.rgb, str) and len(color.rgb) == 8:
            return "#" + color.rgb[2:].lower()
    except Exception:
        pass
    return None


def from_xlsx(data: bytes, *, cached_values: bool = True) -> Model:
    from openpyxl import load_workbook
    from openpyxl.utils.datetime import to_excel
    import datetime as dt

    wb = load_workbook(io.BytesIO(data))
    values = None
    if cached_values and len(data) < 30 * 1024 * 1024:
        try:
            values = load_workbook(io.BytesIO(data), data_only=True, read_only=False)
        except Exception:
            values = None
    try:
        default_font = wb._fonts[0]
        dname, dsize = default_font.name, default_font.sz
    except Exception:
        dname, dsize = "Calibri", 11
    model: Model = {"sheets": []}
    for ws in wb.worksheets:
        vs = values[ws.title] if values is not None and ws.title in values.sheetnames else None
        cells: Dict[str, dict] = {}
        style_only = 0
        for row in ws.iter_rows():
            for cell in row:
                value = cell.value
                has_style = cell.has_style
                if value is None and not has_style:
                    continue
                out: dict = {}
                if value is not None:
                    if cell.data_type == "f":
                        text = getattr(value, "text", value)        # array formulas carry .text
                        out["f"] = text if str(text).startswith("=") else "=" + str(text)
                        if vs is not None:
                            cv = vs[cell.coordinate].value
                            if isinstance(cv, (dt.datetime, dt.date, dt.time, dt.timedelta)):
                                cv = to_excel(cv)
                            if cv is not None:
                                out["v"] = _norm_num(cv)
                    elif isinstance(value, (dt.datetime, dt.date, dt.time, dt.timedelta)):
                        out["v"] = _norm_num(to_excel(value))
                    elif isinstance(value, (bool, int, float)):
                        out["v"] = _norm_num(value)
                    else:
                        out["v"] = str(value)
                        if cell.data_type == "e":
                            out["t"] = "e"
                if has_style:
                    if cell.number_format and cell.number_format != "General":
                        out["z"] = cell.number_format
                    s: dict = {}
                    f = cell.font
                    if f is not None:
                        if f.b:
                            s["b"] = True
                        if f.i:
                            s["i"] = True
                        if f.u:
                            s["u"] = True
                        if f.strike:
                            s["st"] = True
                        c = _rgb(f.color)
                        if c and c != "#000000":
                            s["c"] = c
                        if f.sz and f.sz != dsize:
                            s["sz"] = _norm_num(float(f.sz))
                        if f.name and f.name != dname:
                            s["font"] = f.name
                    fill = cell.fill
                    if fill is not None and fill.fill_type == "solid":
                        bg = _rgb(fill.fgColor)
                        if bg:
                            s["bg"] = bg
                    al = cell.alignment
                    if al is not None:
                        if al.horizontal in ("left", "center", "right"):
                            s["h"] = al.horizontal
                        if al.vertical in ("top", "center", "bottom"):
                            s["va"] = "middle" if al.vertical == "center" else al.vertical
                        if al.wrap_text:
                            s["wrap"] = True
                    if s:
                        out["s"] = s
                if not out:
                    continue
                if "v" not in out and "f" not in out:
                    style_only += 1
                    if style_only > MAX_STYLE_ONLY_CELLS:
                        continue
                cells[cell.coordinate] = out
        sheet: dict = {"name": ws.title, "cells": cells}
        if ws.merged_cells.ranges:
            sheet["merges"] = sorted(str(r) for r in ws.merged_cells.ranges)
        if ws.freeze_panes:
            r, c = rc(ws.freeze_panes)
            if r or c:
                sheet["frozen"] = {"rows": r, "cols": c}
        widths = {}
        for letter, dim in ws.column_dimensions.items():
            if dim.width and dim.customWidth:
                for c in range((dim.min or col_index(letter) + 1) - 1, min(dim.max or col_index(letter) + 1, 16384)):
                    widths[str(c)] = int(round(dim.width * 7 + 5))
                    if len(widths) > 2000:
                        break
        if widths:
            sheet["colWidths"] = widths
        heights = {str(i - 1): int(round(d.height * 4 / 3)) for i, d in ws.row_dimensions.items() if d.height}
        if heights:
            sheet["rowHeights"] = heights
        if ws.sheet_state != "visible":
            sheet["hidden"] = True
        model["sheets"].append(sheet)
    return model


def _style_cell(cell, data: dict, *, reset: bool) -> None:
    from openpyxl.styles import Alignment, Font, PatternFill
    s = data.get("s") or {}
    if "z" in data or reset:
        cell.number_format = data.get("z") or "General"
    if not s and not reset:
        return
    base = cell.font
    cell.font = Font(name=s.get("font") or (base.name if base is not None else None), sz=s.get("sz") or (base.sz if base is not None else None),
                     b=bool(s.get("b")), i=bool(s.get("i")), u="single" if s.get("u") else None, strike=bool(s.get("st")) or None,
                     color=("FF" + s["c"][1:].upper()) if s.get("c") else None)
    if s.get("bg"):
        cell.fill = PatternFill(fill_type="solid", fgColor="FF" + s["bg"][1:].upper())
    elif reset:
        cell.fill = PatternFill(fill_type=None)
    if s.get("h") or s.get("va") or s.get("wrap") or reset:
        cell.alignment = Alignment(horizontal=s.get("h"), vertical="center" if s.get("va") == "middle" else s.get("va"),
                                   wrap_text=True if s.get("wrap") else None)


def _write_cell(ws, addr: str, data: Optional[dict], *, reset: bool = False) -> None:
    cell = ws[addr]
    if type(cell).__name__ == "MergedCell":
        return
    if not data:
        cell.value = None
        if reset:
            _style_cell(cell, {}, reset=True)
        return
    cell.value = data["f"] if data.get("f") else data.get("v")
    _style_cell(cell, data, reset=reset)


def _write_layout(ws, sheet: dict) -> None:
    from openpyxl.utils import get_column_letter
    want = set(sheet.get("merges") or [])
    have = {str(r) for r in ws.merged_cells.ranges}
    for r in have - want:
        ws.unmerge_cells(r)
    for r in sorted(want - have):
        ws.merge_cells(r)
    fr = sheet.get("frozen") or {}
    ws.freeze_panes = a1(int(fr.get("rows") or 0), int(fr.get("cols") or 0)) if (fr.get("rows") or fr.get("cols")) else None
    for c, px in (sheet.get("colWidths") or {}).items():
        ws.column_dimensions[get_column_letter(int(c) + 1)].width = max(1.0, (int(px) - 5) / 7)
    for r, px in (sheet.get("rowHeights") or {}).items():
        ws.row_dimensions[int(r) + 1].height = int(px) * 3 / 4
    ws.sheet_state = "hidden" if sheet.get("hidden") else "visible"


def to_xlsx(model: Model) -> bytes:
    from openpyxl import Workbook
    wb = Workbook()
    wb.remove(wb.active)
    sheets = model.get("sheets") or [{"name": "Sheet1", "cells": {}}]
    for sheet in sheets:
        ws = wb.create_sheet(title=safe_sheet_name(sheet.get("name") or "Sheet"))
        for addr, data in sheet.get("cells", {}).items():
            _write_cell(ws, addr, data)
        _write_layout(ws, sheet)
    if all(s.get("hidden") for s in sheets):
        wb.worksheets[0].sheet_state = "visible"
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def safe_sheet_name(name: str) -> str:
    return re.sub(r"[\[\]:*?/\\]", "_", name)[:31] or "Sheet"


def patch_xlsx(carrier: bytes, carrier_model: Model, target: Model) -> bytes:
    """Rewrite `carrier` so its cells match `target`, touching only what differs. Everything openpyxl
    keeps on a load and save (styles, names, validation, conditional formats) survives; charts do not."""
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(carrier))
    wanted = [s.get("name") for s in target.get("sheets", [])]
    for ws in list(wb.worksheets):
        if ws.title not in wanted and len(wb.worksheets) > 1:
            wb.remove(ws)
    for sheet in target.get("sheets", []):
        name = sheet.get("name") or "Sheet"
        if name in wb.sheetnames:
            ws = wb[name]
            old = (sheet_by_name(carrier_model, name) or {}).get("cells", {})
            new = sheet.get("cells", {})
            for addr in set(old) | set(new):
                o, n = old.get(addr), new.get(addr)
                content_changed = content_of(o) != content_of(n)
                format_changed = format_of(o) != format_of(n)
                if not content_changed and not format_changed:
                    continue
                if not format_changed:
                    cell = ws[addr]
                    if type(cell).__name__ != "MergedCell":
                        cell.value = (n["f"] if n.get("f") else n.get("v")) if n else None
                else:
                    _write_cell(ws, addr, n, reset=True)
            if _layout(sheet) != _layout(sheet_by_name(carrier_model, name) or {}):
                _write_layout(ws, sheet)
        else:
            ws = wb.create_sheet(title=safe_sheet_name(name))
            for addr, data in sheet.get("cells", {}).items():
                _write_cell(ws, addr, data)
            _write_layout(ws, sheet)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def parse(data: bytes, fmt: str) -> Model:
    if fmt == "xlsx":
        return from_xlsx(data)
    if fmt == "csv":
        return from_csv(data, ",")
    if fmt == "tsv":
        return from_csv(data, "\t")
    raise ValueError(f"'{fmt}' is not a spreadsheet format this app can read cell by cell.")


def render(model: Model, fmt: str, sheet: Optional[str] = None) -> bytes:
    if fmt == "xlsx":
        return to_xlsx(model)
    if fmt == "csv":
        return to_csv(model, ",", sheet)
    if fmt == "tsv":
        return to_csv(model, "\t", sheet)
    raise ValueError(f"'{fmt}' is not a spreadsheet format this app can write.")


# -- three-way merge ------------------------------------------------------------------------
def _brief(cell: Optional[dict]) -> Optional[dict]:
    if not cell:
        return None
    out = {k: cell[k] for k in ("v", "f", "z") if cell.get(k) not in (None, "")}
    out["text"] = display(cell) if not cell.get("f") else str(cell["f"])
    return out


def _sheet_changed(a: Optional[dict], b: Optional[dict], text_mode: bool) -> bool:
    one = {"sheets": [a]} if a else {"sheets": []}
    two = {"sheets": [b]} if b else {"sheets": []}
    return model_hash(one, text_mode=text_mode) != model_hash(two, text_mode=text_mode)


def merge3(base_local: Model, local: Model, base_remote: Model, remote: Model, *,
           choices: Optional[Dict[str, str]] = None, default: Optional[str] = None, text_mode: bool = False) -> dict:
    """Merge local and remote edits made since the last sync.

    Each side is compared with its own copy of the base (they are the same document, read from
    the two places), so differences in how the two stores write a file never look like edits.
    The result starts from `remote` and takes local edits. A cell changed on both sides to
    different things is a conflict: `choices[id]` ("local" or "remote") or `default` decides it,
    and without either it is listed as unresolved and the remote value is kept in the draft.
    """
    choices = choices or {}
    merged = copy.deepcopy(remote)
    conflicts: List[dict] = []
    warnings: List[str] = []
    auto_local = auto_remote = 0

    def pick(cid: str, entry: dict) -> str:
        choice = choices.get(cid) or default
        entry["id"] = cid
        entry["choice"] = choice if choice in ("local", "remote") else None
        conflicts.append(entry)
        return entry["choice"] or "remote"

    names: List[str] = []
    for m in (remote, local, base_remote, base_local):
        for s in m.get("sheets", []):
            if s.get("name") not in names:
                names.append(s.get("name"))

    for name in names:
        bl, l = sheet_by_name(base_local, name), sheet_by_name(local, name)
        br, r = sheet_by_name(base_remote, name), sheet_by_name(remote, name)
        ms = sheet_by_name(merged, name)
        if l is None and r is None:
            continue
        if l is None:                                   # not in local
            if bl is None:                              # added remotely
                auto_remote += len(r.get("cells", {})) or 1
                continue
            if not _sheet_changed(br, r, text_mode):    # deleted locally, untouched remotely
                merged["sheets"].remove(ms)
                auto_local += 1
            elif pick(f"{name}!", {"kind": "sheet", "sheet": name, "cell": None, "base": None,
                                    "local": {"text": "(sheet deleted)"}, "remote": {"text": "(sheet changed)"}}) == "local":
                merged["sheets"].remove(ms)
            continue
        if r is None:                                   # not in remote
            if br is None:                              # added locally
                merged["sheets"].append(copy.deepcopy(l))
                auto_local += len(l.get("cells", {})) or 1
            elif not _sheet_changed(bl, l, text_mode):  # deleted remotely, untouched locally
                auto_remote += 1
            elif pick(f"{name}!", {"kind": "sheet", "sheet": name, "cell": None, "base": None,
                                    "local": {"text": "(sheet changed)"}, "remote": {"text": "(sheet deleted)"}}) == "local":
                merged["sheets"].append(copy.deepcopy(l))
            continue

        blc, lc = (bl or {}).get("cells", {}), l.get("cells", {})
        brc, rcells = (br or {}).get("cells", {}), r.get("cells", {})
        out = ms.setdefault("cells", {})
        for addr in set(blc) | set(lc) | set(brc) | set(rcells):
            lcell, rcell = lc.get(addr), rcells.get(addr)
            parts = (("content", lambda c: content_of(c, text_mode)),) if text_mode else (("content", content_of), ("format", format_of))
            for kind, part in parts:
                l_changed = part(lcell) != part(blc.get(addr))
                r_changed = part(rcell) != part(brc.get(addr))
                if r_changed and not l_changed:
                    auto_remote += 1
                    continue
                if not l_changed:
                    continue
                take_local = True
                if r_changed:
                    if part(lcell) == part(rcell):
                        continue                         # the same edit on both sides
                    cid = f"{name}!{addr}" + ("" if kind == "content" else "#format")
                    take_local = pick(cid, {"kind": kind, "sheet": name, "cell": addr, "base": _brief(brc.get(addr) or blc.get(addr)),
                                            "local": _brief(lcell), "remote": _brief(rcell)}) == "local"
                else:
                    auto_local += 1
                if not take_local:
                    continue
                cur = dict(out.get(addr) or {})
                if kind == "content":
                    for k in ("v", "f", "w", "t", "u"):
                        cur.pop(k, None)
                    if lcell:
                        for k in ("v", "f", "t"):
                            if lcell.get(k) not in (None, ""):
                                cur[k] = lcell[k]
                        if text_mode and "v" in cur:
                            cur["u"] = True              # typed text: the store decides whether it is a number or a date
                else:
                    cur.pop("z", None)
                    cur.pop("s", None)
                    if lcell:
                        for k in ("z", "s"):
                            if lcell.get(k):
                                cur[k] = copy.deepcopy(lcell[k])
                if cur:
                    out[addr] = cur
                else:
                    out.pop(addr, None)
        if not text_mode:
            l_layout, r_layout = _layout(l) != _layout(bl or {}), _layout(r) != _layout(br or {})
            if l_layout and not r_layout:
                for k in ("merges", "frozen", "colWidths"):
                    if l.get(k):
                        ms[k] = copy.deepcopy(l[k])
                    else:
                        ms.pop(k, None)
            elif l_layout and r_layout and _layout(l) != _layout(r):
                warnings.append(f"'{name}': merged cells, frozen panes or column widths were changed in both places; the cloud version was kept.")

    if not merged.get("sheets"):
        merged["sheets"] = [{"name": "Sheet1", "cells": {}}]
    conflicts.sort(key=lambda c: (c["sheet"], rc(c["cell"]) if c["cell"] else (-1, -1), c["kind"]))
    return {"model": merged, "conflicts": conflicts, "unresolved": sum(1 for c in conflicts if not c["choice"]),
            "auto_local": auto_local, "auto_remote": auto_remote, "warnings": warnings}
