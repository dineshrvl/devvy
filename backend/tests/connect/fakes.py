"""Stand-ins for Google, Microsoft and Dropbox, served through httpx.MockTransport.

They follow the providers' documented request and response shapes closely enough that the
connectors are exercised end to end: OAuth code + PKCE exchange, refresh, revoke, paging,
preconditions (412 / 409), resumable and chunked uploads, and rate-limit responses.
"""
import base64
import hashlib
import json
import re
from urllib.parse import parse_qs, unquote, urlparse

import httpx


class FakeKeyring:
    """An in-memory keyring. `limit` emulates a keychain that refuses long secrets; `deny` names
    items it refuses to read (a person pressing Deny); `gate`, when set, holds every read until it is
    released (a prompt nobody has answered yet). `reads` and `writes` count the calls."""
    priority = 5

    def __init__(self, limit=None, broken=False, deny=(), gate=None):
        self.data, self.limit, self.broken = {}, limit, broken
        self.deny, self.gate = set(deny), gate
        self.reads, self.writes = [], []

    def get_password(self, service, name):
        self.reads.append((service, name))
        if self.gate is not None:
            self.gate.wait()
        if self.broken or (service, name) in self.deny or name in self.deny:
            raise RuntimeError("keychain locked")
        return self.data.get((service, name))

    def set_password(self, service, name, value):
        self.writes.append((service, name))
        if self.broken:
            raise RuntimeError("keychain locked")
        if self.limit is not None and len(value) > self.limit:
            raise RuntimeError("secret too long")
        self.data[(service, name)] = value

    def delete_password(self, service, name):
        if (service, name) not in self.data:
            raise KeyError(name)
        del self.data[(service, name)]


def J(status, body, headers=None):
    return httpx.Response(status, json=body, headers=headers or {})


def col_index(name):
    n = 0
    for ch in name:
        n = n * 26 + ord(ch) - 64
    return n - 1


