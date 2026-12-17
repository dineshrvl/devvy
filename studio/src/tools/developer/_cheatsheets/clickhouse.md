---
lang: sql
docs: ClickHouse documentation | https://clickhouse.com/docs
docs: SQL reference | https://clickhouse.com/docs/sql-reference
docs: MergeTree engine | https://clickhouse.com/docs/engines/table-engines/mergetree-family/mergetree
docs: Aggregate function combinators | https://clickhouse.com/docs/sql-reference/aggregate-functions/combinators
---
ClickHouse is a column store for analytics: fast scans and aggregates over billions of rows, slow single-row updates. Design tables around how you filter (ORDER BY) and how you delete old data (PARTITION BY). Examples are ClickHouse SQL (copy only; they do not run in SQLite). Statements that drop or rewrite data are marked.

## clickhouse-client

### Connect and run
```shell
clickhouse-client --host ch01 --port 9000 --user analyst --password    # asks for the password
clickhouse-client --host ch.example.com --port 9440 --secure           # TLS
clickhouse-client -q "SELECT version()"
clickhouse-client --database shop --multiquery < migrate.sql
clickhouse client                                                      # same, the single binary form
clickhouse local -q "SELECT count() FROM file('events.parquet')"       # query files with no server
```

### Output formats and export
```shell
clickhouse-client -q "SELECT * FROM flights LIMIT 5 FORMAT PrettyCompact"
clickhouse-client -q "SELECT * FROM flights FORMAT CSVWithNames" > flights.csv
clickhouse-client -q "SELECT * FROM flights FORMAT JSONEachRow" > flights.jsonl
clickhouse-client -q "INSERT INTO flights FORMAT CSVWithNames" < flights.csv
clickhouse-client -q "SELECT * FROM flights FORMAT Parquet" > flights.parquet
```

### HTTP interface (port 8123)
```shell
curl 'http://ch01:8123/?query=SELECT%201'
echo 'SELECT count() FROM shop.events FORMAT JSON' | curl -s 'http://ch01:8123/' -u analyst:$CH_PASS --data-binary @-
curl -s 'http://ch01:8123/ping'
```

### In the client
```
SHOW DATABASES;
USE shop;
SHOW TABLES LIKE '%flight%';
DESCRIBE TABLE events;
SHOW CREATE TABLE events;
EXISTS TABLE events;
SET max_execution_time = 60;           -- for this session
```

## Tables and engines

### MergeTree table
ORDER BY is the primary key: put the columns you filter on most first, low cardinality before high. PARTITION BY should be coarse (usually month or day), never per-row values.
```
CREATE TABLE shop.events
(
    ts          DateTime64(3, 'UTC'),
    tail        LowCardinality(String),
    beam_id     UInt32,
    metric      LowCardinality(String),
    value       Float64,
    tags        Map(String, String),
    inserted_at DateTime DEFAULT now()
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (tail, metric, ts)
TTL toDateTime(ts) + INTERVAL 180 DAY DELETE
SETTINGS index_granularity = 8192;
```

### Engines in the MergeTree family
Replacing and Collapsing only merge eventually: use FINAL or GROUP BY when reading if duplicates matter.
```
ENGINE = MergeTree                                   -- plain append-only
ENGINE = ReplacingMergeTree(version)                 -- keep the latest row per ORDER BY key
ENGINE = ReplacingMergeTree(version, is_deleted)     -- also drop rows marked deleted
ENGINE = SummingMergeTree                            -- add up numeric columns per key
ENGINE = AggregatingMergeTree                        -- store -State values (see materialized views)
ENGINE = CollapsingMergeTree(sign)                   -- cancel rows with sign = -1
ENGINE = ReplicatedMergeTree('/clickhouse/tables/{shard}/events', '{replica}')   -- self-managed clusters
```

