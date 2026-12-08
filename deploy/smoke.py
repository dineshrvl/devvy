#!/usr/bin/env python3
"""Check a deployed backend from the outside, the way the app uses it.

    python3 deploy/smoke.py https://app.thedevvy.com [--site https://thedevvy.com]

The first argument is the app's address; the backend is at <app>/api. With --site, the website is
checked too.

Standard library only, so it runs on the VM and on any CI machine. Exits non-zero on the first
failed check. It sends two small files through real tools (PDF protect, Word to PDF), so it
counts towards the address's hourly upload limit.
"""
import argparse
import io
import json
import sys
import time
import urllib.error
import urllib.request
import uuid
import zipfile

failures = []


def call(base, method, path, body=None, headers=None, timeout=120):
    req = urllib.request.Request(base + path, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()
    except (urllib.error.URLError, OSError) as e:  # not reachable: a failed check, not a crash
        return f"unreachable: {getattr(e, 'reason', e)}", {}, b""


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else f"  ({detail})"))
    if not ok:
        failures.append(name)


def multipart(fields, files):
    b = uuid.uuid4().hex
    out = io.BytesIO()
    for k, v in fields.items():
        out.write(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, (name, data, ctype) in files.items():
        out.write(f'--{b}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\nContent-Type: {ctype}\r\n\r\n'.encode())
        out.write(data + b"\r\n")
    out.write(f"--{b}--\r\n".encode())
    return out.getvalue(), {"Content-Type": f"multipart/form-data; boundary={b}"}


def tiny_pdf():
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>"]
    out, offsets = io.BytesIO(), []
    out.write(b"%PDF-1.4\n")
    for i, o in enumerate(objs, 1):
        offsets.append(out.tell())
        out.write(b"%d 0 obj\n" % i + o + b"\nendobj\n")
    xref = out.tell()
    out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1))
    for off in offsets:
        out.write(b"%010d 00000 n \n" % off)
    out.write(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref))
    return out.getvalue()


