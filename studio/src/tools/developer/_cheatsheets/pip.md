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

## Reproducible installs

### Lock with uv, or pip-compile
```
uv lock                                   # write uv.lock from pyproject.toml
uv lock --upgrade-package requests        # bump one package
uv sync --locked                          # CI: fail if the lock is stale
uv export --format requirements-txt > requirements.txt   # for tools that need it
uv pip compile requirements.in -o requirements.txt       # pip-tools style
uv pip sync requirements.txt              # make the venv match exactly (removes extras)
```

### Constraints and hashes
```
python -m pip install -r requirements.txt -c constraints.txt   # cap versions without installing them
python -m pip install --require-hashes -r requirements.txt     # every line needs --hash=sha256:...
uv pip compile requirements.in --generate-hashes -o requirements.txt
```

### Offline and air-gapped installs
```
python -m pip download -r requirements.txt -d wheels/ --platform manylinux2014_x86_64 --only-binary=:all: --python-version 3.12
python -m pip install --no-index --find-links wheels/ -r requirements.txt
```

## Tools and scripts

### Install command-line tools in isolation
```
uv tool install ruff                      # its own venv, on PATH
uv tool install 'httpie>=3'
uvx ruff check .                          # run once without installing
uv tool list; uv tool upgrade --all
pipx install poetry                       # the pipx equivalent
```

### Editable installs and local packages
```
python -m pip install -e .                # code changes apply without reinstalling
python -m pip install -e '.[dev,test]'    # with extras
uv add --editable ../shared-lib           # a sibling project in development
uv add 'git+https://bitbucket.org/org/lib.git@v1.2.0'
```

### Workspaces (several packages, one lock)
```
# pyproject.toml at the root
[tool.uv.workspace]
members = ["packages/*"]
uv sync --all-packages
uv run --package reporter python -m reporter
```

### Dependency groups
```
uv add --dev pytest ruff mypy             # [dependency-groups] dev
uv add --group docs mkdocs
uv sync --no-dev                          # production install
uv sync --only-group docs
```

## Python in containers

### Small image with uv
```dockerfile
FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY . .
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev
CMD ["/app/.venv/bin/python", "-m", "app"]
```

## Troubleshooting in depth

### Corporate proxy and certificates
SSL errors behind a TLS-inspecting proxy usually mean Python does not trust the company root certificate.
```
export PIP_CERT=/etc/ssl/certs/corp-root.pem
export SSL_CERT_FILE=/etc/ssl/certs/corp-root.pem       # Python and uv
export UV_NATIVE_TLS=1                                   # uv: use the OS trust store
python -m pip install --trusted-host pypi.example.com pkg   # last resort: skips TLS checks for that host
export HTTPS_PROXY=http://proxy.example.com:3128
```

### Which package, which version, why
```
python -m pip show -f requests             # files and location
python -m pip check                        # broken requirements
uv tree --invert --package urllib3         # who pulls in urllib3
python -c "import sys; print(sys.executable, sys.version)"
python -m site                             # where imports come from
```

### Common errors
```
externally-managed-environment     system Python: make a venv (python -m venv .venv) or use uv
No matching distribution found     wrong Python version or platform; check python_requires
error: Microsoft Visual C++ / gcc  no wheel for this platform: install build tools or pick a version with wheels
ModuleNotFoundError after install  pip and python are from different environments: use python -m pip
```
