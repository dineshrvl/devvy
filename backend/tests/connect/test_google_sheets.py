"""Google Sheets natively: API response -> workbook model, and model changes -> batched updates."""
import httpx
import pytest

from conftest import connect
from connectors import workbook as wb
from connectors.base import BadRequest, NotFound
from connectors.google_sheets import GoogleSheets, cell_to_api, model_from_api, number_format_type, plan, type_text_cells

pytestmark = pytest.mark.anyio

# The shape documented for spreadsheets.get with includeGridData=true.
API_SAMPLE = {
    "spreadsheetId": "abc", "spreadsheetUrl": "https://docs.google.com/spreadsheets/d/abc/edit", "properties": {"title": "Budget"},
    "sheets": [
        {"properties": {"sheetId": 7, "title": "Second", "index": 1, "gridProperties": {"rowCount": 1000, "columnCount": 26}}, "data": [{}]},
        {"properties": {"sheetId": 0, "title": "Plan", "index": 0, "hidden": False,
                        "gridProperties": {"rowCount": 200, "columnCount": 12, "frozenRowCount": 1, "frozenColumnCount": 2}},
         "merges": [{"sheetId": 0, "startRowIndex": 4, "endRowIndex": 6, "startColumnIndex": 0, "endColumnIndex": 3}],
         "data": [{
             "columnMetadata": [{"pixelSize": 100}, {"pixelSize": 240}],
             "rowMetadata": [{"pixelSize": 21}, {"pixelSize": 40}],
             "rowData": [
                 {"values": [
                     {"userEnteredValue": {"stringValue": "Item"}, "effectiveValue": {"stringValue": "Item"}, "formattedValue": "Item",
                      "userEnteredFormat": {"backgroundColor": {"red": 1, "green": 0.93333334, "blue": 0},
                                            "horizontalAlignment": "CENTER", "verticalAlignment": "MIDDLE", "wrapStrategy": "WRAP",
                                            "textFormat": {"bold": True, "italic": True, "underline": True, "strikethrough": True,
                                                           "fontSize": 14, "fontFamily": "Roboto", "foregroundColor": {"red": 0.2}}}},
                     {"userEnteredValue": {"numberValue": 1234.5}, "effectiveValue": {"numberValue": 1234.5}, "formattedValue": "$1,234.50",
                      "userEnteredFormat": {"numberFormat": {"type": "CURRENCY", "pattern": "$#,##0.00"}}},
                     {"userEnteredValue": {"boolValue": True}, "effectiveValue": {"boolValue": True}, "formattedValue": "TRUE"},
                 ]},
                 {"values": [
                     {"userEnteredValue": {"formulaValue": "=B1*2"}, "effectiveValue": {"numberValue": 2469}, "formattedValue": "2469"},
                     {},
                     {"userEnteredValue": {"numberValue": 46082}, "effectiveValue": {"numberValue": 46082}, "formattedValue": "2026-03-01",
                      "userEnteredFormat": {"numberFormat": {"type": "DATE", "pattern": "yyyy-mm-dd"}}},
                     {"userEnteredValue": {"formulaValue": "=1/0"}, "effectiveValue": {"errorValue": {"type": "DIVIDE_BY_ZERO", "message": "x"}},
                      "formattedValue": "#DIV/0!"},
                     {"userEnteredFormat": {"textFormat": {"bold": True}}},
                 ]},
             ]}]},
    ]}


@pytest.fixture
async def sheets(env, cloud):
    await connect(env, cloud, "google")
    return GoogleSheets(env.oauth.session("google:perm-ann"))


