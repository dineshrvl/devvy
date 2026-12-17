---
lang: sql
run: sql
docs: SQLite SQL | https://www.sqlite.org/lang.html
docs: PostgreSQL SQL commands | https://www.postgresql.org/docs/current/sql-commands.html
---
Standard SQL that works in PostgreSQL, MySQL 8 and SQLite. Run executes the example in an in-memory SQLite database (inside the app's Python runtime) with the sample tables below, fresh each time. See the PostgreSQL and MySQL sheet for dialect specifics.

```setup
CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, country TEXT, created_at TEXT);
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), total NUMERIC, status TEXT, ordered_at TEXT);
INSERT INTO customers VALUES (1, 'Ada', 'UK', '2025-01-10'), (2, 'Linus', 'FI', '2025-02-03'), (3, 'Grace', 'US', '2025-03-15'), (4, 'Ken', 'US', '2025-04-01');
INSERT INTO orders VALUES (1, 1, 120.00, 'paid', '2026-01-05'), (2, 1, 35.50, 'paid', '2026-02-11'), (3, 2, 80.00, 'refunded', '2026-02-12'), (4, 3, 250.00, 'paid', '2026-03-01'), (5, 3, 15.00, 'pending', '2026-03-02'), (6, 3, 60.00, 'paid', '2026-03-20');
```

## Query

### Select, filter and sort
```
SELECT name, country
FROM customers
WHERE country IN ('US', 'UK') AND name LIKE 'G%'
ORDER BY name ASC
LIMIT 10 OFFSET 0;
```

### Expressions and aliases
```
SELECT id, total, total * 1.2 AS with_vat,
       CASE WHEN total >= 100 THEN 'large' ELSE 'small' END AS size,
       COALESCE(status, 'unknown') AS status
FROM orders;
```

### NULL handling
= NULL never matches: use IS NULL.
```
SELECT name FROM customers WHERE country IS NOT NULL;
SELECT NULL = NULL AS eq, NULL IS NULL AS is_null, COALESCE(NULL, 'fallback') AS c, NULLIF(0, 0) AS n;
```

### Distinct and ranges
```
SELECT DISTINCT country FROM customers;
SELECT * FROM orders WHERE total BETWEEN 50 AND 150 AND ordered_at >= '2026-02-01';
```

## Aggregate

### GROUP BY and HAVING
WHERE filters rows before grouping; HAVING filters the groups.
```
SELECT customer_id, COUNT(*) AS orders, SUM(total) AS spent, AVG(total) AS avg_order, MAX(total) AS biggest
FROM orders
WHERE status = 'paid'
GROUP BY customer_id
HAVING SUM(total) > 100
ORDER BY spent DESC;
```

### Conditional aggregates
```
SELECT COUNT(*) AS all_orders,
       SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid,
       SUM(CASE WHEN status = 'refunded' THEN total ELSE 0 END) AS refunded_value
FROM orders;
```

## Join

### INNER and LEFT JOIN
LEFT JOIN keeps customers with no orders (their order columns are NULL).
```
SELECT c.name, o.id AS order_id, o.total
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
ORDER BY c.name, o.id;
```

### Find rows with no match
```
SELECT c.name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;
```

### Join and aggregate
```
SELECT c.country, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS revenue
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'paid'
GROUP BY c.country
ORDER BY revenue DESC;
```

### EXISTS and IN with subqueries
```
SELECT name FROM customers c
WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.total > 200);

SELECT * FROM orders WHERE total > (SELECT AVG(total) FROM orders);
```

### UNION and INTERSECT
UNION removes duplicates; UNION ALL keeps them and is faster.
```
SELECT country FROM customers WHERE id < 3
UNION
SELECT country FROM customers WHERE id > 2;
```

## CTEs and windows

### Common table expressions (WITH)
```
WITH spend AS (
  SELECT customer_id, SUM(total) AS spent
  FROM orders WHERE status = 'paid'
  GROUP BY customer_id
)
SELECT c.name, s.spent
FROM spend s JOIN customers c ON c.id = s.customer_id
WHERE s.spent > 100;
```

### Recursive CTE
```
WITH RECURSIVE days(d) AS (
  SELECT date('2026-03-01')
  UNION ALL
  SELECT date(d, '+1 day') FROM days WHERE d < '2026-03-07'
)
SELECT d FROM days;
```

### Ranking with window functions
```
SELECT customer_id, id, total,
       ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY total DESC) AS rn,
       RANK() OVER (ORDER BY total DESC) AS overall_rank
FROM orders;
```

### Top N per group
```
SELECT * FROM (
  SELECT o.*, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY total DESC) AS rn
  FROM orders o
) ranked
WHERE rn = 1;
```

### Running totals, LAG and LEAD
```
SELECT id, ordered_at, total,
       SUM(total) OVER (ORDER BY ordered_at) AS running_total,
       total - LAG(total) OVER (ORDER BY ordered_at) AS change_from_previous,
       LEAD(ordered_at) OVER (ORDER BY ordered_at) AS next_order
FROM orders;
```

## Change data

### INSERT
```
INSERT INTO customers (id, name, country) VALUES (5, 'Barbara', 'US'), (6, 'Tim', 'UK');
INSERT INTO orders (customer_id, total, status, ordered_at)
SELECT id, 10, 'pending', '2026-04-01' FROM customers WHERE country = 'UK';
SELECT * FROM orders WHERE status = 'pending';
```

### UPDATE and DELETE
Run the WHERE as a SELECT first to see which rows will change.
```
UPDATE orders SET status = 'paid' WHERE status = 'pending' AND total < 20;
DELETE FROM orders WHERE status = 'refunded';
SELECT id, status FROM orders;
```

### Upsert
PostgreSQL and SQLite use ON CONFLICT; MySQL uses ON DUPLICATE KEY UPDATE.
```
INSERT INTO customers (id, name, country) VALUES (1, 'Ada Lovelace', 'UK')
ON CONFLICT (id) DO UPDATE SET name = excluded.name;
SELECT * FROM customers WHERE id = 1;
```

### RETURNING
PostgreSQL, SQLite and MariaDB.
```
UPDATE orders SET total = total * 0.9 WHERE status = 'paid' RETURNING id, total;
```

### Transactions
```
BEGIN;
UPDATE orders SET total = total - 10 WHERE id = 1;
UPDATE orders SET total = total + 10 WHERE id = 2;
COMMIT;   -- or ROLLBACK;
SELECT id, total FROM orders WHERE id IN (1, 2);
```

## Schema

### CREATE TABLE with constraints
```
CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price NUMERIC NOT NULL CHECK (price >= 0),
  category TEXT DEFAULT 'general',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO products (sku, name, price) VALUES ('A-1', 'Mug', 9.5);
SELECT * FROM products;
```

### ALTER, indexes and views
```
ALTER TABLE customers ADD COLUMN email TEXT;
CREATE INDEX idx_orders_customer ON orders (customer_id, ordered_at);
CREATE VIEW paid_orders AS SELECT * FROM orders WHERE status = 'paid';
SELECT COUNT(*) FROM paid_orders;
```

### Dates and strings
Date functions differ most between databases: SQLite date(), PostgreSQL date_trunc() and intervals, MySQL DATE_FORMAT().
```
SELECT substr(ordered_at, 1, 7) AS month, COUNT(*) AS orders
FROM orders
GROUP BY month;
SELECT upper(status) AS s, length(status) AS len, 'Order #' || id AS label, trim('  x ') AS t
FROM orders LIMIT 2;
```

## Window functions in depth

### Share of total and per-group totals
An aggregate with OVER keeps every row, unlike GROUP BY.
```
SELECT id, customer_id, total,
       SUM(total) OVER (PARTITION BY customer_id) AS customer_total,
       ROUND(100.0 * total / SUM(total) OVER (), 1) AS pct_of_all,
       COUNT(*) OVER (PARTITION BY customer_id) AS orders_by_customer
FROM orders
ORDER BY customer_id, id;
```

### RANK, DENSE_RANK, NTILE and PERCENT_RANK
```
SELECT id, total,
       RANK()         OVER (ORDER BY total DESC) AS rnk,        -- gaps after ties
       DENSE_RANK()   OVER (ORDER BY total DESC) AS dense,      -- no gaps
       NTILE(3)       OVER (ORDER BY total DESC) AS tercile,    -- split into 3 buckets
       ROUND(PERCENT_RANK() OVER (ORDER BY total), 2) AS pct_rank,
       ROUND(CUME_DIST() OVER (ORDER BY total), 2) AS cume
FROM orders;
```

### Frames: moving average and running max
ROWS counts rows; RANGE groups rows with equal ORDER BY values. The default frame with ORDER BY is RANGE UNBOUNDED PRECEDING to CURRENT ROW.
```
SELECT id, ordered_at, total,
       ROUND(AVG(total) OVER (ORDER BY ordered_at ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 2) AS moving_avg_3,
       MAX(total) OVER (ORDER BY ordered_at ROWS UNBOUNDED PRECEDING) AS running_max,
       SUM(total) OVER (ORDER BY ordered_at ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) AS centred_sum
FROM orders;
```

### FIRST_VALUE, LAST_VALUE and NTH_VALUE
LAST_VALUE needs a frame to the end of the partition, or it returns the current row.
```
SELECT customer_id, id, total,
       FIRST_VALUE(id) OVER w AS first_order,
       LAST_VALUE(id) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS last_order,
       NTH_VALUE(total, 2) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS second_total
FROM orders
WINDOW w AS (PARTITION BY customer_id ORDER BY ordered_at);
```

### Days between orders per customer
```
SELECT customer_id, id, ordered_at,
       julianday(ordered_at) - julianday(LAG(ordered_at) OVER (PARTITION BY customer_id ORDER BY ordered_at)) AS days_since_prev
FROM orders
ORDER BY customer_id, ordered_at;
```

### Filter on a window result
Window functions run after WHERE, so filter in an outer query (or QUALIFY in Snowflake, DuckDB, BigQuery, ClickHouse 24+).
```
WITH ranked AS (
  SELECT o.*, DENSE_RANK() OVER (ORDER BY total DESC) AS r FROM orders o
)
SELECT id, total, r FROM ranked WHERE r <= 3;
```

## CTE recipes

### Several CTEs in a chain
```
WITH paid AS (
  SELECT * FROM orders WHERE status = 'paid'
), per_customer AS (
  SELECT customer_id, COUNT(*) AS n, SUM(total) AS spent FROM paid GROUP BY customer_id
), avg_spend AS (
  SELECT AVG(spent) AS a FROM per_customer
)
SELECT c.name, p.n, p.spent, p.spent > a AS above_average
FROM per_customer p JOIN customers c ON c.id = p.customer_id CROSS JOIN avg_spend
ORDER BY p.spent DESC;
```

### Fill missing dates with a calendar
```
WITH RECURSIVE cal(d) AS (
  SELECT '2026-03-01' UNION ALL SELECT date(d, '+1 day') FROM cal WHERE d < '2026-03-05'
)
SELECT cal.d, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS revenue
FROM cal LEFT JOIN orders o ON o.ordered_at = cal.d
GROUP BY cal.d
ORDER BY cal.d;
```

### Walk a hierarchy (org chart, categories)
```
WITH RECURSIVE emp(id, name, manager_id) AS (
  VALUES (1, 'CEO', NULL), (2, 'CTO', 1), (3, 'Dev lead', 2), (4, 'Dev', 3), (5, 'CFO', 1)
), tree AS (
  SELECT id, name, 0 AS depth, name AS path FROM emp WHERE manager_id IS NULL
  UNION ALL
  SELECT e.id, e.name, t.depth + 1, t.path || ' > ' || e.name
  FROM emp e JOIN tree t ON e.manager_id = t.id
)
SELECT depth, path FROM tree ORDER BY path;
```

### Gaps and islands: consecutive runs
Rows in a run share the same value of (sequence - row number).
```
WITH logins(user_id, day) AS (
  VALUES (1, '2026-03-01'), (1, '2026-03-02'), (1, '2026-03-03'), (1, '2026-03-06'), (1, '2026-03-07'), (2, '2026-03-02')
), grouped AS (
  SELECT user_id, day,
         julianday(day) - ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day) AS grp
  FROM logins
)
SELECT user_id, MIN(day) AS streak_start, MAX(day) AS streak_end, COUNT(*) AS days
FROM grouped
GROUP BY user_id, grp
ORDER BY user_id, streak_start;
```

### Delete duplicates, keeping one row
```
INSERT INTO customers (id, name, country) VALUES (10, 'Ada', 'UK'), (11, 'Ada', 'UK');
DELETE FROM customers
WHERE id NOT IN (SELECT MIN(id) FROM customers GROUP BY name, country);
SELECT * FROM customers ORDER BY id;
```

### Pivot rows into columns
```
SELECT c.name,
       SUM(CASE WHEN substr(o.ordered_at, 1, 7) = '2026-01' THEN o.total ELSE 0 END) AS jan,
       SUM(CASE WHEN substr(o.ordered_at, 1, 7) = '2026-02' THEN o.total ELSE 0 END) AS feb,
       SUM(CASE WHEN substr(o.ordered_at, 1, 7) = '2026-03' THEN o.total ELSE 0 END) AS mar
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.name
ORDER BY c.name;
```

### Median and percentiles
PostgreSQL: percentile_cont(0.5) WITHIN GROUP (ORDER BY total). Portable version with window functions:
```
WITH s AS (
  SELECT total, ROW_NUMBER() OVER (ORDER BY total) AS rn, COUNT(*) OVER () AS n FROM orders
)
SELECT AVG(total) AS median FROM s WHERE rn IN ((n + 1) / 2, (n + 2) / 2);
```

## More joins and sets

### Self join and anti join
```
-- customers in the same country (pairs, each once)
SELECT a.name, b.name AS same_country_as, a.country
FROM customers a JOIN customers b ON a.country = b.country AND a.id < b.id;

-- customers with no paid order (NOT EXISTS is safe with NULLs; NOT IN is not)
SELECT name FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid');
```

### EXCEPT, INTERSECT and CROSS JOIN
```
SELECT name FROM customers
EXCEPT
SELECT c.name FROM customers c JOIN orders o ON o.customer_id = c.id;

SELECT c.name, s.status
FROM customers c CROSS JOIN (SELECT DISTINCT status FROM orders) s
WHERE c.id <= 2
ORDER BY c.name, s.status;
```

### Latest row per group
```
SELECT o.*
FROM orders o
WHERE o.ordered_at = (SELECT MAX(o2.ordered_at) FROM orders o2 WHERE o2.customer_id = o.customer_id);
```

## Aggregation recipes

### FILTER, string aggregation and ROLLUP-style totals
FILTER works in PostgreSQL and SQLite; group_concat is string_agg in PostgreSQL and GROUP_CONCAT in MySQL. The UNION ALL total row is what GROUP BY ROLLUP (status) gives in PostgreSQL (WITH ROLLUP in MySQL).
```
SELECT COUNT(*) FILTER (WHERE status = 'paid') AS paid,
       SUM(total) FILTER (WHERE status <> 'paid') AS not_paid_value,
       group_concat(id, ',') AS ids
FROM orders;

SELECT status, SUM(total) AS value FROM orders GROUP BY status
UNION ALL
SELECT 'TOTAL', SUM(total) FROM orders;
```

### Histogram buckets
```
SELECT (CAST(total AS INTEGER) / 50) * 50 AS bucket_from, COUNT(*) AS orders
FROM orders
GROUP BY bucket_from
ORDER BY bucket_from;
```

### Sorting with NULLs and custom order
NULLS FIRST and NULLS LAST work in PostgreSQL and SQLite 3.30+; MySQL sorts NULLs first ascending.
```
SELECT name, country FROM customers
ORDER BY CASE country WHEN 'UK' THEN 1 WHEN 'US' THEN 2 ELSE 3 END, name;

SELECT id, status FROM orders ORDER BY status DESC NULLS LAST;
```

## JSON

### Read JSON values
SQLite and MySQL use json_extract and ->>; PostgreSQL uses -> and ->> on jsonb (see the PostgreSQL sheet).
```
WITH events(id, payload) AS (
  VALUES (1, '{"type":"click","user":{"id":7,"plan":"pro"},"tags":["a","b"]}'),
         (2, '{"type":"view","user":{"id":8,"plan":"free"},"tags":[]}')
)
SELECT id,
       payload ->> '$.type' AS type,
       json_extract(payload, '$.user.id') AS user_id,
       payload ->> '$.user.plan' AS plan,
       json_array_length(payload, '$.tags') AS n_tags
FROM events
WHERE payload ->> '$.user.plan' = 'pro';
```

### Explode a JSON array into rows and build JSON
```
WITH events(id, payload) AS (
  VALUES (1, '{"tags":["red","sale"]}'), (2, '{"tags":["blue"]}')
)
SELECT e.id, t.value AS tag
FROM events e, json_each(e.payload, '$.tags') t;

SELECT json_object('name', name, 'country', country) AS obj FROM customers LIMIT 2;
SELECT customer_id, json_group_array(id) AS order_ids FROM orders GROUP BY customer_id;
```

## Indexes and query plans

### See the plan
SQLite: EXPLAIN QUERY PLAN. PostgreSQL: EXPLAIN (ANALYZE, BUFFERS). MySQL: EXPLAIN ANALYZE.
```
CREATE INDEX idx_orders_status_date ON orders (status, ordered_at);
EXPLAIN QUERY PLAN
SELECT id, total FROM orders WHERE status = 'paid' AND ordered_at >= '2026-02-01';
```

### Index rules of thumb
```sql norun
-- Composite index (a, b, c) serves WHERE a = ?, a = ? AND b = ?, and a = ? ORDER BY b,
-- but not WHERE b = ? alone (leftmost prefix rule).
-- Put equality columns first, then the range or sort column.
CREATE INDEX idx_orders_cust_date ON orders (customer_id, ordered_at);

-- Covering index: the query is answered from the index alone
CREATE INDEX idx_orders_cover ON orders (status, ordered_at) INCLUDE (total);   -- PostgreSQL, SQL Server

-- Partial index: index only the rows you query
CREATE INDEX idx_orders_pending ON orders (ordered_at) WHERE status = 'pending';

-- These stop an index being used:
WHERE lower(email) = ?          -- index the expression instead: CREATE INDEX ... (lower(email))
WHERE created_at::date = ?      -- use a range: created_at >= ? AND created_at < ? + 1 day
WHERE name LIKE '%son'          -- leading wildcard
WHERE id + 0 = 5                -- arithmetic on the column
```

### Keyset pagination
Faster than OFFSET on large tables: continue after the last row seen.
```
SELECT id, ordered_at, total FROM orders
WHERE (ordered_at, id) > ('2026-02-11', 2)
ORDER BY ordered_at, id
LIMIT 3;
```

## Transactions and locking

### Isolation levels and locks
```sql norun
BEGIN ISOLATION LEVEL REPEATABLE READ;           -- PostgreSQL; MySQL: SET TRANSACTION ISOLATION LEVEL ...
SELECT * FROM accounts WHERE id = 1 FOR UPDATE;  -- lock the row until COMMIT
SELECT * FROM jobs WHERE status = 'ready'
ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED;     -- job queue: workers skip each other's rows
UPDATE accounts SET balance = balance - 100 WHERE id = 1;
SAVEPOINT before_fee;
UPDATE accounts SET balance = balance - 1 WHERE id = 1;
ROLLBACK TO SAVEPOINT before_fee;
COMMIT;
-- READ COMMITTED (PostgreSQL default): sees rows committed before each statement
-- REPEATABLE READ (MySQL InnoDB default): one snapshot for the whole transaction
-- SERIALIZABLE: as if run one at a time; be ready to retry on serialization errors
```

### Optimistic locking with a version column
```
ALTER TABLE orders ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
UPDATE orders SET status = 'shipped', version = version + 1
WHERE id = 1 AND version = 1;          -- 0 rows changed means someone else updated it first
SELECT id, status, version FROM orders WHERE id = 1;
```

## Schema in depth

### Foreign keys with actions, generated columns and CHECK
```
PRAGMA foreign_keys = ON;   -- SQLite only; other databases always enforce
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price NUMERIC NOT NULL,
  line_total NUMERIC GENERATED ALWAYS AS (qty * unit_price) STORED,
  UNIQUE (order_id, id)
);
INSERT INTO order_items (order_id, qty, unit_price) VALUES (1, 3, 2.5), (1, 1, 10);
DELETE FROM orders WHERE id = 1;
SELECT COUNT(*) AS items_left FROM order_items;
```

### Data types across databases
```sql norun
-- integer key:  SERIAL / BIGINT GENERATED ALWAYS AS IDENTITY (PG), BIGINT AUTO_INCREMENT (MySQL), INTEGER PRIMARY KEY (SQLite)
-- money:        NUMERIC(12,2) / DECIMAL(12,2), never FLOAT
-- text:         TEXT or VARCHAR(n) (PG treats them the same); MySQL VARCHAR(n) for indexed columns
-- time:         TIMESTAMPTZ (PG), DATETIME(3) / TIMESTAMP (MySQL), TEXT in ISO 8601 (SQLite)
-- boolean:      BOOLEAN (PG), TINYINT(1) (MySQL), INTEGER 0/1 (SQLite)
-- uuid:         UUID (PG), BINARY(16) or CHAR(36) (MySQL)
-- json:         JSONB (PG), JSON (MySQL), TEXT with json functions (SQLite)
```

### Dates in SQLite
```
SELECT date('2026-03-14', '+1 month') AS next_month,
       date('2026-03-14', 'start of month', '+1 month', '-1 day') AS end_of_month,
       strftime('%Y-%W', '2026-03-14') AS year_week,
       strftime('%w', '2026-03-14') AS weekday_0_sun,
       CAST(julianday('2026-12-25') - julianday('2026-03-14') AS INTEGER) AS days_between,
       unixepoch('2026-03-14 09:30:00') AS epoch,
       datetime(1773480600, 'unixepoch') AS from_epoch;
```
