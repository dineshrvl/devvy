"""Google Sheets through the Sheets API v4: read a spreadsheet into the neutral workbook model,
write changes back as batched updates (only the cells that differ), and create new spreadsheets.

Writing cell by cell, rather than re-uploading an .xlsx, leaves everything the model does not carry
(charts, data validation, conditional formats, protected ranges, comments) untouched in the sheet.
"""
from __future__ import annotations

import random
import re
from typing import Dict, List, Optional, Tuple

from .base import BadRequest, ConnectorError
from .google_drive import GoogleDriveConnector
from .workbook import Model, a1, col_name, content_of, extent, format_of, rc, sheet_by_name, typed

API = "https://sheets.googleapis.com/v4/spreadsheets"
READ_FIELDS = (
    "spreadsheetId,spreadsheetUrl,properties(title,locale,timeZone),"
    "sheets(properties(sheetId,title,index,hidden,gridProperties(rowCount,columnCount,frozenRowCount,frozenColumnCount)),merges,"
    "data(startRow,startColumn,columnMetadata(pixelSize),rowMetadata(pixelSize),"
    "rowData(values(userEnteredValue,effectiveValue,formattedValue,"
    "userEnteredFormat(numberFormat,backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,"
    "textFormat(bold,italic,underline,strikethrough,fontSize,fontFamily,foregroundColor)))))")
CELL_FIELDS = ("userEnteredValue,userEnteredFormat.numberFormat,userEnteredFormat.backgroundColor,userEnteredFormat.textFormat,"
               "userEnteredFormat.horizontalAlignment,userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy")
DEFAULT_COL_PX, DEFAULT_ROW_PX = 100, 21
MAX_CELLS_PER_CALL = 40_000
H_IN = {"LEFT": "left", "CENTER": "center", "RIGHT": "right"}
V_IN = {"TOP": "top", "MIDDLE": "middle", "BOTTOM": "bottom"}


# -- reading --------------------------------------------------------------------------------
def _hex(color: Optional[dict]) -> Optional[str]:
    if not color:
        return None
    ch = lambda k: max(0, min(255, int(round(float(color.get(k, 0)) * 255))))  # noqa: E731
    return f"#{ch('red'):02x}{ch('green'):02x}{ch('blue'):02x}"


def _value(ev: Optional[dict]):
    if not ev:
        return None
    if "numberValue" in ev:
        v = ev["numberValue"]
        return int(v) if isinstance(v, float) and v.is_integer() and abs(v) < 1e15 else v
    if "stringValue" in ev:
        return ev["stringValue"]
    if "boolValue" in ev:
        return bool(ev["boolValue"])
    return None


def cell_from_api(cd: dict) -> Optional[dict]:
    out: dict = {}
    uev, ev = cd.get("userEnteredValue") or {}, cd.get("effectiveValue") or {}
    if "formulaValue" in uev:
        out["f"] = uev["formulaValue"]
        if "errorValue" in ev:
            out["v"], out["t"] = cd.get("formattedValue") or "#ERROR!", "e"
        else:
            v = _value(ev)
            if v is not None:
                out["v"] = v
    else:
        v = _value(uev)
        if v is not None and v != "":
            out["v"] = v
    if cd.get("formattedValue") not in (None, "") and ("v" in out or "f" in out):
        out["w"] = cd["formattedValue"]
    fmt = cd.get("userEnteredFormat") or {}
    pattern = (fmt.get("numberFormat") or {}).get("pattern")
    if pattern:
        out["z"] = pattern
    elif (fmt.get("numberFormat") or {}).get("type") == "TEXT":
        out["z"] = "@"
    s: dict = {}
    tf = fmt.get("textFormat") or {}
    for key, name in (("bold", "b"), ("italic", "i"), ("underline", "u"), ("strikethrough", "st")):
        if tf.get(key):
            s[name] = True
    c = _hex(tf.get("foregroundColor"))
    if c and c != "#000000":
        s["c"] = c
    if tf.get("fontSize") and tf["fontSize"] != 10:
        s["sz"] = tf["fontSize"]
    if tf.get("fontFamily") and tf["fontFamily"] != "Arial":
        s["font"] = tf["fontFamily"]
    bg = _hex(fmt.get("backgroundColor"))
    if bg and bg != "#ffffff":
        s["bg"] = bg
    if fmt.get("horizontalAlignment") in H_IN:
        s["h"] = H_IN[fmt["horizontalAlignment"]]
    if fmt.get("verticalAlignment") in V_IN and fmt["verticalAlignment"] != "BOTTOM":
        s["va"] = V_IN[fmt["verticalAlignment"]]
    if fmt.get("wrapStrategy") == "WRAP":
        s["wrap"] = True
    if s:
        out["s"] = s
    return out or None


