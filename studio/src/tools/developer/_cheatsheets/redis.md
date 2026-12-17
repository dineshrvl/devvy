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

## More data types

### Hash field expiry, bitmaps and HyperLogLog
```
HEXPIRE user:42 3600 FIELDS 1 otp          # expire one hash field (Redis 7.4+)
SETBIT active:2026-03-14 42 1              # user 42 was active that day
GETBIT active:2026-03-14 42
BITCOUNT active:2026-03-14                 # daily active users
BITOP AND active:both active:2026-03-14 active:2026-03-15
PFADD visitors:2026-03-14 ip1 ip2 ip3      # approximate unique count, 12 KB per key
PFCOUNT visitors:2026-03-14
PFMERGE visitors:week visitors:2026-03-14 visitors:2026-03-15
```

### Geospatial
```
GEOADD stores -0.1276 51.5072 london 2.3522 48.8566 paris
GEODIST stores london paris km
GEOSEARCH stores FROMLONLAT -0.12 51.5 BYRADIUS 50 km ASC WITHDIST COUNT 5
GEOPOS stores london
```

### JSON (Redis Stack / Redis 8)
```
JSON.SET user:42 $ '{"name":"Ada","tags":["admin"],"address":{"city":"London"}}'
JSON.GET user:42 $.address.city
JSON.ARRAPPEND user:42 $.tags '"beta"'
JSON.NUMINCRBY user:42 $.logins 1
```

## Streams in depth

### Consumer groups: pending and retry
```
XADD orders MAXLEN ~ 100000 * id 43 total 5     # cap the stream length (approximately)
XGROUP CREATE orders billing 0 MKSTREAM          # read from the beginning (use $ for new only)
XREADGROUP GROUP billing w1 COUNT 10 BLOCK 5000 STREAMS orders >
XPENDING orders billing                         # summary of unacknowledged messages
XPENDING orders billing - + 10 w1               # details for one consumer
XAUTOCLAIM orders billing w2 60000 0-0 COUNT 10 # take over messages idle for 60 s
XINFO GROUPS orders
XINFO CONSUMERS orders billing
XTRIM orders MINID 1767225600000-0              # drop entries older than an id (a time)
XDEL orders 1767225600000-0
```

## Patterns in depth

### Distributed lock with a safe release
Set with a unique token and expiry; release only if the token is still yours.
```
SET lock:report "a1b2c3" NX PX 30000      # nil means someone else holds it
EVAL "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end" 1 lock:report a1b2c3
# a lock with expiry can still be lost if the work takes longer: extend it, or fence writes with a token
```

### Sliding window rate limit with a sorted set
```
MULTI
ZREMRANGEBYSCORE rl:user:42 0 1773480540000     # drop entries older than now - 60 s (ms)
ZADD rl:user:42 1773480600000 1773480600000-r1  # this request (unique member)
ZCARD rl:user:42                                # requests in the last minute
PEXPIRE rl:user:42 60000
EXEC
# allow the request if ZCARD <= limit
```

### Idempotency keys and deduplication
```
SET idem:payment:7f3e "processing" NX EX 86400  # nil: a request with this key was already seen
SET idem:payment:7f3e '{"status":201,"body":"..."}' XX KEEPTTL   # store the response to replay
SADD seen:events evt-123                        # 1 = new, 0 = duplicate
```

### Counters per time bucket and top-N
```
HINCRBY stats:2026-03-14 page:/home 1          # one hash per day
ZINCRBY trending:2026-03-14 1 "post:99"
ZRANGE trending:2026-03-14 0 9 REV WITHSCORES
ZUNIONSTORE trending:week 7 trending:2026-03-08 trending:2026-03-09 trending:2026-03-10 trending:2026-03-11 trending:2026-03-12 trending:2026-03-13 trending:2026-03-14
EXPIRE trending:2026-03-14 691200
```

### Queue with reliable hand-off
```
LMOVE jobs jobs:processing LEFT RIGHT            # move atomically so a crash does not lose the job
BLMOVE jobs jobs:processing LEFT RIGHT 5         # blocking version
LREM jobs:processing 1 "job-7"                   # done: remove it
# a reaper moves old items from jobs:processing back to jobs
```

