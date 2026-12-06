"""The neutral workbook model: file codecs, hashing, and the three-way cell merge."""
import datetime as dt
import io

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

from connectors import workbook as wb


def model(**sheets):
    return {"sheets": [{"name": n, "cells": {a: (c if isinstance(c, dict) else {"v": c}) for a, c in cells.items()}} for n, cells in sheets.items()]}


def xlsx_bytes(build):
    book = Workbook()
    build(book)
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def test_addresses():
    assert [wb.col_name(i) for i in (0, 25, 26, 701, 702)] == ["A", "Z", "AA", "ZZ", "AAA"]
    assert wb.rc("AB12") == (11, 27) and wb.a1(11, 27) == "AB12"
    with pytest.raises(ValueError):
        wb.rc("12A")


def test_xlsx_is_read_with_formulas_formats_styles_and_layout():
    def build(book):
        ws = book.active
        ws.title = "Data"
        ws["A1"], ws["B1"], ws["C1"] = "Item", 12.5, True
        ws["A2"] = dt.date(2026, 3, 1)
        ws["A2"].number_format = "yyyy-mm-dd"
        ws["B2"] = "=B1*2"
        ws["B2"].number_format = "0.00"
        ws["A1"].font = Font(bold=True, italic=True, color="FF112233", size=14, name="Arial")
        ws["A1"].fill = PatternFill(fill_type="solid", fgColor="FFFFEE00")
        ws["A1"].alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.merge_cells("A4:C4")
        ws.freeze_panes = "B2"
        ws.column_dimensions["A"].width = 25
        book.create_sheet("Empty").sheet_state = "hidden"
    m = wb.from_xlsx(xlsx_bytes(build))
    data = m["sheets"][0]
    assert [s["name"] for s in m["sheets"]] == ["Data", "Empty"] and m["sheets"][1].get("hidden")
    assert data["cells"]["A1"] == {"v": "Item", "s": {"b": True, "i": True, "c": "#112233", "sz": 14, "font": "Arial",
                                                      "bg": "#ffee00", "h": "center", "va": "middle", "wrap": True}}
    assert data["cells"]["B1"] == {"v": 12.5} and data["cells"]["C1"] == {"v": True}
    assert data["cells"]["A2"] == {"v": 46082, "z": "yyyy-mm-dd"}             # dates are serial numbers with a date format
    assert data["cells"]["B2"] == {"f": "=B1*2", "z": "0.00"}
    assert data["merges"] == ["A4:C4"] and data["frozen"] == {"rows": 1, "cols": 1} and data["colWidths"] == {"0": 180}


def test_xlsx_round_trip_is_stable():
    m = {"sheets": [{"name": "S 1", "cells": {
        "A1": {"v": "héllo 世界"}, "B1": {"v": 3}, "C1": {"v": 2.25, "z": "#,##0.00"}, "D1": {"v": False},
        "A2": {"f": "=SUM(B1:C1)"}, "B2": {"v": 46082, "z": "yyyy-mm-dd"},
        "C2": {"v": "styled", "s": {"b": True, "u": True, "st": True, "c": "#ff0000", "bg": "#00ff00", "h": "right", "va": "top", "wrap": True, "sz": 9, "font": "Georgia"}},
    }, "merges": ["A5:B6"], "frozen": {"rows": 2, "cols": 0}, "colWidths": {"1": 96}}, {"name": "Two", "cells": {"Z99": {"v": "far"}}}]}
    once = wb.from_xlsx(wb.to_xlsx(m))
    twice = wb.from_xlsx(wb.to_xlsx(once))
    assert once == twice
    assert wb.model_hash(once) == wb.model_hash(m)
    assert once["sheets"][0]["cells"]["C2"]["s"] == m["sheets"][0]["cells"]["C2"]["s"]