def test_api_response_becomes_the_workbook_model():
    m = model_from_api(API_SAMPLE)
    assert m["title"] == "Budget" and [s["name"] for s in m["sheets"]] == ["Plan", "Second"]      # ordered by index
    plan_sheet = m["sheets"][0]
    c = plan_sheet["cells"]
    assert c["A1"] == {"v": "Item", "w": "Item", "s": {"b": True, "i": True, "u": True, "st": True, "c": "#330000", "sz": 14,
                                                       "font": "Roboto", "bg": "#ffee00", "h": "center", "va": "middle", "wrap": True}}
    assert c["B1"] == {"v": 1234.5, "w": "$1,234.50", "z": "$#,##0.00"} and c["C1"] == {"v": True, "w": "TRUE"}
    assert c["A2"] == {"f": "=B1*2", "v": 2469, "w": "2469"} and "B2" not in c
    assert c["C2"] == {"v": 46082, "w": "2026-03-01", "z": "yyyy-mm-dd"}
    assert c["D2"] == {"f": "=1/0", "v": "#DIV/0!", "t": "e", "w": "#DIV/0!"} and c["E2"] == {"s": {"b": True}}
    assert plan_sheet["merges"] == ["A5:C6"] and plan_sheet["frozen"] == {"rows": 1, "cols": 2}
    assert plan_sheet["colWidths"] == {"1": 240} and plan_sheet["rowHeights"] == {"1": 40}
    assert (plan_sheet["id"], plan_sheet["rows"], plan_sheet["cols"]) == (0, 200, 12)


def test_cells_are_written_with_their_types_and_formats():
    assert cell_to_api({"v": 3}) == {"userEnteredValue": {"numberValue": 3}}
    assert cell_to_api({"v": "3"}) == {"userEnteredValue": {"stringValue": "3"}}
    assert cell_to_api({"v": False}) == {"userEnteredValue": {"boolValue": False}}
    assert cell_to_api({"f": "=A1", "v": 9}) == {"userEnteredValue": {"formulaValue": "=A1"}}
    assert cell_to_api(None) == {} and cell_to_api({"v": ""}) == {}
    styled = cell_to_api({"v": 46082, "z": "yyyy-mm-dd", "s": {"b": True, "c": "#ff0000", "bg": "#00ff00", "h": "right", "va": "middle", "wrap": True, "sz": 12, "font": "Arial"}})
    assert styled["userEnteredFormat"] == {
        "numberFormat": {"type": "DATE", "pattern": "yyyy-mm-dd"},
        "textFormat": {"bold": True, "foregroundColor": {"red": 1.0, "green": 0.0, "blue": 0.0}, "fontSize": 12, "fontFamily": "Arial"},
        "backgroundColor": {"red": 0.0, "green": 1.0, "blue": 0.0}, "horizontalAlignment": "RIGHT", "verticalAlignment": "MIDDLE", "wrapStrategy": "WRAP"}
    assert [number_format_type(p) for p in ["0.00%", "$#,##0.00", "h:mm:ss", "m/d/yyyy h:mm", "0.00E+00", "@", "#,##0", "dd mmm yyyy"]] == \
        ["PERCENT", "CURRENCY", "TIME", "DATE_TIME", "SCIENTIFIC", "TEXT", "NUMBER", "DATE"]
    # The model survives a trip through the API shapes.
    m = model_from_api(API_SAMPLE)
    for addr, cell in m["sheets"][0]["cells"].items():
        again = model_from_api({"sheets": [{"properties": {"title": "x", "gridProperties": {}}, "data": [{"rowData": [{"values": [cell_to_api(cell)]}]}]}]})
        back = again["sheets"][0]["cells"].get("A1")
        assert wb.format_of(back) == wb.format_of(cell), addr
        assert wb.content_of(back) == wb.content_of(cell) or cell.get("t") == "e", addr


def test_plan_sends_only_what_differs():
    old = {"sheets": [{"name": "A", "id": 5, "rows": 10, "cols": 3, "cells": {"A1": {"v": 1}, "B1": {"v": 2}, "A4": {"v": "gone"}}}]}
    assert plan(old, old) == {"requests": [], "values": [], "cells": 0}
    new = {"sheets": [{"name": "A", "id": 5, "cells": {"A1": {"v": 1}, "B1": {"v": 3}, "C1": {"v": 4}, "B2": {"v": 5}, "C2": {"f": "=B2"}}}]}
    p = plan(old, new)
    kinds = [next(iter(r)) for r in p["requests"]]
    assert kinds == ["updateCells", "updateCells"] and p["cells"] == 5
    block = p["requests"][0]["updateCells"]                       # B1:C2 goes as one rectangle
    assert block["start"] == {"sheetId": 5, "rowIndex": 0, "columnIndex": 1} and len(block["rows"]) == 2
    assert block["rows"][1]["values"] == [{"userEnteredValue": {"numberValue": 5}}, {"userEnteredValue": {"formulaValue": "=B2"}}]
    assert p["requests"][1]["updateCells"]["rows"] == [{"values": [{}]}]          # A4 is cleared


