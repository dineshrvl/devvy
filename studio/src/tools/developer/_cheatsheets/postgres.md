---
lang: sql
docs: PostgreSQL documentation | https://www.postgresql.org/docs/current/
docs: MySQL 8.4 reference | https://dev.mysql.com/doc/refman/8.4/en/
---
PostgreSQL 16+ and MySQL 8.x: the command-line clients, administration and where the two dialects differ. Standard queries are on the SQL sheet; Database Studio connects to both.

## Connect

### psql
```shell
psql "postgresql://app:secret@localhost:5432/shop?sslmode=require"
psql -h localhost -U app -d shop
PGPASSWORD=secret psql -h db -U app -c "SELECT now()"
psql -d shop -f migration.sql
```

### psql meta-commands
```
\l            list databases          \c shop       connect to shop
\dt           tables                  \d orders     describe a table
\dn           schemas                 \df           functions
\du           roles                   \di           indexes
\x auto       expanded rows when wide \timing on    show query times
\e            edit query in $EDITOR   \copy orders TO 'orders.csv' CSV HEADER
\q            quit                    \?            all commands
```

### mysql client
```shell
mysql -h localhost -u app -p shop
mysql -u root -p -e "SHOW DATABASES"
mysqldump -u root -p --single-transaction shop > shop.sql
mysql -u root -p shop < shop.sql
```

### mysql inspection
```
SHOW DATABASES;  USE shop;  SHOW TABLES;
DESCRIBE orders;  SHOW CREATE TABLE orders\G
SHOW PROCESSLIST;  SHOW INDEX FROM orders;
```

## Admin

### Users and permissions (PostgreSQL)
```
CREATE ROLE app LOGIN PASSWORD 'change-me';
CREATE DATABASE shop OWNER app;
GRANT CONNECT ON DATABASE shop TO readonly;
GRANT USAGE ON SCHEMA public TO readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO readonly;
```

### Users and permissions (MySQL)
```
CREATE USER 'app'@'%' IDENTIFIED BY 'change-me';
GRANT SELECT, INSERT, UPDATE, DELETE ON shop.* TO 'app'@'%';
SHOW GRANTS FOR 'app'@'%';
```

### Backup and restore (PostgreSQL)
```shell
pg_dump -Fc -d shop -f shop.dump                 # custom format, compressed
pg_restore -d shop_copy --no-owner shop.dump
pg_dump -d shop --schema-only > schema.sql
pg_dumpall --globals-only > roles.sql
```

### What is running and how big
```
SELECT pid, now() - query_start AS runtime, state, query
FROM pg_stat_activity WHERE state <> 'idle' ORDER BY runtime DESC;
SELECT pg_cancel_backend(12345);      -- stop the query
SELECT pg_terminate_backend(12345);   -- end the connection
SELECT pg_size_pretty(pg_database_size('shop'));
SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10;
```

## Performance

### EXPLAIN
```
EXPLAIN SELECT * FROM orders WHERE customer_id = 42;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 42;   -- PostgreSQL: runs it
EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 42;              -- MySQL 8.0.18+
```

### Indexes
```
CREATE INDEX CONCURRENTLY idx_orders_customer ON orders (customer_id, created_at DESC);   -- PostgreSQL, no lock
CREATE UNIQUE INDEX idx_users_email ON users (lower(email));                             -- expression index
CREATE INDEX idx_orders_open ON orders (created_at) WHERE status = 'open';               -- partial index (PostgreSQL)
CREATE INDEX idx_docs_data ON docs USING gin (data jsonb_path_ops);                      -- JSONB containment
ALTER TABLE orders ADD INDEX idx_customer (customer_id);                                 -- MySQL
```

### Maintenance
```
VACUUM (ANALYZE) orders;               -- PostgreSQL
REINDEX INDEX CONCURRENTLY idx_orders_customer;
ANALYZE TABLE orders;                  -- MySQL
OPTIMIZE TABLE orders;                 -- MySQL
```

## Dialect differences

### Auto-increment keys
```
-- PostgreSQL
CREATE TABLE users (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL UNIQUE);
-- MySQL
CREATE TABLE users (id BIGINT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE);
```

