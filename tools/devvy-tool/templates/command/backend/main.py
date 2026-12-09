"""The Devvy command contract: one JSON request on stdin, one JSON reply on stdout.

stdin:  {"devvy": 1, "tool": "csv-to-json",
         "inputs": {"csv": [{"name": "people.csv", "path": "/tmp/…/in/people.csv"}]},
         "options": {"delimiter": ","}, "outputDir": "/tmp/…/out"}
stdout: {"outputs": {"summary": "3 rows"}, "files": [{"name": "people.json", "path": "/tmp/…/out/people.json"}]}
        or {"error": "…"} (and a non-zero exit code)

File inputs arrive as paths in a temporary folder; write output files into outputDir (also in the
DEVVY_OUTPUT_DIR environment variable) and list them in "files". Anything printed to stderr is shown
as the run's log. Secrets the manifest declares arrive as environment variables.
"""
import csv
import json
import os
import sys
from pathlib import Path


def main() -> int:
    req = json.load(sys.stdin)
    files = (req.get("inputs") or {}).get("csv") or []
    if not files:
        print(json.dumps({"error": "Choose a CSV file."}))
        return 2
    src = files[0]
    delimiter = str((req.get("options") or {}).get("delimiter") or ",")[:1]
    with open(src["path"], newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f, delimiter=delimiter))
    out_dir = Path(req.get("outputDir") or os.environ["DEVVY_OUTPUT_DIR"])
    name = Path(src.get("name") or "data.csv").stem + ".json"
    target = out_dir / name
    target.write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"converted {len(rows)} rows", file=sys.stderr)
    print(json.dumps({"outputs": {"summary": f"{len(rows)} rows"}, "files": [{"name": name, "path": str(target)}]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
