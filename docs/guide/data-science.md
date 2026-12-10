# Data Science

Four tools under **Data Science** in the sidebar (and in the Data & Analytics view) work on data
files without installing Python, Jupyter or a database:

| Tool | What it does | Python? |
|---|---|---|
| **DataFrame Studio** | Loads CSV, TSV, Excel, JSON, JSON Lines and Parquet files into pandas DataFrames (the first is `df`). Python cells with history; results as a table, chart or text; no-code actions that write pandas code (profile, filter, sort, group by, pivot, merge, missing values, types, rename and drop columns); export as CSV, Excel, JSON or Parquet, and the whole session as a `.py` script. | Yes, downloaded on first use |
| **SQL on Files** | Each file becomes a DuckDB table; write SQL across them, see the result as a table or chart, export it. | DuckDB, downloaded on first use |
| **Data Profiler** | Every column's type, missing and distinct values, statistics, top values and histogram, plus a correlation matrix, duplicate rows and a one-file HTML report. | No: runs in the page |
| **Notebook Viewer** | Reads `.ipynb` notebooks as Jupyter shows them: markdown, highlighted code, text, tables, images and errors. Hide code or outputs; export HTML, PDF or a script. Nothing in the notebook runs. | No |

The profiler and the notebook viewer are also on phones. DataFrame Studio and SQL on Files are
not: they need a keyboard, a wide screen and a 20 MB or larger download.

## Where Python comes from

Nothing heavy is in the installers or in the web app's first download. Python is fetched once,
the first time a screen needs it, after you agree to a prompt that shows its size, with progress.

**Desktop app and VS Code (the engine).** The engine installs pinned packages from PyPI into its
data folder (`<data dir>/addons`), each checked against a SHA-256 in `backend/addons.py`:

| Add-on | Version | Download (by platform) | Needs |
|---|---|---|---|
| numpy | 2.5.5 | 10 to 16 MB | |
| pandas | 3.1.2 | 10 to 12 MB | numpy |
| pyarrow (Parquet) | 26.0.1 | 29 to 55 MB (none for Windows on Arm yet) | pandas |
| duckdb | 2.0.1 | 16 to 25 MB | |

The engine runs the code in its own process for each screen, with a time limit (2 minutes by
default, up to 10), caps on output, and **Stop**. These routes are refused on the public hosted
server, on remote runners and from a paired web page: the code is yours and runs only on your
computer.

**Web app (app.thedevvy.com).** Python runs in the browser with [Pyodide](https://pyodide.org)
314.0.8 (Python 3.14 compiled to WebAssembly). The files are served from the web app's own site
under `/runtimes/pyodide/314.0.8/`, never from a public CDN at run time, and kept by the browser
afterwards:

| What | About |
|---|---|
| Python itself (interpreter and standard library) | 13.5 MB |
| + pandas and numpy (DataFrame Studio) | 21 MB in all |
| + pyarrow (Parquet files) | 31 MB in all |
| + DuckDB (SQL on Files) | 22 MB in all |

Your files are read in the page and never uploaded. Excel files are turned into CSV in the page
first, as Pyodide has no Excel reader.

## For developers

- `studio/scripts/runtimes.mjs` pins Pyodide (npm tarball with its sha512 integrity) and the
  package groups. `node scripts/runtimes.mjs` downloads it into `studio/vendor/` (git-ignored),
  checks every wheel against the SHA-256 in `pyodide-lock.json`, and writes `manifest.json` with
  sizes. `--check` only reports what is there.
- The Vite plugin serves `vendor/` in `npm run dev` and copies it into
  `dist/runtimes/pyodide/<version>/` only for the hosted build (`VITE_HOSTED=1`) or with
  `VITE_PY_RUNTIME=1`. Desktop, VS Code and mobile builds never contain it; `VITE_PY_RUNTIME=0`
  turns it off anywhere. Cloudflare Pages serves `/runtimes/*` as immutable.
- Both runtimes run the same kernel, `backend/studio/dataframe_kernel.py`: the engine starts it
  as a process (`backend/studio/dataframe_routes.py`, under `/api/studio/dataframe`), and the
  browser's worker (`studio/src/tools/data/_py.worker.ts`) imports it as text.
- The engine itself does not ship pandas, pyarrow or duckdb (`requirements-engine.txt`,
  `engine.spec` excludes), only the standard-library modules they need.