def model_from_api(data: dict) -> Model:
    model: Model = {"title": (data.get("properties") or {}).get("title") or "", "id": data.get("spreadsheetId"),
                    "url": data.get("spreadsheetUrl"), "sheets": []}
    ordered = sorted(data.get("sheets", []), key=lambda s: (s.get("properties") or {}).get("index", 0))
    for sh in ordered:
        p = sh.get("properties") or {}
        if "gridProperties" not in p:
            continue          # a chart sheet has no grid
        grid = p.get("gridProperties") or {}
        cells: Dict[str, dict] = {}
        widths: Dict[str, int] = {}
        heights: Dict[str, int] = {}
        for block in sh.get("data", []):
            r0, c0 = block.get("startRow", 0), block.get("startColumn", 0)
            for r, row in enumerate(block.get("rowData", [])):
                for c, cd in enumerate(row.get("values", [])):
                    cell = cell_from_api(cd) if cd else None
                    if cell:
                        cells[a1(r0 + r, c0 + c)] = cell
            for c, m in enumerate(block.get("columnMetadata", [])):
                if m.get("pixelSize") and m["pixelSize"] != DEFAULT_COL_PX:
                    widths[str(c0 + c)] = m["pixelSize"]
            for r, m in enumerate(block.get("rowMetadata", [])):
                if m.get("pixelSize") and m["pixelSize"] != DEFAULT_ROW_PX:
                    heights[str(r0 + r)] = m["pixelSize"]
        sheet: dict = {"name": p.get("title") or "Sheet", "id": p.get("sheetId", 0), "cells": cells,
                       "rows": grid.get("rowCount", 1000), "cols": grid.get("columnCount", 26)}
        merges = [f"{a1(m.get('startRowIndex', 0), m.get('startColumnIndex', 0))}:{a1(m['endRowIndex'] - 1, m['endColumnIndex'] - 1)}"
                  for m in sh.get("merges", []) if "endRowIndex" in m and "endColumnIndex" in m]
        if merges:
            sheet["merges"] = sorted(merges)
        if grid.get("frozenRowCount") or grid.get("frozenColumnCount"):
            sheet["frozen"] = {"rows": grid.get("frozenRowCount", 0), "cols": grid.get("frozenColumnCount", 0)}
        if widths:
            sheet["colWidths"] = widths
        if heights:
            sheet["rowHeights"] = heights
        if p.get("hidden"):
            sheet["hidden"] = True
        model["sheets"].append(sheet)
    return model


# -- writing --------------------------------------------------------------------------------
def _color(hex_: str) -> dict:
    h = hex_.lstrip("#")
    return {"red": int(h[0:2], 16) / 255, "green": int(h[2:4], 16) / 255, "blue": int(h[4:6], 16) / 255}


def number_format_type(pattern: str) -> str:
    p = re.sub(r'"[^"]*"|\[[^\]]*\]|\\.', "", pattern)
    low = p.lower()
    if p == "@":
        return "TEXT"
    has_date = bool(re.search(r"[yd]", low)) or bool(re.search(r"m{3,}", low)) or ("m" in low and not re.search(r"[hs]", low))
    has_time = bool(re.search(r"[hs]", low)) or "am/pm" in low
    if has_date and has_time:
        return "DATE_TIME"
    if has_date and not re.search(r"[0#]", p):
        return "DATE"
    if has_time and not re.search(r"[0#]", p.replace("0", "", 0)) or (has_time and not has_date and re.search(r"[hs]", low)):
        return "TIME"
    if "%" in p:
        return "PERCENT"
    if re.search(r"[$€£¥₹]", pattern):
        return "CURRENCY"
    if "e+" in low or "e-" in low:
        return "SCIENTIFIC"
    return "NUMBER"


