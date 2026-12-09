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