### Upsert
```
-- PostgreSQL
INSERT INTO stock (sku, qty) VALUES ('A-1', 5)
ON CONFLICT (sku) DO UPDATE SET qty = stock.qty + EXCLUDED.qty;
-- MySQL
INSERT INTO stock (sku, qty) VALUES ('A-1', 5) AS new
ON DUPLICATE KEY UPDATE qty = stock.qty + new.qty;
```

### Dates and times
```
-- PostgreSQL
SELECT now(), current_date, now() - interval '7 days', date_trunc('month', created_at), extract(dow FROM created_at),
       to_char(created_at, 'YYYY-MM-DD'), created_at AT TIME ZONE 'Europe/London' FROM orders;
-- MySQL
SELECT NOW(), CURDATE(), NOW() - INTERVAL 7 DAY, DATE_FORMAT(created_at, '%Y-%m-01'), DAYOFWEEK(created_at),
       DATE_FORMAT(created_at, '%Y-%m-%d'), CONVERT_TZ(created_at, 'UTC', 'Europe/London') FROM orders;
```

### Strings and aggregation
```
-- PostgreSQL
SELECT 'a' || 'b', string_agg(name, ', ' ORDER BY name), name ILIKE 'ada%', regexp_replace(phone, '\D', '', 'g') FROM users;
-- MySQL
SELECT CONCAT('a', 'b'), GROUP_CONCAT(name ORDER BY name SEPARATOR ', '), name LIKE 'ada%', REGEXP_REPLACE(phone, '[^0-9]', '') FROM users;
```

### LIMIT, booleans and quoting
```
-- Both: LIMIT 10 OFFSET 20. PostgreSQL also: FETCH FIRST 10 ROWS ONLY
-- Identifiers: "Order" in PostgreSQL, `Order` in MySQL
-- Booleans: PostgreSQL has boolean; MySQL BOOLEAN is TINYINT(1)
-- Text: PostgreSQL text has no length limit; MySQL TEXT is 64 KB, use VARCHAR(n) for indexed columns
```

## JSON

### JSONB in PostgreSQL
```
SELECT data->>'email' AS email, data->'address'->>'city' AS city FROM customers;
SELECT * FROM customers WHERE data @> '{"plan": "pro"}';
SELECT * FROM customers WHERE data ? 'phone';
UPDATE customers SET data = jsonb_set(data, '{plan}', '"team"') WHERE id = 1;
SELECT jsonb_agg(to_jsonb(o)) FROM orders o WHERE customer_id = 1;
SELECT * FROM jsonb_to_recordset('[{"a":1,"b":"x"}]') AS t(a int, b text);
```

### JSON in MySQL
```
SELECT data->>'$.email' AS email, JSON_EXTRACT(data, '$.address.city') FROM customers;
SELECT * FROM customers WHERE JSON_CONTAINS(data, '"pro"', '$.plan');
UPDATE customers SET data = JSON_SET(data, '$.plan', 'team') WHERE id = 1;
SELECT JSON_ARRAYAGG(JSON_OBJECT('id', id, 'total', total)) FROM orders;
```

## Handy queries

### Generate series and fill gaps
```
SELECT d::date, COALESCE(SUM(o.total), 0) AS revenue
FROM generate_series('2026-03-01'::date, '2026-03-31', '1 day') AS d
LEFT JOIN orders o ON o.created_at::date = d::date
GROUP BY d ORDER BY d;
```

### Delete duplicates, keeping the lowest id
```
DELETE FROM users a USING users b
WHERE a.id > b.id AND a.email = b.email;     -- PostgreSQL
```

### Copy data in and out
```
\copy orders FROM 'orders.csv' WITH (FORMAT csv, HEADER true)
COPY (SELECT * FROM orders WHERE status = 'paid') TO STDOUT WITH CSV HEADER;
LOAD DATA LOCAL INFILE 'orders.csv' INTO TABLE orders FIELDS TERMINATED BY ',' IGNORE 1 LINES;   -- MySQL
```

## PostgreSQL query features