def cell_to_api(cell: Optional[dict]) -> dict:
    """CellData for updateCells. An empty dict clears the cell."""
    if not cell:
        return {}
    out: dict = {}
    if cell.get("f"):
        out["userEnteredValue"] = {"formulaValue": str(cell["f"])}
    elif cell.get("v") is not None and cell.get("v") != "":
        v = cell["v"]
        if isinstance(v, bool):
            out["userEnteredValue"] = {"boolValue": v}
        elif isinstance(v, (int, float)):
            out["userEnteredValue"] = {"numberValue": v}
        else:
            out["userEnteredValue"] = {"stringValue": str(v)}
    fmt: dict = {}
    if cell.get("z") and cell["z"] != "General":
        fmt["numberFormat"] = {"type": number_format_type(cell["z"]), **({} if cell["z"] == "@" else {"pattern": cell["z"]})}
    s = cell.get("s") or {}
    tf: dict = {}
    for name, key in (("b", "bold"), ("i", "italic"), ("u", "underline"), ("st", "strikethrough")):
        if s.get(name):
            tf[key] = True
    if s.get("c"):
        tf["foregroundColor"] = _color(s["c"])
    if s.get("sz"):
        tf["fontSize"] = int(round(float(s["sz"])))
    if s.get("font"):
        tf["fontFamily"] = s["font"]
    if tf:
        fmt["textFormat"] = tf
    if s.get("bg"):
        fmt["backgroundColor"] = _color(s["bg"])
    if s.get("h"):
        fmt["horizontalAlignment"] = s["h"].upper()
    if s.get("va"):
        fmt["verticalAlignment"] = s["va"].upper()
    if s.get("wrap"):
        fmt["wrapStrategy"] = "WRAP"
    if fmt:
        out["userEnteredFormat"] = fmt
    return out


def _grid_range(sheet_id: int, rng: str) -> dict:
    a, _, b = rng.partition(":")
    r1, c1 = rc(a)
    r2, c2 = rc(b or a)
    return {"sheetId": sheet_id, "startRowIndex": r1, "endRowIndex": r2 + 1, "startColumnIndex": c1, "endColumnIndex": c2 + 1}


def _runs(addrs) -> List[Tuple[int, int, int]]:
    """Group cell addresses into (row, first column, length) runs of neighbours."""
    by_row: Dict[int, List[int]] = {}
    for addr in addrs:
        r, c = rc(addr)
        by_row.setdefault(r, []).append(c)
    runs = []
    for r in sorted(by_row):
        cols = sorted(by_row[r])
        start = prev = cols[0]
        for c in cols[1:]:
            if c != prev + 1:
                runs.append((r, start, prev - start + 1))
                start = c
            prev = c
        runs.append((r, start, prev - start + 1))
    return runs


def _quote(name: str) -> str:
    return "'" + name.replace("'", "''") + "'"