def test_csv_round_trip_and_typing():
    raw = 'name,note\n"Smith, J","said ""hi"""\nüber,007\n,,\nlast\n'.encode("utf-8-sig")
    m = wb.from_csv(raw)
    cells = m["sheets"][0]["cells"]
    assert cells["A2"] == {"v": "Smith, J"} and cells["B2"] == {"v": 'said "hi"'} and cells["B3"] == {"v": "007"} and "A4" not in cells
    assert wb.to_csv(m).decode() == 'name,note\n"Smith, J","said ""hi"""\nüber,007\n\nlast\n'
    assert wb.from_csv(wb.to_csv(m)) == m
    assert wb.from_csv(b"a\tb\n1\t2\n", "\t")["sheets"][0]["cells"]["B2"] == {"v": "2"}
    assert [wb.typed(t) for t in ["12", "-3.50", "1e3", "TRUE", "false", "007", "12abc", "", "1234567890123456789"]] == \
        [12, -3.5, 1000, True, False, "007", "12abc", "", "1234567890123456789"]
    # A displayed value wins over the raw one when writing CSV.
    assert wb.to_csv({"sheets": [{"name": "S", "cells": {"A1": {"v": 0.5, "w": "50%"}, "B1": {"v": True}, "C1": {"v": 2.0}}}]}) == b"50%,TRUE,2\n"


def test_hash_ignores_what_is_not_an_edit():
    a = model(S={"A1": 1, "B1": {"f": "=sum(a1)", "v": 1}, "C1": "x"})
    b = model(S={"A1": 1.0, "B1": {"f": "=SUM(A1)", "v": 999, "w": "999"}, "C1": "x", "D1": ""})
    assert wb.model_hash(a) == wb.model_hash(b)
    assert wb.model_hash(a) != wb.model_hash(model(S={"A1": 2, "B1": {"f": "=sum(a1)"}, "C1": "x"}))
    assert wb.model_hash(a) != wb.model_hash(model(S={"A1": 1, "B1": {"f": '=sum(a1)&"x"'}, "C1": "x"}))
    # Letter case inside a string literal is content.
    assert wb.model_hash(model(S={"A1": {"f": '="a"'}})) != wb.model_hash(model(S={"A1": {"f": '="A"'}}))
    bold = model(S={"A1": {"v": 1, "s": {"b": True}}, "B1": {"f": "=sum(a1)"}, "C1": "x"})
    assert wb.model_hash(a) != wb.model_hash(bold) and wb.model_hash(a, formats=False) == wb.model_hash(bold, formats=False)
    assert wb.model_hash(a) != wb.model_hash({"sheets": [{**a["sheets"][0], "name": "T"}]})
    assert wb.model_hash(model(S={"A1": "1"})) != wb.model_hash(model(S={"A1": 1}))
    assert wb.model_hash(model(S={"A1": "1"}), text_mode=True) == wb.model_hash(model(S={"A1": 1}), text_mode=True)


# -- three-way merge --------------------------------------------------------------------------
BASE = model(S={"A1": "name", "B1": "qty", "A2": "apple", "B2": 3, "A3": "pear", "B3": 5})


def edit(m, sheet="S", **cells):
    out = {"sheets": [{**s, "cells": dict(s["cells"])} for s in m["sheets"]]}
    target = wb.sheet_by_name(out, sheet)
    for addr, v in cells.items():
        if v is None:
            target["cells"].pop(addr, None)
        else:
            target["cells"][addr] = v if isinstance(v, dict) else {"v": v}
    return out


def values(m, sheet="S"):
    return {a: c.get("f") or c.get("v") for a, c in wb.sheet_by_name(m, sheet)["cells"].items()}


def test_edits_to_different_cells_merge_on_their_own():
    local, remote = edit(BASE, B2=4, A4="fig"), edit(BASE, B3=6, C1="price")
    r = wb.merge3(BASE, local, BASE, remote)
    assert r["conflicts"] == [] and r["unresolved"] == 0 and (r["auto_local"], r["auto_remote"]) == (2, 2)
    assert values(r["model"]) == {"A1": "name", "B1": "qty", "C1": "price", "A2": "apple", "B2": 4, "A3": "pear", "B3": 6, "A4": "fig"}


def test_the_same_edit_on_both_sides_is_not_a_conflict():
    r = wb.merge3(BASE, edit(BASE, B2=9), BASE, edit(BASE, B2=9.0))
    assert r["conflicts"] == [] and values(r["model"])["B2"] == 9
    both_deleted = wb.merge3(BASE, edit(BASE, A3=None), BASE, edit(BASE, A3=None))
    assert both_deleted["conflicts"] == [] and "A3" not in values(both_deleted["model"])