def tiny_docx():
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/document.xml", '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                   '<w:body><w:p><w:r><w:t>Devvy smoke test</w:t></w:r></w:p></w:body></w:document>')
    return out.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("base", help="the app's address; the backend answers at <base>/api")
    ap.add_argument("--site", help="the website's address, to check it too")
    ap.add_argument("--origin", help="an origin the backend should allow (default: the app's own)")
    ap.add_argument("--wait", type=int, default=0, help="seconds to wait for the backend to come up")
    a = ap.parse_args()
    base = a.base.rstrip("/")
    a.origin = (a.origin or base).rstrip("/")

    deadline = time.time() + a.wait
    while True:
        status, _, _ = call(base, "GET", "/api/", timeout=10)  # may be starting, or its certificate still being issued
        if status == 200 or time.time() >= deadline:
            break
        time.sleep(3)
    check("health: GET /api/", status == 200, status)

    status, _, body = call(base, "GET", "/api/studio/capabilities")
    caps = json.loads(body) if status == 200 else {}
    check("capabilities", status == 200, status)
    for mod in ["media_routes", "pdf_routes", "office_routes", "ocr_routes", "image_routes"]:
        check(f"module loaded: {mod}", mod in caps.get("modules", []), caps.get("modules"))
    for tool in ["ffmpeg", "qpdf", "soffice"]:
        check(f"engine installed: {tool}", caps.get("tools", {}).get(tool) is True, caps.get("tools"))

    body, h = multipart({"user_password": "smoke"}, {"file": ("t.pdf", tiny_pdf(), "application/pdf")})
    status, _, out = call(base, "POST", "/api/studio/pdf/protect", body, h)
    check("tool: PDF protect", status == 200 and out.startswith(b"%PDF") and b"/Encrypt" in out, f"{status} {out[:200]!r}")

    body, h = multipart({}, {"file": ("t.docx", tiny_docx(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
    status, _, out = call(base, "POST", "/api/studio/office/to-pdf", body, h, timeout=180)
    check("tool: Word to PDF (LibreOffice)", status == 200 and out.startswith(b"%PDF"), f"{status} {out[:200]!r}")

    for path in ["/docs", "/openapi.json", "/api/docs", "/api/openapi.json"]:
        status, _, page = call(base, "GET", path)
        check(f"API docs not exposed: {path}", status == 404 or (b"swagger" not in page.lower() and b'"openapi"' not in page), status)

    for method, path in [("POST", "/api/execute-script"), ("POST", "/api/code/execute"),
                         ("GET", "/api/env"), ("POST", "/api/studio/http/proxy"), ("POST", "/api/studio/html/render"),
                         ("POST", "/api/studio/latex/compile"), ("POST", "/api/studio/exec/code"), ("GET", "/api/studio/store"), ("GET", "/api/studio/secrets"), ("POST", "/api/studio/secrets"), ("POST", "/api/auth/login"), ("GET", "/api/docker/containers"),
                         ("GET", "/api/studio/mock/_manage/mocks"), ("GET", "/api/studio/mock/0123456789abcdef0123/x")]:
        status, _, _ = call(base, method, path, b"{}" if method == "POST" else None, {"Content-Type": "application/json"})
        check(f"blocked: {method} {path}", status == 404, status)

    # Usage stats (backend/stats). This script's requests say Python, so they are dropped as a bot, not counted.
    stats_hosts = [base] + ([a.site.rstrip("/")] if a.site else [])
    for host in stats_hosts:
        status, h, gif = call(host, "GET", "/api/hit.gif?s=web&p=/smoke")
        check(f"stats: counter answers on {host}", status == 200 and gif.startswith(b"GIF"), status)
        status, _, _ = call(host, "GET", "/api/stats")
        check(f"stats: dashboard data needs the token on {host}", status in (401, 503), status)
    status, _, _ = call(base, "GET", "/api/stats/raw")
    check("stats: nothing else under /api/stats", status == 404, status)

    for name, url, marker in [("app", base, b'id="root"'), ("website", (a.site or "").rstrip("/"), b"Devvy")]:
        if not url:
            continue
        status, h, page = call(url, "GET", "/")
        check(f"{name}: page loads", status == 200 and marker in page, status)
        if name == "app":
            status, _, deep = call(url, "GET", "/some/deep/link?tool=json-format")
            check(f"{name}: any path opens the page (single-page routing)", status == 200 and marker in deep, status)
        else:  # the website is prerendered: real pages exist, unknown paths get a real 404 (for search engines)
            status, _, tool = call(url, "GET", "/tools/jwt-decoder/")
            check(f"{name}: tool pages are served", status == 200 and marker in tool, status)
            status, _, missing = call(url, "GET", "/no/such/page")
            check(f"{name}: unknown paths answer 404 with the site's page", status == 404 and marker in missing, status)
        assets = sorted(set(__import__("re").findall(rb'/?assets/[\w.-]+\.js', page)))
        if assets:
            path = "/" + assets[0].decode().lstrip("/")
            status, h, _ = call(url, "GET", path)
            cache = {k.lower(): v for k, v in h.items()}.get("cache-control", "")
            check(f"{name}: built files load and are cached", status == 200 and "immutable" in cache, f"{status} {cache}")

    if a.site:
        site = a.site.rstrip("/")
        for path in ("/releases/latest.json", "/packs/index.json"):
            status, h, body = call(site, "GET", path, headers={"Origin": a.origin})
            hl = {k.lower(): v for k, v in h.items()}
            try:
                ok = status == 200 and isinstance(json.loads(body), dict)
            except ValueError:
                ok = False
            check(f"website: {path} is JSON the app may read", ok and hl.get("access-control-allow-origin") == "*", f"{status} {hl.get('content-type')} {hl.get('access-control-allow-origin')}")

    pre = {"Origin": a.origin, "Access-Control-Request-Method": "POST"}
    status, h, _ = call(base, "OPTIONS", "/api/studio/pdf/protect", headers=pre)
    allowed = {k.lower(): v for k, v in h.items()}.get("access-control-allow-origin")
    check(f"CORS allows {a.origin}", allowed == a.origin, f"{status} {allowed}")
    status, h, _ = call(base, "OPTIONS", "/api/studio/pdf/protect", headers={**pre, "Origin": "https://evil.example"})
    allowed = {k.lower(): v for k, v in h.items()}.get("access-control-allow-origin")
    check("CORS refuses other sites", allowed in (None, ""), allowed)

    print(f"\n{'All checks passed' if not failures else f'{len(failures)} check(s) failed'} against {base}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
