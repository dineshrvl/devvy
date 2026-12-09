"""The engine's executable starts here (docs/engine.md, "Layers").

The frozen executable holds Python and the packages (the base, built by engine.spec); our own code
is a plain folder next to it, `app/`, so a code change ships without rebuilding the base. This file
puts that folder first on the import path and runs engine.py. Keep it small and stable: a change
here rebuilds the base (scripts/engine_layers.py).
"""
import os
import sys


def app_dir() -> str:
    exe = sys.executable if getattr(sys, "frozen", False) else __file__
    here = os.path.dirname(os.path.abspath(exe))
    app = os.path.join(here, "app")
    return app if os.path.isdir(app) else here


def main() -> int:
    # The app folder may be read-only (Program Files, a signed macOS bundle): it ships compiled.
    sys.dont_write_bytecode = True
    sys.path.insert(0, app_dir())
    import engine
    return engine.main()


if __name__ == "__main__":
    sys.exit(main())