def test_overlapping_edits_are_listed_and_never_silently_resolved():
    local, remote = edit(BASE, B2=4, B3=50), edit(BASE, B2=7, B3=60, A2="apples")
    r = wb.merge3(BASE, local, BASE, remote)
    assert [c["id"] for c in r["conflicts"]] == ["S!B2", "S!B3"] and r["unresolved"] == 2
    c = r["conflicts"][0]
    assert (c["base"]["v"], c["local"]["v"], c["remote"]["v"], c["choice"], c["kind"]) == (3, 4, 7, None, "content")
    assert values(r["model"])["A2"] == "apples"                  # the non-overlapping remote edit is in the draft
    picked = wb.merge3(BASE, local, BASE, remote, choices={"S!B2": "local", "S!B3": "remote"})
    assert picked["unresolved"] == 0 and (values(picked["model"])["B2"], values(picked["model"])["B3"]) == (4, 60)
    assert wb.merge3(BASE, local, BASE, remote, default="local")["unresolved"] == 0
    assert values(wb.merge3(BASE, local, BASE, remote, default="local")["model"])["B3"] == 50
    partial = wb.merge3(BASE, local, BASE, remote, choices={"S!B2": "local"})
    assert partial["unresolved"] == 1


def test_delete_against_edit_is_a_conflict():
    r = wb.merge3(BASE, edit(BASE, B2=None), BASE, edit(BASE, B2=8))
    assert [c["id"] for c in r["conflicts"]] == ["S!B2"] and r["conflicts"][0]["local"] is None
    assert "B2" not in values(wb.merge3(BASE, edit(BASE, B2=None), BASE, edit(BASE, B2=8), default="local")["model"])


def test_formula_against_value_and_formula_merge():
    local = edit(BASE, C2={"f": "=B2*2"})
    remote = edit(BASE, C3={"f": "=B3*2", "v": 10})
    r = wb.merge3(BASE, local, BASE, remote)
    assert values(r["model"])["C2"] == "=B2*2" and values(r["model"])["C3"] == "=B3*2" and not r["conflicts"]
    clash = wb.merge3(BASE, edit(BASE, B2={"f": "=1+1"}), BASE, edit(BASE, B2=2))
    assert clash["conflicts"][0]["local"]["text"] == "=1+1"


def test_format_and_content_merge_independently():
    local = edit(BASE, B2={"v": 3, "s": {"b": True}})            # local made it bold
    remote = edit(BASE, B2=30)                                   # remote changed the number
    r = wb.merge3(BASE, local, BASE, remote)
    assert r["conflicts"] == [] and wb.sheet_by_name(r["model"], "S")["cells"]["B2"] == {"v": 30, "s": {"b": True}}
    fmt_clash = wb.merge3(BASE, edit(BASE, B2={"v": 3, "z": "0.0"}), BASE, edit(BASE, B2={"v": 3, "z": "0.00"}))
    assert [c["id"] for c in fmt_clash["conflicts"]] == ["S!B2#format"]


def test_sheets_added_and_removed():
    local = {"sheets": BASE["sheets"] + [{"name": "Mine", "cells": {"A1": {"v": 1}}}]}
    remote = {"sheets": BASE["sheets"] + [{"name": "Theirs", "cells": {"A1": {"v": 2}}}]}
    r = wb.merge3(BASE, local, BASE, remote)
    assert [s["name"] for s in r["model"]["sheets"]] == ["S", "Theirs", "Mine"] and not r["conflicts"]

    two = {"sheets": BASE["sheets"] + [{"name": "Old", "cells": {"A1": {"v": 1}}}]}
    gone = wb.merge3(two, BASE, two, two)                         # deleted locally, untouched remotely
    assert [s["name"] for s in gone["model"]["sheets"]] == ["S"]
    kept_gone = wb.merge3(two, two, two, BASE)                    # deleted remotely, untouched locally
    assert [s["name"] for s in kept_gone["model"]["sheets"]] == ["S"]
    clash = wb.merge3(two, BASE, two, edit(two, "Old", A1=5))     # deleted locally, edited remotely
    assert clash["conflicts"][0]["id"] == "Old!" and clash["conflicts"][0]["kind"] == "sheet" and clash["unresolved"] == 1
    assert [s["name"] for s in wb.merge3(two, BASE, two, edit(two, "Old", A1=5), choices={"Old!": "local"})["model"]["sheets"]] == ["S"]
    other = wb.merge3(two, edit(two, "Old", A1=5), two, BASE, choices={"Old!": "local"})   # edited locally, deleted remotely
    assert values(other["model"], "Old") == {"A1": 5}


