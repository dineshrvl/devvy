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
