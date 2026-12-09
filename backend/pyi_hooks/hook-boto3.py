# The engine's boto3: the same modules as pyinstaller-hooks-contrib's hook, listed from the package
# folder instead of by importing boto3 in a separate Python (slow under Wine), and the resource
# data for S3 only (see hook-botocore.py).
import os

from PyInstaller.utils.hooks import collect_data_files, get_package_paths

_, _pkg = get_package_paths("boto3")
hiddenimports = sorted(
    f"boto3.{sub}" if f == "__init__.py" else f"boto3.{sub}.{f[:-3]}"
    for sub in ("dynamodb", "ec2", "s3")
    for f in os.listdir(os.path.join(_pkg, sub)) if f.endswith(".py"))
datas = collect_data_files("boto3", includes=["data/s3/**/*"])