### Data types worth knowing
```
UInt8..UInt256, Int8..Int256, Float32, Float64, Decimal(18, 4)
String, FixedString(16), LowCardinality(String)        -- LowCardinality for < ~10k distinct values
DateTime, DateTime('UTC'), DateTime64(3), Date, Date32
UUID, IPv4, IPv6, Enum8('up' = 1, 'down' = 2)
Nullable(Float64)                                        -- costs space and speed; prefer defaults
Array(String), Map(String, UInt64), Tuple(lat Float64, lon Float64)
JSON                                                     -- the new JSON type (production-ready since 25.3)
```

### Change tables
ALTER ... UPDATE and DELETE are mutations: they rewrite whole data parts in the background. Use them rarely.
```
ALTER TABLE events ADD COLUMN region LowCardinality(String) DEFAULT '' AFTER tail;
ALTER TABLE events MODIFY COLUMN value Float32;               -- rewrites the column
ALTER TABLE events MODIFY TTL toDateTime(ts) + INTERVAL 90 DAY;
ALTER TABLE events DROP COLUMN region;                        -- data is gone
ALTER TABLE events UPDATE value = 0 WHERE value < 0;          -- mutation (heavy)
DELETE FROM events WHERE tail = 'TEST01';                     -- lightweight delete (marks rows)
RENAME TABLE events_new TO events;
EXCHANGE TABLES events AND events_new;                       -- atomic swap
```

### Partitions
Dropping a partition is the cheap way to delete old data, and it is instant and permanent.
```
SELECT partition, count() AS parts, sum(rows) AS rows, formatReadableSize(sum(bytes_on_disk)) AS size
FROM system.parts WHERE table = 'events' AND active GROUP BY partition ORDER BY partition;
ALTER TABLE events DROP PARTITION 202501;                     -- permanent
ALTER TABLE events DETACH PARTITION 202501;                   -- move aside (ATTACH brings it back)
ALTER TABLE events_new ATTACH PARTITION 202503 FROM events;   -- copy a partition between tables
OPTIMIZE TABLE events PARTITION 202503 FINAL;                 -- force a merge (heavy, I/O)
```

### Skipping indexes and projections
Help queries that do not filter on the ORDER BY prefix.
```
ALTER TABLE events ADD INDEX idx_beam beam_id TYPE minmax GRANULARITY 4;
ALTER TABLE events ADD INDEX idx_tag mapValues(tags) TYPE bloom_filter GRANULARITY 4;
ALTER TABLE events MATERIALIZE INDEX idx_beam;                -- build it for existing data
ALTER TABLE events ADD PROJECTION by_beam (SELECT * ORDER BY beam_id, ts);
ALTER TABLE events MATERIALIZE PROJECTION by_beam;
```

## Querying

### Time bucketing
```
SELECT toStartOfFiveMinutes(ts) AS t, tail, avg(value) AS avg_mbps
FROM events
WHERE metric = 'throughput' AND ts >= now() - INTERVAL 1 DAY
GROUP BY t, tail
ORDER BY t
WITH FILL STEP INTERVAL 5 MINUTE;                 -- add the empty buckets

SELECT toStartOfInterval(ts, INTERVAL 15 MINUTE) AS t, count() FROM events GROUP BY t ORDER BY t;
SELECT toDate(ts) AS day, toHour(ts) AS hour, toDayOfWeek(ts) AS dow FROM events LIMIT 1;
SELECT toTimeZone(ts, 'Asia/Kolkata') FROM events LIMIT 1;
```

### Useful aggregates
uniq is approximate and fast; uniqExact is exact and uses more memory.
```
SELECT
    count(),
    uniq(tail), uniqExact(tail),
    quantile(0.95)(value), quantiles(0.5, 0.9, 0.99)(value),
    argMax(value, ts) AS latest_value,          -- value at the latest ts
    any(beam_id), anyLast(beam_id),
    topK(5)(tail),
    groupArray(10)(value),                      -- first 10 values as an array
    groupUniqArray(metric)
FROM events WHERE ts >= today();
```

