import { defineTool } from '~/core/types';

export default defineTool({
  id: 'database-studio', name: 'Database Studio', category: 'data', icon: 'Database', needsBackend: true, savesState: true,
  description: 'Connect to PostgreSQL, MySQL or MariaDB, ClickHouse, SQLite, DuckDB, MongoDB and Redis, browse the schema, and run queries in tabs with autocomplete. Results in a grid with paging, sorting, copy and export to CSV, JSON or Excel. Passwords stay in the system keychain; read-only connections and a confirmation before destructive statements.',
  keywords: ['database', 'sql', 'sql client', 'query', 'postgres', 'postgresql', 'mysql', 'mariadb', 'sqlite', 'duckdb', 'clickhouse', 'mongodb', 'mongo', 'redis',
    'dbeaver', 'datagrip', 'tableplus', 'schema', 'table browser', 'parquet', 'query csv', 'ssh tunnel'],
  view: () => import('./_DatabaseStudioView'),
  help: {
    summary: 'A database client in one screen. Save connections to your databases, browse their databases, schemas, tables and columns, and run queries in several tabs. The Devvy engine on this computer connects to the databases, so this screen needs the desktop app or the VS Code extension.',
    steps: [
      'Choose New connection, pick the type of database, and fill in the server, port, user, password and database (or the file, for SQLite and DuckDB). Test connection checks it before you save.',
      'Click a connection on the left to open its schema: databases, schemas, tables and views, then columns with their types. Primary keys are marked, and foreign keys show the column they refer to. Double-click a table (or press its play button) to open a query that shows its first 100 rows.',
      'Write a query in a tab. Autocomplete offers SQL words and the tables and columns of the parts of the schema you have opened; type a table name and a dot to see its columns.',
      'Press Run or Ctrl+Enter to run everything in the tab, or select part of the text to run only that. Several statements separated by semicolons each get a result tab. Explain (Ctrl+Shift+E) shows how the database would run the query.',
      'Rows and Time in the toolbar set how many rows are fetched (1,000 by default) and how long a query may run. Cancel stops a running query on the server.',
      'In the results, click a column heading to sort (Shift+click to add a column), click a cell to copy it or its row, and use Export for a CSV, JSON or Excel file, tab-separated rows or INSERT statements.',
      'History lists the queries you ran; Saved keeps the queries you save with the bookmark button. To keep the tabs themselves, save this screen to a collection: the queries and their connection are saved, never a password.',
    ],
    notes: [
      'Types: PostgreSQL (and compatible servers such as CockroachDB, TimescaleDB, Supabase and Neon), MySQL and MariaDB, ClickHouse over HTTP (port 8123, or 8443 with TLS), SQLite files, DuckDB (a .duckdb file or files to query), MongoDB and Redis.',
      'Query files: a DuckDB connection with CSV, TSV, JSON, Parquet or Excel files lists each file as a view named after it, so SELECT * FROM sales reads sales.csv. DuckDB is downloaded the first time it is used (about 16 to 25 MB, depending on the computer), checked against its published checksum and kept in the app data folder.',
      'MongoDB queries are written as in the mongo shell: db.users.find({age: {$gt: 30}}).sort({age: -1}).limit(10), db.orders.aggregate([...]), insertOne, updateMany, deleteOne and so on. Redis takes one command per line, such as HGETALL user:1 or SCAN 0 MATCH user:* COUNT 100.',
      'Passwords, SSH passwords and SSH keys are saved encrypted by the engine on this computer (on macOS with a key in your user folder, on Windows and Linux with a key in Credential Manager or the Secret Service). They are never saved in the app\'s settings, in history or in collections, and are not shown again once saved.',
      'Read-only connections run only statements that read (SELECT, SHOW, EXPLAIN and the like). The database is also opened read-only where it allows: a read-only transaction on PostgreSQL and MySQL, readonly mode on ClickHouse, a read-only file for SQLite and DuckDB.',
      'DROP, TRUNCATE, DELETE or UPDATE without WHERE, ALTER ... DROP, a MongoDB drop() or an empty-filter deleteMany or updateMany, and Redis FLUSHDB or FLUSHALL ask for a confirmation first.',
      'Results are capped: at most 100,000 rows and 32 MB per result, and very long values are shortened. A capped result says so. Rows are fetched from the server in batches, so a large table is never read whole.',
      'Each query tab has its own connection, so a long query in one tab does not block another. Connections are closed when the tab is closed, when the screen is closed, after the idle time set on the connection (15 minutes by default) and when the engine stops.',
      'If the connection drops, Devvy opens a new one. A query that only reads is run again; one that changes data is not, and the message says so, so you can check whether it was applied.',
      'SSH tunnel: the database server and port are as seen from the SSH server, often localhost. Sign in with an SSH agent, a key file, a pasted key or a password. New SSH servers are remembered; a server whose key changed is refused.',
      'TLS: Required encrypts the connection without checking the certificate; Verify certificate also checks it, against the CA file you give or the system certificates.',
    ],
  },
});
