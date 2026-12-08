"""Spreadsheet fixtures for the SheetVue end-to-end checks, written by openpyxl (an independent Excel writer).

    python3 scripts/e2e/make_fixtures.py OUT_DIR [--big ROWS]

Writes rich.xlsx (every feature the checks look for), big.xlsx (ROWS rows, default 50,000),
legacy.xls is not written (openpyxl cannot), and text files in several delimiters and encodings.
"""
import datetime as dt
import os
import sys

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

UNICODE = "Zürich 東京 😀 مرحبا"


def rich(path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Sales"
    ws.append(["Region", "Amount", "Share", "Date", "Note"])
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="1F4E78")
    rows = [("North", 1234.5, 0.25, dt.date(2024, 1, 15), UNICODE),
            ("South", -987.25, 0.125, dt.date(2024, 2, 29), "00123"),
            ("East", 0, 0.5, dt.datetime(2024, 3, 1, 13, 45), "line1\nline2"),
            ("West", 1000000, 1, dt.date(1999, 12, 31), 'quote " and , comma')]
    for r in rows:
        ws.append(list(r))
    for r in range(2, 6):
        ws.cell(r, 2).number_format = '"$"#,##0.00'
        ws.cell(r, 3).number_format = "0.0%"
        ws.cell(r, 4).number_format = "yyyy-mm-dd"
    ws["D4"].number_format = "yyyy-mm-dd hh:mm"
    ws["E3"].number_format = "@"
    ws["A7"], ws["B7"] = "Total", "=SUM(B2:B5)"
    ws["B7"].number_format = '"$"#,##0.00'
    ws["A8"], ws["B8"] = "From Q2", "='Q2 Data'!B2*2"
    ws["A9"], ws["B9"] = "Bob", "='Bob''s'!A1+1"
    ws["A10"] = "Merged title"
    ws.merge_cells("A10:C10")
    ws["A10"].alignment = Alignment(horizontal="center")
    ws["A11"] = "Link"
    ws["A11"].hyperlink = "https://example.com/a?b=1&c=2"
    ws["F1"], ws["F2"] = True, False
    ws.column_dimensions["A"].width = 22
    ws.column_dimensions["E"].width = 40
    ws.freeze_panes = "B2"
    dv = DataValidation(type="list", formula1='"Yes,No,Maybe"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add("G2:G5")
    ws.conditional_formatting.add("B2:B5", CellIsRule(operator="greaterThan", formula=["1000"], fill=PatternFill("solid", bgColor="FFFF00")))
    q = wb.create_sheet("Q2 Data")
    q.append(["k", "v"])
    q.append(["a", 21])
    q.append(["b", "=B2*3"])
    b = wb.create_sheet("Bob's")
    b["A1"] = 41
    h = wb.create_sheet("Hidden")
    h["A1"] = "secret"
    h.sheet_state = "hidden"
    wb.save(path)


def big(path, rows):
    wb = Workbook(write_only=True)
    ws = wb.create_sheet("Data")
    ws.append(["id", "name", "amount", "when", "double"])
    base = dt.date(2020, 1, 1)
    for i in range(1, rows + 1):
        ws.append([i, f"row {i}", round(i * 1.25, 2), base + dt.timedelta(days=i % 3650), f"=C{i + 1}*2"])
    wb.save(path)


def texts(out):
    rows = [["name", "amount", "city"], ["Ann", "12.5", UNICODE], ["Bob", "-3", "Lyon; \"centre\""], ["Cé", "1e3", "a,b"]]

    def enc(delim):
        def q(v):
            return '"' + v.replace('"', '""') + '"' if any(ch in v for ch in (delim, '"', "\n")) else v
        return "\r\n".join(delim.join(q(v) for v in r) for r in rows) + "\r\n"
    with open(os.path.join(out, "comma-bom.csv"), "wb") as f:
        f.write(b"\xef\xbb\xbf" + enc(",").encode("utf-8"))
    with open(os.path.join(out, "semicolon.csv"), "wb") as f:
        f.write(enc(";").encode("utf-8"))
    with open(os.path.join(out, "tabs.tsv"), "wb") as f:
        f.write(enc("\t").encode("utf-8"))
    with open(os.path.join(out, "utf16.csv"), "wb") as f:
        f.write(enc(",").encode("utf-16"))          # with its byte order mark
    with open(os.path.join(out, "pipe.txt"), "wb") as f:
        f.write(enc("|").encode("utf-8"))


if __name__ == "__main__":
    out = sys.argv[1]
    n = int(sys.argv[sys.argv.index("--big") + 1]) if "--big" in sys.argv else 50_000
    os.makedirs(out, exist_ok=True)
    rich(os.path.join(out, "rich.xlsx"))
    big(os.path.join(out, "big.xlsx"), n)
    texts(out)
    print(out)