### -If, -Array, -Merge and -State combinators
Add a suffix to any aggregate to change what it does.
```
SELECT
    countIf(value = 0)                    AS zeros,
    avgIf(value, metric = 'latency')      AS avg_latency,
    sumIf(value, tail LIKE 'N%')          AS n_total,
    uniqIf(tail, value > 100)             AS busy_tails,
    sumArray([1, 2, 3])                   AS from_array,
    avgOrNull(value)                      AS null_when_empty
FROM events
WHERE ts >= today();
```

### Arrays
```
SELECT arrayJoin(['a', 'b', 'c']) AS x;                       -- one row per element
SELECT tail, groupArray(beam_id) AS beams FROM events GROUP BY tail;
SELECT arrayMap(x -> x * 2, [1, 2, 3]), arrayFilter(x -> x > 1, [1, 2, 3]);
SELECT has([1, 2, 3], 2), length([1, 2]), arraySort([3, 1, 2]), arrayDistinct([1, 1, 2]);
SELECT arrayStringConcat(['a', 'b'], ','), splitByChar(',', 'a,b,c');
SELECT tail, b FROM events ARRAY JOIN [beam_id, beam_id + 1] AS b LIMIT 3;
```

### Maps, JSON strings and strings
```
SELECT tags['gateway'], mapKeys(tags), mapContains(tags, 'sat') FROM events LIMIT 5;
SELECT JSONExtractString(payload, 'flight'), JSONExtractInt(payload, 'alt') FROM raw LIMIT 5;
SELECT simpleJSONExtractString(payload, 'flight') FROM raw LIMIT 5;      -- faster, simpler JSON
SELECT lower(tail), replaceRegexpAll(tail, '[^A-Z0-9]', ''), extract(msg, 'code=(\\d+)') FROM t;
SELECT multiSearchAny(msg, ['timeout', 'refused']) FROM logs;
SELECT formatReadableSize(1234567890), formatReadableQuantity(1234567);
```

### Joins and dictionaries
Put the smaller table on the right of a JOIN (it is loaded into memory). For lookups by id, a dictionary is faster.
```
SELECT e.tail, a.airline, count()
FROM events AS e
INNER JOIN aircraft AS a ON a.tail = e.tail
WHERE e.ts >= today()
GROUP BY e.tail, a.airline;

CREATE DICTIONARY aircraft_dict (tail String, airline String)
PRIMARY KEY tail
SOURCE(CLICKHOUSE(TABLE 'aircraft'))
LIFETIME(MIN 300 MAX 600)
LAYOUT(COMPLEX_KEY_HASHED());

SELECT dictGet('aircraft_dict', 'airline', tail) AS airline, count() FROM events GROUP BY airline;
```

### Dedupe when reading
```
SELECT * FROM flights FINAL WHERE tail = 'N123';            -- merge on read (slower)
SELECT tail, argMax(status, version) AS status FROM flights GROUP BY tail;
SELECT * FROM events ORDER BY ts DESC LIMIT 1 BY tail;      -- latest row per tail
```

## Materialized views

### Roll up on insert
A materialized view is an insert trigger: it sees only newly inserted blocks, never existing data. Backfill with INSERT ... SELECT.
```
CREATE TABLE events_hourly
(
    hour   DateTime,
    tail   LowCardinality(String),
    metric LowCardinality(String),
    avg_v  AggregateFunction(avg, Float64),
    p95_v  AggregateFunction(quantile(0.95), Float64),
    n      SimpleAggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
ORDER BY (tail, metric, hour);

CREATE MATERIALIZED VIEW events_hourly_mv TO events_hourly AS
SELECT toStartOfHour(ts) AS hour, tail, metric,
       avgState(value) AS avg_v, quantileState(0.95)(value) AS p95_v, count() AS n
FROM events
GROUP BY hour, tail, metric;
```

### Read the rollup
-State stores partial results; -Merge finishes them. Always GROUP BY again when reading.
```
SELECT hour, tail, avgMerge(avg_v) AS avg_value, quantileMerge(0.95)(p95_v) AS p95, sum(n) AS samples
FROM events_hourly
WHERE hour >= now() - INTERVAL 7 DAY
GROUP BY hour, tail
ORDER BY hour;
```