def plan(old: Model, new: Model, *, new_id=lambda: random.randint(1, 2**31 - 2)) -> dict:
    """Work out the calls that turn the spreadsheet `old` (as read from Google) into `new`.

    Returns {"requests": [...batchUpdate requests], "values": [...USER_ENTERED ranges], "cells": n}.
    Sheets are matched by Google's sheet id when `new` carries one, otherwise by name. Cells marked
    "u" (typed text, from CSV) are sent as if typed so Google decides whether they are numbers or dates.
    """
    structure: List[dict] = []
    cells_req: List[dict] = []
    tail: List[dict] = []
    values: List[dict] = []
    count = 0
    old_by_id = {s["id"]: s for s in old.get("sheets", []) if "id" in s}
    old_by_name = {s["name"]: s for s in old.get("sheets", [])}
    matched: Dict[int, dict] = {}
    pairs: List[Tuple[Optional[dict], dict, int]] = []
    for index, sheet in enumerate(new.get("sheets", [])):
        o = old_by_id.get(sheet.get("id")) if sheet.get("id") is not None and sheet.get("id") in old_by_id else old_by_name.get(sheet["name"])
        if o is not None and id(o) in matched:
            o = None
        if o is not None:
            matched[id(o)] = sheet
            sid = o["id"]
            if o["name"] != sheet["name"]:
                structure.append({"updateSheetProperties": {"properties": {"sheetId": sid, "title": sheet["name"]}, "fields": "title"}})
        else:
            sid = new_id()
            rows, cols = extent(sheet)
            structure.append({"addSheet": {"properties": {"sheetId": sid, "title": sheet["name"], "index": index,
                                                          "gridProperties": {"rowCount": max(rows, 1000), "columnCount": max(cols, 26)}}}})
        pairs.append((o, sheet, sid))
    deletes = [{"deleteSheet": {"sheetId": s["id"]}} for s in old.get("sheets", []) if id(s) not in matched]
    # Renames to a name that an about-to-be-deleted sheet holds must come after the delete; adds come first
    # so the spreadsheet never has zero sheets.
    adds = [r for r in structure if "addSheet" in r]
    renames = [r for r in structure if "updateSheetProperties" in r]
    structure = adds + deletes + renames

    for o, sheet, sid in pairs:
        old_cells = (o or {}).get("cells", {})
        new_cells = sheet.get("cells", {})
        rows, cols = extent(sheet)
        if o is not None:
            if rows > o.get("rows", 1000):
                cells_req.append({"appendDimension": {"sheetId": sid, "dimension": "ROWS", "length": rows - o.get("rows", 1000)}})
            if cols > o.get("cols", 26):
                cells_req.append({"appendDimension": {"sheetId": sid, "dimension": "COLUMNS", "length": cols - o.get("cols", 26)}})
        changed_typed, changed_text = [], []
        for addr in set(old_cells) | set(new_cells):
            oc, nc = old_cells.get(addr), new_cells.get(addr)
            if nc is not None and nc.get("u"):
                changed_text.append(addr)
            elif content_of(oc) != content_of(nc) or format_of(oc) != format_of(nc):
                changed_typed.append(addr)
        count += len(changed_typed) + len(changed_text)
        block: Optional[dict] = None
        for r, c, n in _runs(changed_typed):
            row = {"values": [cell_to_api(new_cells.get(a1(r, c + k))) for k in range(n)]}
            if block and block["_c"] == c and block["_n"] == n and block["_r"] + len(block["rows"]) == r:
                block["rows"].append(row)
                continue
            block = {"_r": r, "_c": c, "_n": n, "rows": [row]}
            cells_req.append({"updateCells": {"start": {"sheetId": sid, "rowIndex": r, "columnIndex": c}, "rows": block["rows"], "fields": CELL_FIELDS}})
        for r, c, n in _runs(changed_text):
            values.append({"range": f"{_quote(sheet['name'])}!{a1(r, c)}:{a1(r, c + n - 1)}",
                           "values": [[str(new_cells[a1(r, c + k)].get("v", "")) for k in range(n)]]})
        old_merges, new_merges = set((o or {}).get("merges") or []), set(sheet.get("merges") or [])
        for rng in sorted(old_merges - new_merges):
            tail.append({"unmergeCells": {"range": _grid_range(sid, rng)}})
        for rng in sorted(new_merges - old_merges):
            tail.append({"mergeCells": {"range": _grid_range(sid, rng), "mergeType": "MERGE_ALL"}})
        of, nf = (o or {}).get("frozen") or {}, sheet.get("frozen") or {}
        if (int(of.get("rows") or 0), int(of.get("cols") or 0)) != (int(nf.get("rows") or 0), int(nf.get("cols") or 0)):
            tail.append({"updateSheetProperties": {
                "properties": {"sheetId": sid, "gridProperties": {"frozenRowCount": int(nf.get("rows") or 0), "frozenColumnCount": int(nf.get("cols") or 0)}},
                "fields": "gridProperties.frozenRowCount,gridProperties.frozenColumnCount"}})
        ow, nw = (o or {}).get("colWidths") or {}, sheet.get("colWidths") or {}
        for c in sorted(set(ow) | set(nw), key=int):
            if int(ow.get(c, DEFAULT_COL_PX)) != int(nw.get(c, DEFAULT_COL_PX)):
                tail.append({"updateDimensionProperties": {
                    "range": {"sheetId": sid, "dimension": "COLUMNS", "startIndex": int(c), "endIndex": int(c) + 1},
                    "properties": {"pixelSize": int(nw.get(c, DEFAULT_COL_PX))}, "fields": "pixelSize"}})
    return {"requests": structure + cells_req + tail, "values": values, "cells": count}