def test_layout_changes():
    frozen = {"sheets": [{**BASE["sheets"][0], "frozen": {"rows": 1, "cols": 0}, "merges": ["A5:B5"]}]}
    r = wb.merge3(BASE, frozen, BASE, edit(BASE, B2=4))
    assert r["model"]["sheets"][0]["frozen"] == {"rows": 1, "cols": 0} and r["model"]["sheets"][0]["merges"] == ["A5:B5"]
    other = {"sheets": [{**BASE["sheets"][0], "frozen": {"rows": 2, "cols": 0}}]}
    both = wb.merge3(BASE, frozen, BASE, other)
    assert both["model"]["sheets"][0]["frozen"] == {"rows": 2, "cols": 0} and "cloud version was kept" in both["warnings"][0]


def test_each_side_is_compared_with_its_own_base():
    """The local file and the remote store may write the same document differently (a font name,
    a displayed value). That difference must not look like an edit."""
    base_local = model(S={"A1": {"v": "name", "s": {"font": "Calibri"}}, "B1": {"v": 3}})
    base_remote = model(S={"A1": {"v": "name", "w": "name"}, "B1": {"v": 3, "w": "3", "s": {"h": "right"}}})
    local = edit(base_local, B1={"v": 4})
    remote = edit(base_remote, A1={"v": "Name", "w": "Name"})
    r = wb.merge3(base_local, local, base_remote, remote)
    assert r["conflicts"] == [] and (r["auto_local"], r["auto_remote"]) == (1, 1)
    cells = r["model"]["sheets"][0]["cells"]
    assert cells["A1"]["v"] == "Name" and cells["B1"] == {"v": 4, "s": {"h": "right"}}     # remote's format kept, local value taken


def test_text_mode_compares_what_is_displayed():
    base_local = model(S={"A1": "1,200", "B1": "x"})
    base_remote = model(S={"A1": {"v": 1200, "w": "1,200", "z": "#,##0"}, "B1": {"v": "x"}})
    r = wb.merge3(base_local, edit(base_local, B1="y"), base_remote, base_remote, text_mode=True)
    cells = r["model"]["sheets"][0]["cells"]
    assert cells["A1"] == base_remote["sheets"][0]["cells"]["A1"] and cells["B1"] == {"v": "y", "u": True}


def test_patch_keeps_what_the_merge_did_not_touch():
    def build(book):
        ws = book.active
        ws.title = "S"
        ws["A1"], ws["B1"], ws["A2"] = "name", "qty", "apple"
        ws["B2"] = 3
        ws["B2"].font = Font(bold=True)
        ws["A1"].comment = Comment("keep me", "ann")
        dv = DataValidation(type="list", formula1='"a,b"')
        ws.add_data_validation(dv)
        dv.add("C1:C10")
        book.defined_names.add(__import__("openpyxl").workbook.defined_name.DefinedName("Qty", attr_text="S!$B$2"))
    carrier = xlsx_bytes(build)
    cm = wb.from_xlsx(carrier)
    target = edit(cm, B2={"v": 9, "s": {"b": True}}, A3="pear", A2=None)
    target["sheets"].append({"name": "New", "cells": {"A1": {"v": "n"}}})
    out = load_workbook(io.BytesIO(wb.patch_xlsx(carrier, cm, target)))
    ws = out["S"]
    assert ws["B2"].value == 9 and ws["B2"].font.b and ws["A3"].value == "pear" and ws["A2"].value is None
    assert ws["A1"].comment.text == "keep me" and len(ws.data_validations.dataValidation) == 1 and "Qty" in out.defined_names
    assert out["New"]["A1"].value == "n"
    assert wb.model_hash(wb.from_xlsx(wb.patch_xlsx(carrier, cm, target)), formats=False) == wb.model_hash(target, formats=False)
