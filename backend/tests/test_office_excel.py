"""File-open password removal for Office files (studio/office_routes.py), against an app with only that router."""
import io
import os

import openpyxl
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio import office_routes

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")
PASSWORD = "Pässw0rd!"


@pytest.fixture(scope="module")
def client():
    app = FastAPI()
    app.include_router(office_routes.router, prefix="/api/studio")
    return TestClient(app)


def post(client, name, password, filename=None):
    with open(os.path.join(FIXTURES, name), "rb") as f:
        return client.post("/api/studio/office/decrypt", files={"file": (filename or name, f.read())}, data={"password": password})


@pytest.mark.parametrize("name", ["encrypted-agile.xlsx", "encrypted-std.xlsx"])
def test_decrypts_with_the_right_password(client, name):
    r = post(client, name, PASSWORD)
    assert r.status_code == 200, r.text
    ws = openpyxl.load_workbook(io.BytesIO(r.content)).active
    assert ws["A1"].value == "secret value" and ws["B2"].value == 42


@pytest.mark.parametrize("name", ["encrypted-agile.xlsx", "encrypted-std.xlsx"])
def test_wrong_password_is_refused(client, name):
    r = post(client, name, "nope")
    assert r.status_code == 403
    assert r.json()["detail"] == "That password is not correct."


def test_compound_file_reader_finds_small_and_large_streams():
    with open(os.path.join(FIXTURES, "encrypted-agile.xlsx"), "rb") as f:
        streams = office_routes.cfb_streams(f.read())
    assert streams["EncryptionInfo"][:8] == b"\x04\x00\x04\x00\x40\x00\x00\x00"
    assert len(streams["EncryptionInfo"]) < 4096 <= len(streams["EncryptedPackage"])
    assert streams["Version"] == b"x"


def test_unencrypted_and_wrong_files_are_explained(client):
    buf = io.BytesIO()
    openpyxl.Workbook().save(buf)
    r = client.post("/api/studio/office/decrypt", files={"file": ("plain.xlsx", buf.getvalue())}, data={"password": "x"})
    assert r.status_code == 422 and "not password protected" in r.json()["detail"]
    r = client.post("/api/studio/office/decrypt", files={"file": ("x.xlsx", b"garbage that is not a file")}, data={"password": "x"})
    assert r.status_code == 422
    r = client.post("/api/studio/office/decrypt", files={"file": ("x.pdf", b"%PDF")}, data={"password": "x"})
    assert r.status_code == 400
    # A compound file without the encryption streams is an old binary document.
    with open(os.path.join(FIXTURES, "encrypted-agile.xlsx"), "rb") as f:
        data = f.read().replace("EncryptionInfo".encode("utf-16-le"), "SomethingElse1".encode("utf-16-le"))
    r = client.post("/api/studio/office/decrypt", files={"file": ("old.xlsx", data)}, data={"password": "x"})
    assert r.status_code == 422 and "older binary" in r.json()["detail"]


def test_existing_routes_still_answer(client):
    r = client.get("/api/studio/office/status")
    assert r.status_code == 200 and "libreoffice" in r.json()
    r = client.post("/api/studio/office/to-pdf", files={"file": ("a.txt", b"x")})
    assert r.status_code == 400