### DISTINCT ON: first row per group
```
SELECT DISTINCT ON (customer_id) customer_id, id, total, created_at
FROM orders
ORDER BY customer_id, created_at DESC;      -- latest order per customer
```

### LATERAL joins: top N per row
```
SELECT c.name, recent.id, recent.total
FROM customers c
CROSS JOIN LATERAL (
  SELECT id, total FROM orders o WHERE o.customer_id = c.id ORDER BY created_at DESC LIMIT 3
) recent;
```

### Arrays
```
SELECT ARRAY[1, 2, 3] AS a, array_length(ARRAY[1, 2], 1), 2 = ANY(ARRAY[1, 2, 3]);
SELECT * FROM posts WHERE tags @> ARRAY['postgres'];         -- contains (GIN index helps)
SELECT * FROM posts WHERE tags && ARRAY['sql', 'db'];        -- overlaps
SELECT id, unnest(tags) AS tag FROM posts;                   -- one row per element
SELECT customer_id, array_agg(id ORDER BY id) FROM orders GROUP BY customer_id;
SELECT * FROM users WHERE id = ANY($1);                      -- pass a list as one parameter
```

### Data-modifying CTEs and MERGE
```
WITH moved AS (
  DELETE FROM orders WHERE status = 'archived' AND created_at < now() - interval '1 year'
  RETURNING *
)
INSERT INTO orders_archive SELECT * FROM moved;

MERGE INTO stock s                                           -- PostgreSQL 15+
USING incoming i ON s.sku = i.sku
WHEN MATCHED AND i.qty = 0 THEN DELETE
WHEN MATCHED THEN UPDATE SET qty = s.qty + i.qty
WHEN NOT MATCHED THEN INSERT (sku, qty) VALUES (i.sku, i.qty);
```

### Time zones, intervals and series
Use timestamptz: it stores an instant and shows it in the session's TimeZone.
```
SET TIME ZONE 'UTC';
SELECT now(), now() AT TIME ZONE 'Asia/Kolkata' AS local_wall_clock,
       '2026-03-14 09:30+00'::timestamptz + interval '1 month 2 hours',
       age('2026-12-25', '2026-03-14'), extract(epoch FROM now())::bigint,
       to_timestamp(1773480600), date_bin('15 minutes', now(), '2000-01-01');
SELECT date_trunc('week', created_at) AS week, count(*) FROM orders GROUP BY 1 ORDER BY 1;
```

### Full-text search
```
ALTER TABLE articles ADD COLUMN search tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body, ''))) STORED;
CREATE INDEX idx_articles_search ON articles USING gin (search);
SELECT id, title, ts_rank(search, q) AS rank
FROM articles, websearch_to_tsquery('english', 'postgres "full text" -mysql') q
WHERE search @@ q ORDER BY rank DESC LIMIT 10;
CREATE EXTENSION IF NOT EXISTS pg_trgm;                       -- fuzzy LIKE '%x%' with an index
CREATE INDEX idx_users_name_trgm ON users USING gin (name gin_trgm_ops);
```

### Types: uuid, enum, domain and generated columns
```
CREATE TYPE order_status AS ENUM ('pending', 'paid', 'shipped');
ALTER TYPE order_status ADD VALUE 'refunded';
CREATE DOMAIN email AS text CHECK (VALUE ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),             -- PostgreSQL 13+; uuidv7() in 18
  status order_status NOT NULL DEFAULT 'pending',
  net numeric(12,2) NOT NULL,
  vat numeric(12,2) GENERATED ALWAYS AS (net * 0.2) STORED,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

### Partitioning by time
```
CREATE TABLE events (id bigint, at timestamptz NOT NULL, payload jsonb) PARTITION BY RANGE (at);
CREATE TABLE events_2026_03 PARTITION OF events FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');
CREATE TABLE events_default PARTITION OF events DEFAULT;
ALTER TABLE events DETACH PARTITION events_2026_03 CONCURRENTLY;   -- then drop or archive it
```

## PostgreSQL operations

### Who is blocking whom
```
SELECT blocked.pid AS blocked_pid, blocked.query AS blocked_query,
       blocking.pid AS blocking_pid, blocking.query AS blocking_query, now() - blocked.query_start AS waiting