async def test_read_write_round_trip_through_the_api(sheets, cloud):
    fid = cloud.s_add("Budget", {"Plan": {"A1": "Item", "B1": 10, "A2": "=B1*2"}, "Notes": {"A1": "n"}})
    before = await sheets.read(fid)
    assert before["sheets"][0]["cells"]["A2"] == {"f": "=B1*2", "v": 42, "w": "42"} and before["title"] == "Budget"

    target = {"sheets": [
        {"name": "Plan 2026", "id": before["sheets"][0]["id"],                     # renamed (same Google id)
         "cells": {"A1": {"v": "Item"}, "B1": {"v": 11, "s": {"b": True}}, "C1": {"v": True}, "A3": {"f": "=SUM(B1:B2)"}},
         "merges": ["A5:B5"], "frozen": {"rows": 1, "cols": 0}, "colWidths": {"0": 180}},
        {"name": "Added", "cells": {"AB1005": {"v": "far away"}}},                 # needs a bigger grid than the default
    ]}
    stats = await sheets.write(fid, before, target)
    assert stats["cells"] == 5 and stats["calls"] == 1
    after = await sheets.read(fid)
    assert [s["name"] for s in after["sheets"]] == ["Plan 2026", "Added"]           # "Notes" was removed
    assert wb.model_hash(after, formats=False) == wb.model_hash(target, formats=False)
    plan_sheet = after["sheets"][0]
    assert plan_sheet["cells"]["B1"]["s"] == {"b": True} and "A2" not in plan_sheet["cells"]
    assert plan_sheet["merges"] == ["A5:B5"] and plan_sheet["frozen"] == {"rows": 1, "cols": 0} and plan_sheet["colWidths"] == {"0": 180}
    assert plan(after, after)["requests"] == []
    # Undo the layout.
    plain = {"sheets": [{**plan_sheet, "merges": [], "frozen": None, "colWidths": {}}, after["sheets"][1]]}
    await sheets.write(fid, after, plain)
    again = (await sheets.read(fid))["sheets"][0]
    assert "merges" not in again and "frozen" not in again and "colWidths" not in again


async def test_grid_grows_before_cells_are_written(sheets, cloud):
    fid = cloud.s_add("Small", {"S": {"A1": 1}})
    cloud.g_sheets[fid]["sheets"][0]["properties"]["gridProperties"] = {"rowCount": 5, "columnCount": 2}
    before = await sheets.read(fid)
    target = {"sheets": [{**before["sheets"][0], "cells": {"A1": {"v": 1}, "D9": {"v": "outside"}}}]}
    await sheets.write(fid, before, target)
    assert cloud.s_values(fid, "S") == {"A1": 1, "D9": "outside"}
    assert cloud.g_sheets[fid]["sheets"][0]["properties"]["gridProperties"] == {"rowCount": 9, "columnCount": 4}


async def test_a_sheet_can_take_the_name_of_one_being_deleted(sheets, cloud):
    fid = cloud.s_add("Swap", {"Old": {"A1": 1}, "Data": {"A1": 2}})
    before = await sheets.read(fid)
    target = {"sheets": [{"name": "Old", "id": before["sheets"][1]["id"], "cells": {"A1": {"v": 2}}}]}   # Data renamed to Old; old Old dropped
    await sheets.write(fid, before, target)
    assert [(s["name"], s["cells"]["A1"]["v"]) for s in (await sheets.read(fid))["sheets"]] == [("Old", 2)]


