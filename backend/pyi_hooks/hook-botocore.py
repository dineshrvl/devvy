# The engine's botocore: only the S3 service data. The engine makes S3 clients only (server.py,
# /api/s3/*, with the keys the user gives; no profiles, roles or SSO, which would need STS or SSO
# data). The full data is about 460 services and 29 MB, and collecting it was minutes of the
# Windows build. Replaces pyinstaller-hooks-contrib's hook (same hidden import). docs/engine.md.
from PyInstaller.utils.hooks import collect_data_files

hiddenimports = ["html.parser"]
datas = collect_data_files("botocore", includes=["*.pem", "data/*.json", "data/s3/**/*"])