### Backfill and refreshable views
```
INSERT INTO events_hourly
SELECT toStartOfHour(ts), tail, metric, avgState(value), quantileState(0.95)(value), count()
FROM events WHERE ts < '2026-03-14 00:00:00' GROUP BY 1, 2, 3;

CREATE MATERIALIZED VIEW top_tails_mv REFRESH EVERY 10 MINUTE
ENGINE = MergeTree ORDER BY tail AS
SELECT tail, count() AS n FROM events WHERE ts >= now() - INTERVAL 1 DAY GROUP BY tail;
```

## Debugging slow queries

### Explain a query
```
EXPLAIN indexes = 1 SELECT count() FROM events WHERE tail = 'N123' AND ts >= today();   -- parts and granules read
EXPLAIN PIPELINE SELECT ...;
EXPLAIN SYNTAX SELECT ...;                     -- the query after rewriting
SELECT ... SETTINGS send_logs_level = 'trace'; -- in clickhouse-client: shows rows read per step
```

### Find slow and heavy queries (system.query_log)
```
SELECT event_time, query_duration_ms, read_rows, formatReadableSize(read_bytes) AS read,
       formatReadableSize(memory_usage) AS mem, user, substring(query, 1, 120) AS q
FROM system.query_log
WHERE type = 'QueryFinish' AND event_date = today()
ORDER BY query_duration_ms DESC
LIMIT 20;

SELECT normalizedQueryHash(query) AS h, any(query), count(), avg(query_duration_ms), sum(read_rows)
FROM system.query_log WHERE type = 'QueryFinish' AND event_time > now() - INTERVAL 1 HOUR
GROUP BY h ORDER BY sum(query_duration_ms) DESC LIMIT 10;

SELECT event_time, exception FROM system.query_log WHERE type = 'ExceptionWhileProcessing' ORDER BY event_time DESC LIMIT 10;
```

### Running queries and kill
KILL QUERY stops a running query for every user who sees it fail.
```
SELECT query_id, user, elapsed, formatReadableSize(memory_usage), substring(query, 1, 100)
FROM system.processes ORDER BY elapsed DESC;
KILL QUERY WHERE query_id = 'abc-123';
KILL QUERY WHERE user = 'report' AND elapsed > 300;
SELECT * FROM system.mutations WHERE NOT is_done;    -- stuck ALTER UPDATE / DELETE
KILL MUTATION WHERE mutation_id = 'mutation_42.txt';
```

### Table sizes and compression
```
SELECT table, formatReadableSize(sum(data_compressed_bytes)) AS compressed,
       formatReadableSize(sum(data_uncompressed_bytes)) AS raw,
       round(sum(data_uncompressed_bytes) / sum(data_compressed_bytes), 1) AS ratio,
       sum(rows) AS rows, count() AS parts
FROM system.parts WHERE active AND database = 'shop'
GROUP BY table ORDER BY sum(data_compressed_bytes) DESC;

SELECT name, formatReadableSize(data_compressed_bytes) AS size, compression_codec
FROM system.columns WHERE database = 'shop' AND table = 'events' ORDER BY data_compressed_bytes DESC;
```

### Health checks
"Too many parts" means inserts are too small or too frequent: batch them (thousands of rows per insert) or use async_insert.
```
SELECT database, table, count() FROM system.parts WHERE active GROUP BY database, table ORDER BY 3 DESC LIMIT 10;
SELECT * FROM system.merges;
SELECT * FROM system.replicas WHERE is_readonly OR absolute_delay > 60;
SELECT metric, value FROM system.metrics WHERE metric LIKE '%Query%';
SELECT * FROM system.errors ORDER BY last_error_time DESC LIMIT 10;
SELECT name, value, changed FROM system.settings WHERE changed;
```

### Settings for big queries
```
SELECT ... SETTINGS max_threads = 8, max_memory_usage = 20000000000;
SET max_bytes_before_external_group_by = 10000000000;    -- spill GROUP BY to disk
SET async_insert = 1, wait_for_async_insert = 1;          -- server-side batching of small inserts
SET max_execution_time = 120;
```
