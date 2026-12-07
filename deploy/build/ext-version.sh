#!/usr/bin/env bash
# The extension version for a build: <app major>.<app minor>.<UTC yyDDDHHMM>. It rises with every
# build from any workflow, as the stores refuse a version they already have.
v=$(python3 -c 'import json;print(".".join(json.load(open("studio/src-tauri/tauri.conf.json"))["version"].split(".")[:2]))')
echo "$v.$(date -u +%y%j%H%M | sed 's/^0*//')"