class FakeCloud:
    FOLDER = "application/vnd.google-apps.folder"
    GSHEET = "application/vnd.google-apps.spreadsheet"

    def __init__(self):
        self.requests = []                 # (method, url) of everything received
        self.fail = []                     # queue of (predicate(request) -> bool, httpx.Response)
        # OAuth
        self.codes, self.refresh, self.access = {}, {}, {}
        self.rotate_refresh = False
        self.token_calls = []
        self._n = 0
        # Google
        self.g_files, self.g_sessions, self.g_sheets = {}, {}, {}
        self.g_revoked = []
        self.g_normalise_formulas = False
        # Microsoft
        self.m_items, self.m_sessions = {}, {}
        # Dropbox
        self.d_entries, self.d_sessions, self.d_links = {}, {}, {}
        self.d_revoked = []

    def _id(self, prefix):
        self._n += 1
        return f"{prefix}{self._n}"

    # ---- OAuth ------------------------------------------------------------------------------
    def authorize(self, auth_url, user="ann", scope=None, expired=False):
        """What the provider's consent page does: remember the challenge and hand out a code."""
        q = {k: v[0] for k, v in parse_qs(urlparse(auth_url).query).items()}
        assert q["response_type"] == "code" and q["code_challenge_method"] == "S256" and q["state"]
        code = self._id("code-")
        self.codes[code] = {"challenge": q["code_challenge"], "redirect_uri": q["redirect_uri"], "client_id": q["client_id"],
                            "scope": scope if scope is not None else q["scope"], "user": user, "expired": expired, "used": False,
                            "host": urlparse(auth_url).hostname}
        return code

    def _token(self, request):
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        self.token_calls.append(form)
        host = request.url.host
        if host == "oauth2.googleapis.com" and form.get("client_secret") != "g-secret":
            return J(401, {"error": "invalid_client"})
        if host == "login.microsoftonline.com" and "client_secret" in form:
            return J(401, {"error": "invalid_client", "error_description": "public clients must not send a secret"})
        if form.get("grant_type") == "authorization_code":
            c = self.codes.get(form.get("code"))
            if not c or c["used"] or c["expired"]:
                return J(400, {"error": "invalid_grant", "error_description": "Code expired or already used"})
            c["used"] = True
            challenge = base64.urlsafe_b64encode(hashlib.sha256(form.get("code_verifier", "").encode()).digest()).rstrip(b"=").decode()
            if challenge != c["challenge"]:
                return J(400, {"error": "invalid_grant", "error_description": "PKCE verification failed"})
            if form.get("redirect_uri") != c["redirect_uri"] or form.get("client_id") != c["client_id"]:
                return J(400, {"error": "invalid_grant"})
            rt = self._id("refresh-")
            self.refresh[rt] = {"user": c["user"], "scope": c["scope"], "client_id": c["client_id"]}
            return J(200, {"access_token": self._issue(rt), "refresh_token": rt, "expires_in": 3600, "scope": c["scope"], "token_type": "Bearer"})
        if form.get("grant_type") == "refresh_token":
            rt = form.get("refresh_token")
            if rt not in self.refresh or self.refresh[rt]["client_id"] != form.get("client_id"):
                return J(400, {"error": "invalid_grant", "error_description": "Token has been expired or revoked."})
            body = {"access_token": self._issue(rt), "expires_in": 3600, "token_type": "Bearer", "scope": self.refresh[rt]["scope"]}
            if self.rotate_refresh:
                new = self._id("refresh-")
                self.refresh[new] = self.refresh.pop(rt)
                for a in self.access.values():
                    if a["refresh"] == rt:
                        a["refresh"] = new
                body["refresh_token"] = new
            return J(200, body)
        return J(400, {"error": "unsupported_grant_type"})

    def _issue(self, rt):
        at = self._id("access-")
        self.access[at] = {"refresh": rt, "user": self.refresh[rt]["user"]}
        return at

    def expire_access_tokens(self):
        self.access.clear()

    def _user(self, request):
        auth = request.headers.get("Authorization", "")
        return (self.access.get(auth[7:]) or {}).get("user") if auth.startswith("Bearer ") else None

    # ---- dispatch -----------------------------------------------------------------------------
    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append((request.method, str(request.url)))
        for i, (pred, resp) in enumerate(self.fail):
            if pred(request):
                del self.fail[i]
                return resp
        host, path = request.url.host, request.url.path
        if path.endswith("/token") and host in ("oauth2.googleapis.com", "login.microsoftonline.com", "api.dropboxapi.com"):
            return self._token(request)
        if host == "oauth2.googleapis.com" and path == "/revoke":
            token = parse_qs(request.content.decode())["token"][0]
            if token not in self.refresh:
                return J(400, {"error": "invalid_token"})
            del self.refresh[token]
            self.access = {k: v for k, v in self.access.items() if v["refresh"] != token}
            self.g_revoked.append(token)
            return J(200, {})
        if host in ("download.example", "upload.example"):
            assert "Authorization" not in request.headers, "pre-authorised URLs must not receive the access token"
            return self._ms_side(request)
        if host == "upload.googleapis.test":
            assert "Authorization" not in request.headers, "pre-authorised URLs must not receive the access token"
            return self._g_resumable(request)
        if not self._user(request):
            if host.endswith("dropboxapi.com"):
                return J(401, {"error_summary": "expired_access_token/", "error": {".tag": "expired_access_token"}})
            return J(401, {"error": {"code": 401, "message": "Invalid Credentials", "status": "UNAUTHENTICATED"}})
        if host == "www.googleapis.com":
            return self._google(request)
        if host == "sheets.googleapis.com":
            return self._sheets(request)
        if host == "graph.microsoft.com":
            return self._graph(request)
        if host.endswith("dropboxapi.com"):
            return self._dropbox(request)
        return httpx.Response(599, text=f"unexpected request to {request.url}")

    # ---- Google Drive ---------------------------------------------------------------------------
    def g_add(self, name, content=b"", mime="application/octet-stream", parent="root", fid=None):
        fid = fid or self._id("gfile")
        self.g_files[fid] = {"id": fid, "name": name, "mimeType": mime, "parents": [parent], "trashed": False,
                             "version": 1, "modifiedTime": "2026-01-01T00:00:00.000Z", "content": content,
                             "webViewLink": f"https://drive.google.com/file/d/{fid}/view", "shared": False, "public": False}
        if not mime.startswith("application/vnd.google-apps."):
            self.g_files[fid]["headRevisionId"] = self._id("rev")
        return fid

    def g_touch(self, fid, content=None):
        f = self.g_files[fid]
        f["version"] += 1
        f["modifiedTime"] = f"2026-01-01T00:{f['version'] % 60:02d}:00.000Z"
        if content is not None:
            f["content"] = content
            f["headRevisionId"] = self._id("rev")

    def _g_meta(self, f):
        out = {k: f[k] for k in ("id", "name", "mimeType", "modifiedTime", "webViewLink", "parents", "trashed") if k in f}
        out["version"] = str(f["version"])
        out["capabilities"] = {"canEdit": True}
        if "headRevisionId" in f:
            out["headRevisionId"] = f["headRevisionId"]
            out["size"] = str(len(f["content"]))
        return out

    def _g_query(self, q):
        files = list(self.g_files.values())
        for clause in [c.strip() for c in q.split(" and ")]:
            m = re.match(r"^'(.+)' in parents$", clause)
            if m:
                files = [f for f in files if m.group(1) in f["parents"]]
            elif clause == "trashed=false":
                files = [f for f in files if not f["trashed"]]
            elif clause == "sharedWithMe":
                files = [f for f in files if f["shared"]]
            elif clause.startswith("name contains "):
                needle = clause[len("name contains "):].strip("'").replace("\\'", "'").replace("\\\\", "\\").lower()
                files = [f for f in files if needle in f["name"].lower()]
            elif clause.startswith("mimeType!="):
                files = [f for f in files if f["mimeType"] != clause.split("=", 1)[1].strip("'")]
            else:
                raise AssertionError(f"fake Drive does not understand query clause {clause!r}")
        return sorted(files, key=lambda f: (f["mimeType"] != self.FOLDER, f["name"].lower()))

    def _g_404(self):
        return J(404, {"error": {"code": 404, "message": "File not found.", "errors": [{"reason": "notFound"}]}})

    def _g_multipart(self, request):
        boundary = re.search(r"boundary=(\S+)", request.headers["Content-Type"]).group(1)
        parts = request.content.split(f"--{boundary}".encode())
        meta = json.loads(parts[1].split(b"\r\n\r\n", 1)[1].rsplit(b"\r\n", 1)[0])
        head, body = parts[2].split(b"\r\n\r\n", 1)
        mime = re.search(rb"Content-Type: (\S+)", head).group(1).decode()
        return meta, body.rsplit(b"\r\n", 1)[0], mime

    def _google(self, request):
        path, q, m = request.url.path, dict(request.url.params), request.method
        if path == "/drive/v3/about":
            user = self._user(request)
            return J(200, {"user": {"displayName": user.title(), "emailAddress": f"{user}@gmail.test", "permissionId": f"perm-{user}"}})
        if path == "/drive/v3/files" and m == "GET":
            files = self._g_query(q["q"])
            size, start = int(q.get("pageSize", 100)), int(q.get("pageToken", 0))
            body = {"files": [self._g_meta(f) for f in files[start:start + size]]}
            if start + size < len(files):
                body["nextPageToken"] = str(start + size)
            return J(200, body)
        if path == "/drive/v3/files" and m == "POST":
            b = json.loads(request.content)
            fid = self.g_add(b["name"], mime=b.get("mimeType", "application/octet-stream"), parent=(b.get("parents") or ["root"])[0])
            return J(200, self._g_meta(self.g_files[fid]))
        if path.startswith("/upload/drive/v3/files"):
            fid = path[len("/upload/drive/v3/files/"):] or None
            if fid and fid not in self.g_files:
                return self._g_404()
            if q["uploadType"] == "multipart":
                meta, content, mime = self._g_multipart(request)
                if fid:
                    self.g_touch(fid, content)
                else:
                    fid = self.g_add(meta["name"], content, mime, (meta.get("parents") or ["root"])[0])
                return J(200, self._g_meta(self.g_files[fid]))
            sid = self._id("gsession")
            self.g_sessions[sid] = {"fid": fid, "meta": json.loads(request.content or b"{}"), "data": b"",
                                    "total": int(request.headers["X-Upload-Content-Length"]), "mime": request.headers["X-Upload-Content-Type"]}
            return httpx.Response(200, headers={"Location": f"https://upload.googleapis.test/session/{sid}"})
        mm = re.match(r"^/drive/v3/files/([^/]+)(/export|/permissions)?$", path)
        if mm:
            f = self.g_files.get(unquote(mm.group(1)))
            if not f:
                return self._g_404()
            if mm.group(2) == "/export":
                if f["mimeType"] != self.GSHEET and not f["mimeType"].startswith("application/vnd.google-apps."):
                    return J(403, {"error": {"code": 403, "message": "Export only supports Docs Editors files.", "errors": [{"reason": "fileNotExportable"}]}})
                return httpx.Response(200, content=f"EXPORT:{f['name']}:{q['mimeType']}".encode())
            if mm.group(2) == "/permissions":
                f["public"] = True
                return J(200, {"id": "anyoneWithLink", "type": "anyone", "role": "reader"})
            if m == "GET" and q.get("alt") == "media":
                if f["mimeType"].startswith("application/vnd.google-apps."):
                    return J(403, {"error": {"code": 403, "message": "Only files with binary content can be downloaded.", "errors": [{"reason": "fileNotDownloadable"}]}})
                return httpx.Response(200, content=f["content"])
            if m == "GET":
                return J(200, self._g_meta(f))
            if m == "PATCH":
                b = json.loads(request.content or b"{}")
                for k in ("name", "trashed"):
                    if k in b:
                        f[k] = b[k]
                if q.get("addParents"):
                    f["parents"] = [p for p in f["parents"] if p != q.get("removeParents")] + [q["addParents"]]
                self.g_touch(f["id"])
                return J(200, self._g_meta(f))
        return httpx.Response(599, text=f"fake Drive: unexpected {m} {path}")

    def _g_resumable(self, request):
        s = self.g_sessions.get(request.url.path.rsplit("/", 1)[1])
        if not s:
            return httpx.Response(404)
        rng = request.headers["Content-Range"]
        if not rng.startswith("bytes */"):
            mm = re.match(r"bytes (\d+)-(\d+)/(\d+)", rng)
            start, end, total = int(mm.group(1)), int(mm.group(2)), int(mm.group(3))
            assert total == s["total"] and end - start + 1 == len(request.content)
            if start != len(s["data"]):
                return httpx.Response(400, json={"error": {"code": 400, "message": "wrong offset"}})
            if end + 1 < total:
                assert len(request.content) % (256 * 1024) == 0, "chunks must be multiples of 256 KiB"
            s["data"] += request.content
        if len(s["data"]) < s["total"]:
            return httpx.Response(308, headers={"Range": f"bytes=0-{len(s['data']) - 1}"} if s["data"] else {})
        if s["fid"]:
            self.g_touch(s["fid"], s["data"])
            fid = s["fid"]
        else:
            fid = self.g_add(s["meta"]["name"], s["data"], s["mime"], (s["meta"].get("parents") or ["root"])[0])
            s["fid"] = fid
        return J(200, self._g_meta(self.g_files[fid]))

    # ---- Google Sheets ----------------------------------------------------------------------------
    def s_add(self, title, sheets=None, fid=None):
        """`sheets` is {name: {"A1": value-or-CellData}}. Returns the spreadsheet id."""
        fid = self.g_add(title, mime=self.GSHEET, fid=fid)
        self.g_files[fid]["webViewLink"] = f"https://docs.google.com/spreadsheets/d/{fid}/edit"
        doc = {"title": title, "sheets": []}
        for i, (name, cells) in enumerate((sheets or {"Sheet1": {}}).items()):
            sh = {"properties": {"sheetId": i * 10 + 1, "title": name, "index": i, "gridProperties": {"rowCount": 1000, "columnCount": 26}},
                  "cells": {}, "merges": [], "cols": {}}
            for addr, v in cells.items():
                sh["cells"][self._rc(addr)] = v if isinstance(v, dict) else {"userEnteredValue": self._typed(v)}
            doc["sheets"].append(sh)
        self.g_sheets[fid] = doc
        return fid

    def s_set(self, fid, sheet, addr, value):
        """An edit made by someone else in Google Sheets."""
        sh = next(s for s in self.g_sheets[fid]["sheets"] if s["properties"]["title"] == sheet)
        if value is None:
            sh["cells"].pop(self._rc(addr), None)
        else:
            cell = sh["cells"].setdefault(self._rc(addr), {})
            cell["userEnteredValue"] = self._typed(value)
        self.g_touch(fid)

    def s_values(self, fid, sheet):
        sh = next(s for s in self.g_sheets[fid]["sheets"] if s["properties"]["title"] == sheet)
        out = {}
        for (r, c), cd in sh["cells"].items():
            uev = cd.get("userEnteredValue")
            if uev:
                out[self._a1(r, c)] = next(iter(uev.values()))
        return out

    @staticmethod
    def _rc(addr):
        m = re.match(r"^([A-Z]+)(\d+)$", addr)
        return int(m.group(2)) - 1, col_index(m.group(1))

    @staticmethod
    def _a1(r, c):
        s, c = "", c + 1
        while c:
            c, rem = divmod(c - 1, 26)
            s = chr(65 + rem) + s
        return f"{s}{r + 1}"

    @staticmethod
    def _typed(v):
        if isinstance(v, bool):
            return {"boolValue": v}
        if isinstance(v, (int, float)):
            return {"numberValue": v}
        if isinstance(v, str) and v.startswith("=") and len(v) > 1:
            return {"formulaValue": v}
        return {"stringValue": str(v)}

    @staticmethod
    def _user_entered(text):
        t = text.strip()
        if t == "":
            return None
        if t.upper() in ("TRUE", "FALSE"):
            return {"boolValue": t.upper() == "TRUE"}
        if t.startswith("="):
            return {"formulaValue": t}
        try:
            return {"numberValue": float(t.replace(",", "").lstrip("$"))}
        except ValueError:
            return {"stringValue": text}

    def _s_read(self, fid):
        doc = self.g_sheets[fid]
        out = {"spreadsheetId": fid, "spreadsheetUrl": self.g_files[fid]["webViewLink"], "properties": {"title": self.g_files[fid]["name"]}, "sheets": []}
        for sh in doc["sheets"]:
            rows = max([r for r, _ in sh["cells"]], default=-1) + 1
            cols = max([c for _, c in sh["cells"]], default=-1) + 1
            row_data = []
            for r in range(rows):
                values = []
                for c in range(cols):
                    cd = dict(sh["cells"].get((r, c), {}))
                    uev = cd.get("userEnteredValue")
                    if uev:
                        if "formulaValue" in uev:
                            if self.g_normalise_formulas:
                                uev = {"formulaValue": uev["formulaValue"].upper()}
                                cd["userEnteredValue"] = uev
                            cd["effectiveValue"] = {"numberValue": 42}
                            cd["formattedValue"] = "42"
                        else:
                            cd["effectiveValue"] = uev
                            v = next(iter(uev.values()))
                            cd["formattedValue"] = ("TRUE" if v else "FALSE") if isinstance(v, bool) else \
                                (str(int(v)) if isinstance(v, float) and v.is_integer() else str(v))
                    values.append(cd)
                row_data.append({"values": values})
            col_meta = [{"pixelSize": sh["cols"].get(c, 100)} for c in range(max(cols, max(sh["cols"], default=-1) + 1))]
            out["sheets"].append({"properties": json.loads(json.dumps(sh["properties"])), "merges": list(sh["merges"]),
                                  "data": [{"rowData": row_data, "columnMetadata": col_meta}]})
        return out

    def _s_bad(self, msg):
        return J(400, {"error": {"code": 400, "message": msg, "status": "INVALID_ARGUMENT"}})

    def _sheets(self, request):
        path, m = request.url.path, request.method
        if path == "/v4/spreadsheets" and m == "POST":
            b = json.loads(request.content)
            fid = self.g_add(b["properties"]["title"], mime=self.GSHEET)
            self.g_files[fid]["webViewLink"] = f"https://docs.google.com/spreadsheets/d/{fid}/edit"
            self.g_sheets[fid] = {"title": b["properties"]["title"],
                                  "sheets": [{"properties": s["properties"], "cells": {}, "merges": [], "cols": {}} for s in b["sheets"]]}
            return J(200, {"spreadsheetId": fid, "spreadsheetUrl": self.g_files[fid]["webViewLink"], "sheets": [{"properties": s["properties"]} for s in b["sheets"]]})
        mm = re.match(r"^/v4/spreadsheets/([^/:]+)(:batchUpdate|/values:batchUpdate)?$", path)
        if not mm or mm.group(1) not in self.g_files:
            return J(404, {"error": {"code": 404, "message": "Requested entity was not found.", "status": "NOT_FOUND"}})
        fid = mm.group(1)
        if fid not in self.g_sheets:
            return self._s_bad("This operation is not supported for this document")
        doc = self.g_sheets[fid]
        by_id = lambda sid: next((s for s in doc["sheets"] if s["properties"]["sheetId"] == sid), None)  # noqa: E731
        if m == "GET":
            assert request.url.params.get("includeGridData") == "true"
            return J(200, self._s_read(fid))
        body = json.loads(request.content)
        if mm.group(2) == "/values:batchUpdate":
            assert body["valueInputOption"] == "USER_ENTERED"
            for item in body["data"]:
                rm = re.match(r"^'(.*)'!([A-Z]+\d+):([A-Z]+\d+)$", item["range"])
                sh = next((s for s in doc["sheets"] if s["properties"]["title"] == rm.group(1).replace("''", "'")), None)
                if sh is None:
                    return self._s_bad(f"Unable to parse range: {item['range']}")
                r0, c0 = self._rc(rm.group(2))
                for dr, row in enumerate(item["values"]):
                    for dc, text in enumerate(row):
                        uev = self._user_entered(text)
                        cell = sh["cells"].setdefault((r0 + dr, c0 + dc), {})
                        if uev is None:
                            cell.pop("userEnteredValue", None)
                        else:
                            cell["userEnteredValue"] = uev
            self.g_touch(fid)
            return J(200, {"spreadsheetId": fid})
        work = json.loads(json.dumps([{**s, "cells": [[list(k), v] for k, v in s["cells"].items()], "cols": list(s["cols"].items())} for s in doc["sheets"]]))
        sheets = [{**s, "cells": {tuple(k): v for k, v in s["cells"]}, "cols": {int(k): v for k, v in s["cols"]}} for s in work]
        find = lambda sid: next((s for s in sheets if s["properties"]["sheetId"] == sid), None)  # noqa: E731
        for req in body["requests"]:                     # applied atomically: any error leaves the document untouched
            (kind, a), = req.items()
            if kind == "addSheet":
                p = a["properties"]
                if any(s["properties"]["title"] == p["title"] for s in sheets):
                    return self._s_bad(f"A sheet with the name \"{p['title']}\" already exists.")
                sheets.insert(p.get("index", len(sheets)), {"properties": p, "cells": {}, "merges": [], "cols": {}})
            elif kind == "deleteSheet":
                if len(sheets) == 1:
                    return self._s_bad("You can't remove all the sheets in a document.")
                sheets.remove(find(a["sheetId"]))
            elif kind == "updateSheetProperties":
                sh = find(a["properties"]["sheetId"])
                if "title" in a["fields"]:
                    if any(s is not sh and s["properties"]["title"] == a["properties"]["title"] for s in sheets):
                        return self._s_bad("A sheet with that name already exists.")
                    sh["properties"]["title"] = a["properties"]["title"]
                if "frozen" in a["fields"]:
                    sh["properties"]["gridProperties"].update(a["properties"]["gridProperties"])
            elif kind == "appendDimension":
                key = "rowCount" if a["dimension"] == "ROWS" else "columnCount"
                find(a["sheetId"])["properties"]["gridProperties"][key] += a["length"]
            elif kind == "updateCells":
                sh = find(a["start"]["sheetId"])
                grid = sh["properties"]["gridProperties"]
                for dr, row in enumerate(a["rows"]):
                    for dc, cd in enumerate(row.get("values", [])):
                        r, c = a["start"]["rowIndex"] + dr, a["start"]["columnIndex"] + dc
                        if r >= grid["rowCount"] or c >= grid["columnCount"]:
                            return self._s_bad("Attempting to write outside the grid limits.")
                        cell = {}
                        if "userEnteredValue" in cd:
                            cell["userEnteredValue"] = cd["userEnteredValue"]
                        if "userEnteredFormat" in cd:
                            cell["userEnteredFormat"] = cd["userEnteredFormat"]
                        if cell:
                            sh["cells"][(r, c)] = cell
                        else:
                            sh["cells"].pop((r, c), None)
            elif kind == "mergeCells":
                find(a["range"]["sheetId"])["merges"].append(a["range"])
            elif kind == "unmergeCells":
                sh = find(a["range"]["sheetId"])
                sh["merges"] = [x for x in sh["merges"] if x != a["range"]]
            elif kind == "updateDimensionProperties":
                find(a["range"]["sheetId"])["cols"][a["range"]["startIndex"]] = a["properties"]["pixelSize"]
            else:
                return self._s_bad(f"fake Sheets does not know {kind}")
        for i, s in enumerate(sheets):
            s["properties"]["index"] = i
        doc["sheets"] = sheets
        self.g_touch(fid)
        return J(200, {"spreadsheetId": fid, "replies": [{} for _ in body["requests"]]})

    # ---- Microsoft Graph ----------------------------------------------------------------------------
    def m_add(self, name, content=None, parent="root", iid=None):
        iid = iid or self._id("ITEM")
        self.m_items[iid] = {"id": iid, "name": name, "parent": parent, "content": content, "etag": 1, "deleted": False}
        return iid

    def m_touch(self, iid, content):
        self.m_items[iid]["content"] = content
        self.m_items[iid]["etag"] += 1

    def _m_json(self, it):
        out = {"id": it["id"], "name": it["name"], "eTag": f'"{{{it["id"]}}},{it["etag"]}"', "lastModifiedDateTime": "2026-01-01T00:00:00Z",
               "webUrl": f"https://onedrive.live.test/{it['id']}", "parentReference": {"driveId": "DRIVE1", "id": it["parent"]}}
        if it["content"] is None:
            out["folder"] = {"childCount": 0}
        else:
            out["file"] = {"mimeType": "application/octet-stream"}
            out["size"] = len(it["content"])
        return out

    def _m_err(self, status, code, message=""):
        return J(status, {"error": {"code": code, "message": message or code}})

    def _m_children(self, parent):
        kids = [i for i in self.m_items.values() if i["parent"] == parent and not i["deleted"]]
        return sorted(kids, key=lambda i: i["name"].lower())

    def _graph(self, request):
        url, m = request.url, request.method
        path = unquote(url.path)[len("/v1.0"):]
        q = dict(url.params)
        if path == "/me":
            user = self._user(request)
            return J(200, {"id": f"ms-{user}", "displayName": user.title(), "mail": None, "userPrincipalName": f"{user}@outlook.test"})
        mm = re.match(r"^/me/drive/root/search\(q='(.*)'\)$", path)
        if mm:
            needle = mm.group(1).replace("''", "'").lower()
            return J(200, {"value": [self._m_json(i) for i in self.m_items.values() if needle in i["name"].lower() and not i["deleted"]]})
        if path == "/me/drive/recent":
            return J(200, {"value": [self._m_json(i) for i in self.m_items.values() if i["content"] is not None and not i["deleted"]]})
        if path == "/sites":
            return J(200, {"value": [{"id": "contoso.sharepoint.com,1,2", "displayName": "Team Site", "webUrl": "https://contoso.sharepoint.com/sites/team"}]})
        if re.match(r"^/sites/[^/]+/drives$", path):
            return J(200, {"value": [{"id": "DRIVE1", "name": "Documents", "webUrl": "https://contoso.sharepoint.com/sites/team/docs"}]})
        mm = re.match(r"^(?:/me/drive/root|/drives/DRIVE1/root|/drives/DRIVE1/items/([^/:]+)|/me/drive/items/([^/:]+))(?::/([^:]+):)?(/[A-Za-z]+)?$", path)
        if not mm:
            return httpx.Response(599, text=f"fake Graph: unexpected {m} {path}")
        iid = mm.group(1) or mm.group(2) or "root"
        child_name, action = mm.group(3), mm.group(4)
        if iid != "root" and (iid not in self.m_items or self.m_items[iid]["deleted"]):
            return self._m_err(404, "itemNotFound", "The resource could not be found.")
        if child_name is not None:                       # addressing a child by name under a folder
            existing = next((i for i in self._m_children(iid) if i["name"] == child_name), None)
            behaviour = q.get("@microsoft.graph.conflictBehavior", "replace")
            name = child_name
            if existing and behaviour == "rename":
                stem, dot, ext = child_name.rpartition(".")
                name = f"{stem} 1.{ext}" if dot else f"{child_name} 1"
                existing = None
            if action == "/content" and m == "PUT":
                if existing:
                    self.m_touch(existing["id"], request.content)
                    return J(200, self._m_json(existing))
                return J(201, self._m_json(self.m_items[self.m_add(name, request.content, iid)]))
            if action == "/createUploadSession":
                body = json.loads(request.content or b"{}")
                if (body.get("item") or {}).get("@microsoft.graph.conflictBehavior") == "rename" and existing is None and name == child_name:
                    clash = next((i for i in self._m_children(iid) if i["name"] == child_name), None)
                    if clash:
                        stem, dot, ext = child_name.rpartition(".")
                        name = f"{stem} 1.{ext}" if dot else f"{child_name} 1"
                sid = self._id("msession")
                self.m_sessions[sid] = {"parent": iid, "name": name, "iid": None, "data": b"", "total": None}
                return J(200, {"uploadUrl": f"https://upload.example/session/{sid}", "expirationDateTime": "2026-01-02T00:00:00Z"})
        it = self.m_items.get(iid)
        if action == "/children" and m == "GET":
            kids = self._m_children(iid)
            top, skip = int(q.get("$top", 200)), int(q.get("$skiptoken", 0))
            body = {"value": [self._m_json(i) for i in kids[skip:skip + top]]}
            if skip + top < len(kids):
                body["@odata.nextLink"] = f"https://graph.microsoft.com{url.path}?$top={top}&$skiptoken={skip + top}"
            return J(200, body)
        if action == "/children" and m == "POST":
            b = json.loads(request.content)
            if any(i["name"].lower() == b["name"].lower() for i in self._m_children(iid)):
                return self._m_err(409, "nameAlreadyExists", "Name already exists")
            return J(201, self._m_json(self.m_items[self.m_add(b["name"], None, iid)]))
        if action == "/content" and m == "GET":
            return httpx.Response(302, headers={"Location": f"https://download.example/file/{iid}?tempauth=xyz"})
        if action == "/content" and m == "PUT":
            want = request.headers.get("If-Match")
            if want and want != self._m_json(it)["eTag"]:
                return self._m_err(412, "resourceModified", "ETag does not match current item's value")
            self.m_touch(iid, request.content)
            return J(200, self._m_json(it))
        if action == "/createUploadSession":
            want = request.headers.get("If-Match")
            if want and want != self._m_json(it)["eTag"]:
                return self._m_err(412, "resourceModified", "ETag does not match current item's value")
            sid = self._id("msession")
            self.m_sessions[sid] = {"parent": None, "name": None, "iid": iid, "data": b"", "total": None}
            return J(200, {"uploadUrl": f"https://upload.example/session/{sid}"})
        if action == "/createLink":
            return J(201, {"link": {"type": "view", "scope": json.loads(request.content)["scope"], "webUrl": f"https://1drv.test/s/{iid}"}})
        if action is None and m == "GET":
            return J(200, self._m_json(it))
        if action is None and m == "PATCH":
            it["name"] = json.loads(request.content)["name"]
            it["etag"] += 1
            return J(200, self._m_json(it))
        if action is None and m == "DELETE":
            it["deleted"] = True
            return httpx.Response(204)
        return httpx.Response(599, text=f"fake Graph: unexpected {m} {path}")

    def _ms_side(self, request):
        path = request.url.path
        if request.url.host == "download.example":
            return httpx.Response(200, content=self.m_items[path.rsplit("/", 1)[1]]["content"])
        s = self.m_sessions.get(path.rsplit("/", 1)[1])
        if not s:
            return self._m_err(404, "itemNotFound")
        if request.method == "GET":
            return J(200, {"nextExpectedRanges": [f"{len(s['data'])}-"]})
        mm = re.match(r"bytes (\d+)-(\d+)/(\d+)", request.headers["Content-Range"])
        start, end, total = int(mm.group(1)), int(mm.group(2)), int(mm.group(3))
        if start != len(s["data"]):
            return J(416, {"error": {"code": "invalidRange", "message": "The uploaded fragment overlaps with data that has already been received."}})
        if end + 1 < total:
            assert len(request.content) % (320 * 1024) == 0, "fragments must be multiples of 320 KiB"
        s["data"] += request.content
        if len(s["data"]) < total:
            return J(202, {"nextExpectedRanges": [f"{len(s['data'])}-"]})
        if s["iid"]:
            self.m_touch(s["iid"], s["data"])
            return J(200, self._m_json(self.m_items[s["iid"]]))
        return J(201, self._m_json(self.m_items[self.m_add(s["name"], s["data"], s["parent"])]))

    # ---- Dropbox ------------------------------------------------------------------------------------
    def d_add(self, path, content=None):
        e = {"id": self._id("id:"), "path": path, "content": content, "rev": self._id("0rev")}
        self.d_entries[path.lower()] = e
        return e["id"]

    def d_touch(self, ref, content):
        e = self._d_find(ref)
        e["content"], e["rev"] = content, self._id("0rev")

    def _d_find(self, ref):
        if ref.startswith("id:"):
            return next((e for e in self.d_entries.values() if e["id"] == ref), None)
        return self.d_entries.get(ref.lower())

    def _d_meta(self, e, tag=True):
        out = {"name": e["path"].rsplit("/", 1)[1], "id": e["id"], "path_lower": e["path"].lower(), "path_display": e["path"]}
        if e["content"] is not None:
            out.update(rev=e["rev"], size=len(e["content"]), server_modified="2026-01-01T00:00:00Z", client_modified="2026-01-01T00:00:00Z")
        if tag:
            out[".tag"] = "folder" if e["content"] is None else "file"
        return out

    def _d_err(self, summary, error=None):
        return J(409, {"error_summary": summary, "error": error or {".tag": summary.split("/")[0]}})

    def _d_commit(self, commit, content):
        path, mode = commit["path"], commit["mode"]
        existing = self._d_find(path)
        if isinstance(mode, dict) and mode.get(".tag") == "update":
            if not existing:
                return self._d_err("path/not_found/..")
            if existing["rev"] != mode["update"]:
                return self._d_err("path/conflict/file/..", {".tag": "path", "reason": {".tag": "conflict", "conflict": {".tag": "file"}}})
        elif mode == "add" and existing:
            if not commit.get("autorename"):
                return self._d_err("path/conflict/file/..")
            stem, dot, ext = path.rpartition(".")
            path, existing = (f"{stem} (1).{ext}" if dot else f"{path} (1)"), None
        if existing:
            existing["content"], existing["rev"] = content, self._id("0rev")
            return J(200, self._d_meta(existing, tag=False))
        self.d_add(path, content)
        return J(200, self._d_meta(self.d_entries[path.lower()], tag=False))

    def _dropbox(self, request):
        ep = request.url.path[len("/2/"):]
        if request.url.host == "content.dropboxapi.com":
            arg = json.loads(request.headers["Dropbox-API-Arg"])
            if ep == "files/download":
                e = self._d_find(arg["path"])
                if not e or e["content"] is None:
                    return self._d_err("path/not_found/..")
                return httpx.Response(200, content=e["content"], headers={"Dropbox-API-Result": json.dumps(self._d_meta(e, tag=False))})
            assert request.headers["Content-Type"] == "application/octet-stream"
            if ep == "files/upload":
                return self._d_commit(arg, request.content)
            if ep == "files/upload_session/start":
                sid = self._id("dsession")
                self.d_sessions[sid] = request.content
                return J(200, {"session_id": sid})
            cur = arg["cursor"]
            data = self.d_sessions.get(cur["session_id"])
            if data is None:
                return self._d_err("not_found/..")
            if cur["offset"] != len(data):
                tag = {".tag": "incorrect_offset", "correct_offset": len(data)}
                return self._d_err("incorrect_offset/..", tag if ep.endswith("append_v2") else {".tag": "lookup_failed", "lookup_failed": tag})
            self.d_sessions[cur["session_id"]] = data + request.content
            if ep == "files/upload_session/append_v2":
                return httpx.Response(200, content=b"null", headers={"Content-Type": "application/json"})
            if ep == "files/upload_session/finish":
                return self._d_commit(arg["commit"], self.d_sessions.pop(cur["session_id"]))
        raw = request.content
        if ep in ("users/get_current_account", "auth/token/revoke"):
            assert raw in (b"", b"null") and "Content-Type" not in request.headers, "these endpoints take no body"
            user = self._user(request)
            if ep == "auth/token/revoke":
                rt = self.access[request.headers["Authorization"][7:]]["refresh"]
                self.refresh.pop(rt, None)
                self.access = {k: v for k, v in self.access.items() if v["refresh"] != rt}
                self.d_revoked.append(rt)
                return httpx.Response(200, content=b"null", headers={"Content-Type": "application/json"})
            return J(200, {"account_id": f"dbid:{user}", "name": {"display_name": user.title()}, "email": f"{user}@dropbox.test"})
        a = json.loads(raw)
        if ep in ("files/list_folder", "files/list_folder/continue"):
            if ep.endswith("continue"):
                folder, start, limit = json.loads(a["cursor"])
            else:
                folder, start, limit = a["path"].lower(), 0, a.get("limit", 2000)
                if folder.startswith("id:"):
                    folder = self._d_find(folder)["path"].lower()
                if folder and folder not in self.d_entries:
                    return self._d_err("path/not_found/..")
            kids = sorted((e for p, e in self.d_entries.items() if p.rsplit("/", 1)[0] == folder), key=lambda e: e["path"])
            more = start + limit < len(kids)
            return J(200, {"entries": [self._d_meta(e) for e in kids[start:start + limit]], "has_more": more,
                           "cursor": json.dumps([folder, start + limit, limit])})
        if ep == "files/search_v2":
            hits = [e for e in self.d_entries.values() if a["query"].lower() in e["path"].rsplit("/", 1)[1].lower()]
            return J(200, {"matches": [{"match_type": {".tag": "filename"}, "metadata": {".tag": "metadata", "metadata": self._d_meta(e)}} for e in hits],
                           "has_more": False})
        if ep == "files/get_metadata":
            e = self._d_find(a["path"])
            return J(200, self._d_meta(e)) if e else self._d_err("path/not_found/..")
        if ep == "files/create_folder_v2":
            if self._d_find(a["path"]):
                return self._d_err("path/conflict/folder/..")
            self.d_add(a["path"], None)
            return J(200, {"metadata": self._d_meta(self.d_entries[a["path"].lower()], tag=False)})
        if ep == "files/move_v2":
            e = self._d_find(a["from_path"])
            if not e:
                return self._d_err("from_lookup/not_found/..")
            if self._d_find(a["to_path"]):
                return self._d_err("to/conflict/file/..")
            del self.d_entries[e["path"].lower()]
            e["path"] = a["to_path"]
            self.d_entries[e["path"].lower()] = e
            return J(200, {"metadata": self._d_meta(e)})
        if ep == "files/delete_v2":
            e = self._d_find(a["path"])
            if not e:
                return self._d_err("path_lookup/not_found/..")
            del self.d_entries[e["path"].lower()]
            return J(200, {"metadata": self._d_meta(e)})
        if ep == "sharing/create_shared_link_with_settings":
            e = self._d_find(a["path"])
            if e["id"] in self.d_links:
                return self._d_err("shared_link_already_exists/..", {".tag": "shared_link_already_exists"})
            self.d_links[e["id"]] = f"https://www.dropbox.com/scl/fi/{e['id'][3:]}/x?dl=0"
            return J(200, {"url": self.d_links[e["id"]]})
        if ep == "sharing/list_shared_links":
            e = self._d_find(a["path"])
            return J(200, {"links": [{"url": self.d_links[e["id"]]}] if e["id"] in self.d_links else []})
        return httpx.Response(599, text=f"fake Dropbox: unexpected {ep}")
