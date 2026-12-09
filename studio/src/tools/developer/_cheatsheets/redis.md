---
lang: redis
docs: Redis commands | https://redis.io/docs/latest/commands/
docs: Valkey commands | https://valkey.io/commands/
---
Redis 7+ and Valkey (same commands). Examples are for copying; Database Studio connects to Redis.

## Connect and keys

### redis-cli
```shell
redis-cli                                   # localhost:6379
redis-cli -h cache.example.com -p 6380 -a "$REDIS_PASSWORD" --tls
redis-cli -u redis://user:pass@host:6379/0
redis-cli --scan --pattern 'session:*' | head
redis-cli --bigkeys                         # largest keys per type
redis-cli --latency
```

### Keys and expiry
```
SET user:42:name "Ada"
GET user:42:name
EXISTS user:42:name
DEL user:42:name
EXPIRE session:abc 3600          # seconds
TTL session:abc                  # -1 no expiry, -2 missing
PERSIST session:abc
TYPE user:42
RENAME old new
SCAN 0 MATCH user:* COUNT 100    # iterate; never KEYS * in production
```

## Data types

### Strings and counters
```
SET token abc EX 600 NX          # only if missing, expires in 10 min (a lock)
SET config '{"theme":"dark"}' KEEPTTL
GETEX token EX 900               # read and extend
INCR page:views
INCRBY cart:42:items 3
DECR stock:A-1
MSET a 1 b 2
MGET a b
APPEND log "line\n"
```

### Hashes (objects)
```
HSET user:42 name "Ada" email "ada@example.com" plan pro
HGET user:42 email
HGETALL user:42
HINCRBY user:42 logins 1
HDEL user:42 plan
HEXISTS user:42 email
```

### Lists (queues)
```
LPUSH jobs "job1"                # add to the left
RPUSH jobs "job2"
LPOP jobs
BRPOP jobs 5                     # wait up to 5 s for an item
LRANGE jobs 0 -1                 # whole list
LTRIM recent 0 99                # keep the newest 100
LLEN jobs
```

### Sets
```
SADD tags:post:1 redis db cache
SMEMBERS tags:post:1
SISMEMBER tags:post:1 redis
SINTER tags:post:1 tags:post:2
SUNION a b
SCARD tags:post:1
```

### Sorted sets (leaderboards)
```
ZADD leaderboard 1500 ada 1200 lin
ZINCRBY leaderboard 50 lin
ZREVRANGE leaderboard 0 9 WITHSCORES      # top 10 (ZRANGE ... REV in Redis 6.2+)
ZRANK leaderboard ada
ZSCORE leaderboard ada
ZRANGEBYSCORE leaderboard 1000 +inf
ZREMRANGEBYSCORE events -inf 1767225600   # drop old entries
```

### Streams
```
XADD orders * id 42 total 19.99
XRANGE orders - + COUNT 10
XGROUP CREATE orders workers $ MKSTREAM
XREADGROUP GROUP workers w1 COUNT 10 BLOCK 5000 STREAMS orders >
XACK orders workers 1767225600000-0
XLEN orders
```

## Patterns

### Cache aside
```
GET product:7                         # miss: nil
SET product:7 '{"name":"Mug"}' EX 300 # store after reading the database
```

### Rate limit (fixed window)
```
INCR rate:ip:203.0.113.5:202603141530
EXPIRE rate:ip:203.0.113.5:202603141530 60 NX
```

### Transactions and Lua
```
MULTI
DECRBY stock:A-1 1
RPUSH orders:new 42
EXEC
EVAL "return redis.call('SET', KEYS[1], ARGV[1], 'NX', 'EX', 30)" 1 lock:job job-7
```

### Pub/sub
```
SUBSCRIBE news
PUBLISH news "hello"
PSUBSCRIBE news.*
```

## Admin

### Server information
```
INFO memory
INFO keyspace
DBSIZE
SELECT 1                     # database 1 (0-15)
CLIENT LIST
SLOWLOG GET 10
MEMORY USAGE user:42
CONFIG GET maxmemory-policy
CONFIG SET maxmemory-policy allkeys-lru
```

### Dangerous commands
Delete everything: only on purpose, never in production.
```
FLUSHDB          # current database
FLUSHALL         # every database
KEYS *           # blocks the server on big data sets: use SCAN
```