### Cache stampede protection
```
GET product:7                                    # miss
SET lock:product:7 1 NX EX 10                    # only one caller rebuilds
SET product:7 '{"name":"Mug"}' EX 330            # add random jitter to TTLs so keys do not expire together
DEL lock:product:7
```

### Key naming
```
# object-type:id:field, with colons
user:42  user:42:sessions  order:2026:03:14:count  cache:v2:product:7
# put a version in cache keys so a deploy can switch to fresh keys
# in Redis Cluster, {braces} pick the hash slot: keys for one user land on one node
cart:{42}:items  cart:{42}:total                 # MULTI and Lua can use both
```

### Pipelining and Lua functions
```
redis-cli --pipe < commands.txt                  # bulk load
FUNCTION LOAD "#!lua name=lib\nredis.register_function('incr_cap', function(keys, args) local v = redis.call('INCR', keys[1]) if v > tonumber(args[1]) then redis.call('DECR', keys[1]) return -1 end return v end)"
FCALL incr_cap 1 seats:event:9 100               # returns -1 when full
SCRIPT LOAD "return 1"                           # then EVALSHA <sha> 0
```

## Clients

### Python (redis-py)
```python
import redis
r = redis.Redis.from_url("redis://localhost:6379/0", decode_responses=True)
r.set("greeting", "hi", ex=60)
print(r.get("greeting"), r.incr("hits"))
with r.pipeline() as p:                       # one round trip, MULTI/EXEC by default
    p.incr("a").expire("a", 60).execute()
for key in r.scan_iter("session:*", count=500):
    r.delete(key)
```

### Node.js (node-redis)
```javascript
import { createClient } from 'redis';
const client = await createClient({ url: process.env.REDIS_URL }).on('error', console.error).connect();
await client.set('greeting', 'hi', { EX: 60, NX: true });
const v = await client.get('greeting');
await client.hSet('user:42', { name: 'Ada', plan: 'pro' });
const [a, b] = await client.multi().incr('x').get('x').exec();
await client.quit();
```

### Java (Spring Data Redis)
```java
@Autowired StringRedisTemplate redis;
redis.opsForValue().set("greeting", "hi", Duration.ofMinutes(1));
Boolean locked = redis.opsForValue().setIfAbsent("lock:job", token, Duration.ofSeconds(30));
redis.opsForHash().put("user:42", "plan", "pro");
redis.opsForZSet().incrementScore("leaderboard", "ada", 50);
// application.yml: spring.data.redis.host / port / password; @EnableCaching + @Cacheable("products")
```

## Operations

### Memory and eviction
```
INFO memory                       # used_memory_human, maxmemory, mem_fragmentation_ratio
CONFIG SET maxmemory 2gb
CONFIG SET maxmemory-policy allkeys-lru   # cache: evict any key; volatile-lru: only keys with a TTL
                                          # noeviction (default): writes fail when full
MEMORY DOCTOR
redis-cli --memkeys                       # biggest keys by memory
OBJECT ENCODING user:42                   # listpack (compact) or hashtable
```

### Persistence, replication and cluster
```
CONFIG GET save                   # RDB snapshot rules
CONFIG SET appendonly yes         # AOF: log every write (appendfsync everysec)
BGSAVE
LASTSAVE
INFO replication                  # role, connected replicas, offset lag
REPLICAOF host 6379               # make this a replica (REPLICAOF NO ONE to promote)
CLUSTER INFO
CLUSTER NODES
CLUSTER KEYSLOT user:42
redis-cli -c -h node1             # -c follows MOVED redirects in a cluster
```

### Debugging live traffic
```
MONITOR                           # every command, very expensive: seconds only, never on busy production
SLOWLOG GET 10                    # commands slower than slowlog-log-slower-than (microseconds)
LATENCY DOCTOR
CLIENT LIST
CLIENT KILL ID 1234
CONFIG SET notify-keyspace-events Ex      # publish expiry events on __keyevent@0__:expired
```
