---
lang: shell
docs: pip user guide | https://pip.pypa.io/en/stable/user_guide/
docs: uv documentation | https://docs.astral.sh/uv/
docs: pyproject.toml guide | https://packaging.python.org/en/latest/guides/writing-pyproject-toml/
---
pip with venv, and uv (a fast all-in-one tool from Astral). Commands are for copying.

## Virtual environments

### venv and pip
```
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
python -m pip install --upgrade pip
deactivate
```

### Install packages with pip
```
python -m pip install requests
python -m pip install "django>=5.1,<6"
python -m pip install -r requirements.txt
python -m pip install -e .            # this project, editable
python -m pip install -e ".[dev]"     # with optional extras
python -m pip uninstall requests
```

### Inspect and freeze
```
python -m pip list --outdated
python -m pip show requests
python -m pip freeze > requirements.txt
python -m pip check                   # broken dependencies
python -m pip install --upgrade requests
```

## uv projects

### Start and manage a project
```
uv init myapp && cd myapp       # pyproject.toml, .python-version
uv add fastapi "uvicorn[standard]"
uv add --dev pytest ruff
uv remove fastapi
uv sync                          # create .venv and install from uv.lock
uv lock --upgrade                # update the lock file
uv tree
```

### Run code and tools
```
uv run python main.py
uv run pytest -q
uv run --with rich python -c "import rich; rich.print('[bold]hi')"
uvx ruff check .                 # run a tool without installing it
uv tool install httpie
```

### Python versions
```
uv python install 3.13
uv python list
uv python pin 3.12
uv venv --python 3.12
```

### Drop-in pip commands
```
uv venv
uv pip install -r requirements.txt
uv pip compile requirements.in -o requirements.txt   # pin versions
uv pip sync requirements.txt     # make the venv match exactly
```

### Single-file scripts with dependencies
```python
# /// script
# requires-python = ">=3.12"
# dependencies = ["httpx", "rich"]
# ///
import httpx, rich
rich.print(httpx.get("https://example.com").status_code)
# run with: uv run script.py
```

## pyproject.toml

### A modern project file
```toml
[project]
name = "myapp"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = ["httpx>=0.27", "pydantic>=2.9"]

[project.optional-dependencies]
postgres = ["psycopg[binary]>=3.2"]

[project.scripts]
myapp = "myapp.cli:main"

[dependency-groups]
dev = ["pytest>=8", "ruff>=0.8"]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.ruff]
line-length = 100
```

### Version specifiers
```
requests==2.32.3        exact
requests>=2.31,<3       range
requests~=2.32.0        compatible: >=2.32.0, <2.33
requests!=2.30.0        exclude
requests[socks]         extras
pywin32; sys_platform == "win32"     environment marker
```

## Build and publish

### Build and upload
```
uv build                         # or: python -m build
uv publish                       # or: twine upload dist/*
python -m pip install dist/myapp-0.1.0-py3-none-any.whl
```

### Private indexes and config
```
python -m pip install --index-url https://pypi.example.com/simple myapp
python -m pip install --extra-index-url https://pypi.example.com/simple myapp
pip config set global.index-url https://pypi.example.com/simple
export UV_INDEX_URL=https://pypi.example.com/simple
```

### Troubleshooting
```
python -m pip --version            # which Python pip belongs to
python -m pip cache purge
uv cache clean
python -m pip install --no-cache-dir --force-reinstall package
```