FROM pg_stat_activity blocked
JOIN pg_stat_activity blocking ON blocking.pid = ANY(pg_blocking_pids(blocked.pid));
SELECT count(*), state FROM pg_stat_activity GROUP BY state;          -- connection count by state
SHOW max_connections;
```

### Slowest queries (pg_stat_statements)
```
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;   -- also needs shared_preload_libraries
SELECT round(total_exec_time) AS total_ms, calls, round(mean_exec_time, 1) AS mean_ms, rows, left(query, 80)
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;
SELECT pg_stat_statements_reset();
```

### Index health
```
-- indexes never used since stats were reset
SELECT relname AS table, indexrelname AS index, idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes WHERE idx_scan = 0 ORDER BY pg_relation_size(indexrelid) DESC;
-- tables read mostly by sequential scans
SELECT relname, seq_scan, idx_scan, n_live_tup FROM pg_stat_user_tables ORDER BY seq_scan DESC LIMIT 10;
-- dead rows and last autovacuum
SELECT relname, n_dead_tup, last_autovacuum, last_autoanalyze FROM pg_stat_user_tables ORDER BY n_dead_tup DESC LIMIT 10;
```

### Settings, sessions and timeouts
```
SHOW work_mem;  SHOW shared_buffers;  SELECT name, setting, unit FROM pg_settings WHERE name LIKE '%timeout%';
SET statement_timeout = '30s';                 -- this session
SET lock_timeout = '5s';                       -- give up instead of queueing behind a lock
ALTER ROLE app SET statement_timeout = '60s';  -- default for a role
ALTER SYSTEM SET log_min_duration_statement = '500ms';  SELECT pg_reload_conf();
SELECT setval('orders_id_seq', (SELECT max(id) FROM orders));   -- fix a sequence after a bulk load
```

### Replication and WAL
```
SELECT client_addr, state, sync_state, replay_lag FROM pg_stat_replication;      -- on the primary
SELECT pg_is_in_recovery(), now() - pg_last_xact_replay_timestamp() AS lag;       -- on a replica
SELECT slot_name, active, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained FROM pg_replication_slots;
```

### Safe migrations on big tables
```
ALTER TABLE orders ADD COLUMN note text;                          -- instant
ALTER TABLE orders ADD COLUMN source text NOT NULL DEFAULT 'web'; -- instant since PostgreSQL 11
CREATE INDEX CONCURRENTLY idx_orders_source ON orders (source);   -- no write lock (not in a transaction)
ALTER TABLE orders ADD CONSTRAINT fk_cust FOREIGN KEY (customer_id) REFERENCES customers(id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT fk_cust;                    -- checks rows without blocking writes
ALTER TABLE orders ADD CONSTRAINT total_ok CHECK (total >= 0) NOT VALID;
-- Rewrites the table (avoid on big tables): changing a column type, ADD COLUMN ... DEFAULT volatile()
-- Always: SET lock_timeout = '5s' before DDL so a blocked ALTER does not block everyone else
```

## MySQL operations

### Inspect and tune
```
SHOW FULL PROCESSLIST;  KILL 1234;                      -- KILL QUERY 1234 keeps the connection
SHOW ENGINE INNODB STATUS\G                             -- latest deadlock, lock waits
SELECT * FROM sys.schema_unused_indexes;
SELECT * FROM sys.statements_with_runtimes_in_95th_percentile LIMIT 10;
SELECT table_name, round((data_length + index_length) / 1024 / 1024) AS mb
FROM information_schema.tables WHERE table_schema = 'shop' ORDER BY mb DESC;
SET GLOBAL slow_query_log = 1;  SET GLOBAL long_query_time = 0.5;
SHOW VARIABLES LIKE 'innodb_buffer_pool_size';
```

### Online schema changes
```
ALTER TABLE orders ADD COLUMN note TEXT, ALGORITHM=INSTANT;              -- MySQL 8.0.12+
ALTER TABLE orders ADD INDEX idx_status (status), ALGORITHM=INPLACE, LOCK=NONE;
-- For big tables in production: gh-ost or pt-online-schema-change copy the table without long locks
```