async def test_typed_text_is_entered_as_if_typed(sheets, cloud):
    fid = cloud.s_add("Csv", {"S": {"A1": "name", "B1": 1}})
    before = await sheets.read(fid)
    target = {"sheets": [{**before["sheets"][0], "cells": {"A1": {"v": "name", "w": "name"}, "B1": {"v": "2.5", "u": True},
                                                           "C1": {"v": "TRUE", "u": True}, "D1": {"v": "=B1*2", "u": True}}}]}
    stats = await sheets.write(fid, before, target)
    assert stats["calls"] == 1 and cloud.s_values(fid, "S") == {"A1": "name", "B1": 2.5, "C1": True, "D1": "=B1*2"}
    assert any("values:batchUpdate" in u for _, u in cloud.requests)


async def test_create_a_spreadsheet_from_a_workbook(sheets, cloud):
    model = wb.from_xlsx(wb.to_xlsx({"sheets": [
        {"name": "Sales", "cells": {"A1": {"v": "Region"}, "B1": {"v": 1200.5, "z": "#,##0.00"}, "B2": {"f": "=B1*2"}}, "frozen": {"rows": 1, "cols": 0}},
        {"name": "Notes", "cells": {"A1": {"v": "hello"}}}]}))
    created = await sheets.create("Q1 report", model)
    assert created["url"].startswith("https://docs.google.com/spreadsheets/d/") and created["cells"] == 4
    back = await sheets.read(created["id"])
    assert back["title"] == "Q1 report" and [s["name"] for s in back["sheets"]] == ["Sales", "Notes"]
    assert wb.model_hash(back, formats=False) == wb.model_hash(model, formats=False)
    assert back["sheets"][0]["cells"]["B1"]["z"] == "#,##0.00" and back["sheets"][0]["frozen"] == {"rows": 1, "cols": 0}
    # And back out to a file again.
    assert wb.model_hash(wb.from_xlsx(wb.to_xlsx(back)), formats=False) == wb.model_hash(model, formats=False)
    with pytest.raises(BadRequest):
        await sheets.create("Empty", {"sheets": []})


async def test_large_writes_are_split_into_batches(sheets, cloud, monkeypatch):
    import connectors.google_sheets as gs
    monkeypatch.setattr(gs, "MAX_CELLS_PER_CALL", 50)
    fid = cloud.s_add("Big", {"S": {}})
    before = await sheets.read(fid)
    cells = {wb.a1(r, c): {"v": r * 10 + c} for r in range(0, 30, 2) for c in range(10)}      # 15 separate rows of 10
    stats = await sheets.write(fid, before, {"sheets": [{**before["sheets"][0], "cells": cells}]})
    assert stats == {"cells": 150, "calls": 3} and len(cloud.s_values(fid, "S")) == 150


async def test_errors_and_rate_limits(sheets, cloud, env):
    with pytest.raises(NotFound):
        await sheets.read("nope")
    xlsx_in_drive = cloud.g_add("Book.xlsx", b"PK")
    with pytest.raises(BadRequest, match="Excel workbook stored in Drive"):
        await sheets.read(xlsx_in_drive)
    fid = cloud.s_add("S", {"S": {"A1": 1}})
    cloud.fail.append((lambda r: r.url.host == "sheets.googleapis.com", httpx.Response(429, json={"error": {"code": 429, "status": "RESOURCE_EXHAUSTED"}})))
    assert (await sheets.read(fid))["sheets"][0]["cells"]["A1"]["v"] == 1 and len(env.sleeps) == 1


def test_csv_text_is_typed_for_a_new_sheet():
    m = type_text_cells(wb.from_csv(b"name,qty,ok,calc,code\napple,3,TRUE,=B2*2,007\n"))
    c = m["sheets"][0]["cells"]
    assert (c["B2"], c["C2"], c["D2"], c["E2"], c["A2"]) == ({"v": 3}, {"v": True}, {"f": "=B2*2"}, {"v": "007"}, {"v": "apple"})