def _batches(requests: List[dict]) -> List[List[dict]]:
    out, cur, size = [], [], 0
    for req in requests:
        n = sum(len(r.get("values", [])) for r in req["updateCells"]["rows"]) if "updateCells" in req else 1
        if cur and size + n > MAX_CELLS_PER_CALL:
            out.append(cur)
            cur, size = [], 0
        cur.append(req)
        size += n
    if cur:
        out.append(cur)
    return out


class GoogleSheets:
    def __init__(self, session):
        self.session = session
        self._drive = GoogleDriveConnector(session)

    async def _call(self, method: str, url: str, **kw):
        resp = await self.session.request(method, url, **kw)
        if resp.status_code != 200:
            err = GoogleDriveConnector._error(resp)
            if resp.status_code == 400 and "not supported for this document" in (err.message or ""):
                raise BadRequest("This file is an Excel workbook stored in Drive, not a Google Sheet. Open it as a file instead.")
            raise err
        return resp

    async def read(self, spreadsheet_id: str) -> Model:
        resp = await self._call("GET", f"{API}/{spreadsheet_id}", params={"includeGridData": "true", "fields": READ_FIELDS})
        return model_from_api(resp.json())

    async def write(self, spreadsheet_id: str, old: Model, new: Model) -> dict:
        """Apply the difference between `old` (what Google holds) and `new`."""
        p = plan(old, new)
        steps = [(f"{API}/{spreadsheet_id}:batchUpdate", {"requests": batch}) for batch in _batches(p["requests"])]
        steps += [(f"{API}/{spreadsheet_id}/values:batchUpdate", {"valueInputOption": "USER_ENTERED", "data": p["values"][i:i + 500]})
                  for i in range(0, len(p["values"]), 500)]
        calls = 0
        for url, body in steps:
            try:
                await self._call("POST", url, json=body, idempotent=False)
            except ConnectorError as e:
                # Each call is applied whole or not at all, but a large change takes several: say so when some went through.
                if calls:
                    e.message = (f"Only part of the changes reached the Google Sheet ({calls} of {len(steps)} steps) before this error: "
                                 f"{e.message} Save again to send the rest.")
                    e.partial = True
                raise
            calls += 1
        return {"cells": p["cells"], "calls": calls}

    async def create(self, title: str, model: Model) -> dict:
        """Make a new spreadsheet holding `model`. Returns its id and web link."""
        if not model.get("sheets"):
            raise BadRequest("The workbook has no sheets.")
        sheets = []
        for i, s in enumerate(model["sheets"]):
            rows, cols = extent(s)
            sheets.append({"properties": {"sheetId": i + 1, "title": s["name"], "index": i,
                                          "gridProperties": {"rowCount": max(rows, 1000), "columnCount": max(cols, 26)}}})
        resp = await self._call("POST", API, json={"properties": {"title": title}, "sheets": sheets}, idempotent=False)
        created = resp.json()
        blank = {"sheets": [{"name": s["properties"]["title"], "id": s["properties"]["sheetId"], "cells": {},
                             "rows": s["properties"]["gridProperties"]["rowCount"], "cols": s["properties"]["gridProperties"]["columnCount"]}
                            for s in sheets]}
        try:
            stats = await self.write(created["spreadsheetId"], blank, model)
        except ConnectorError as e:
            e.message = f"The spreadsheet was created but filling it failed: {e.message}"
            raise
        return {"id": created["spreadsheetId"], "url": created.get("spreadsheetUrl"), **stats}


def type_text_cells(model: Model) -> Model:
    """Turn text cells (from CSV) into numbers and booleans where the text plainly is one."""
    out = {**model, "sheets": []}
    for s in model.get("sheets", []):
        cells = {}
        for addr, cell in s.get("cells", {}).items():
            v = cell.get("v")
            if isinstance(v, str) and not cell.get("f"):
                if v.startswith("=") and len(v) > 1:
                    cells[addr] = {**{k: x for k, x in cell.items() if k != "v"}, "f": v}
                else:
                    cells[addr] = {**cell, "v": typed(v)}
            else:
                cells[addr] = cell
        out["sheets"].append({**s, "cells": cells})
    return out
