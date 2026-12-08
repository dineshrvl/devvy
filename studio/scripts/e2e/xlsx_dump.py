"""Print what an .xlsx holds, in a form the end-to-end checks compare (JSON on stdout).

    python3 scripts/e2e/xlsx_dump.py FILE.xlsx
"""
import json
import sys

from openpyxl import load_workbook


def dump(path):
    wb = load_workbook(path)
    vals = load_workbook(path, data_only=True)
    out = {"sheets": [], "names": sorted(wb.defined_names.keys()) if hasattr(wb.defined_names, "keys") else []}
    for ws in wb.worksheets:
        vs = vals[ws.title]
        cells = {}
        for row in ws.iter_rows():
            for c in row:
                if c.value is None:
                    continue
                v = c.value
                cells[c.coordinate] = {
                    "v": v if isinstance(v, (int, float, str, bool)) else str(v),
                    "cached": (lambda x: x if isinstance(x, (int, float, str, bool)) or x is None else str(x))(vs[c.coordinate].value),
                    "z": c.number_format,
                    "b": bool(c.font and c.font.b),
                    "fill": (c.fill.fgColor.rgb if c.fill is not None and c.fill.fill_type == "solid" else None),
                    "h": c.alignment.horizontal if c.alignment is not None else None,
                    "link": c.hyperlink.target if c.hyperlink is not None else None,
                }
        out["sheets"].append({
            "name": ws.title, "state": ws.sheet_state, "cells": cells,
            "merges": sorted(str(r) for r in ws.merged_cells.ranges),
            "freeze": ws.freeze_panes,
            "widths": {k: round(d.width, 1) for k, d in ws.column_dimensions.items() if d.width and d.customWidth},
            "dv": [[str(d.sqref), d.type, d.formula1] for d in ws.data_validations.dataValidation],
            "cf": [[str(r.sqref), [[x.type, x.operator, list(x.formula or [])] for x in r.rules]] for r in ws.conditional_formatting],
        })
    return out


if __name__ == "__main__":
    print(json.dumps(dump(sys.argv[1]), ensure_ascii=False, indent=1, default=str))
