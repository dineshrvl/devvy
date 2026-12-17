---
lang: shell
docs: Apache Kafka documentation | https://kafka.apache.org/documentation/
docs: Kafka operations | https://kafka.apache.org/documentation/#operations
docs: kcat (kafkacat) | https://github.com/edenhill/kcat
docs: Confluent configuration reference | https://docs.confluent.io/platform/current/installation/configuration/index.html
---
Apache Kafka 3.9 and 4.x (KRaft mode, no ZooKeeper; 4.0 removed ZooKeeper entirely). The tools are in Kafka's bin/ folder as kafka-*.sh (Confluent packages drop the .sh). Every tool takes --bootstrap-server; add --command-config client.properties for TLS or SASL clusters. Commands that delete data or move offsets are marked.

## Connecting

### Bootstrap and client config
Pass the same file to every tool with --command-config (consumer and producer tools use --consumer.config / --producer.config).
```ini
# client.properties
bootstrap.servers=broker1:9092,broker2:9092
security.protocol=SASL_SSL
sasl.mechanism=SCRAM-SHA-512
sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="app" password="secret";
ssl.truststore.location=/etc/kafka/truststore.jks
ssl.truststore.password=changeit
```

### Run the tools from Docker
No local install needed; the official image is apache/kafka.
```
docker run --rm -it --network host apache/kafka:4.1.0 \
  /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list
docker exec -it kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list
```

### Cluster information
```
kafka-broker-api-versions.sh --bootstrap-server localhost:9092 | head
kafka-metadata-quorum.sh --bootstrap-server localhost:9092 describe --status    # KRaft controllers
kafka-cluster.sh cluster-id --bootstrap-server localhost:9092
kafka-log-dirs.sh --bootstrap-server localhost:9092 --describe --topic-list telemetry   # size on disk per partition
```

## Topics

### List and describe
```
kafka-topics.sh --bootstrap-server localhost:9092 --list
kafka-topics.sh --bootstrap-server localhost:9092 --describe --topic telemetry
kafka-topics.sh --bootstrap-server localhost:9092 --describe --under-replicated-partitions
kafka-topics.sh --bootstrap-server localhost:9092 --describe --unavailable-partitions
kafka-topics.sh --bootstrap-server localhost:9092 --describe --at-min-isr-partitions
```

### Create
Partitions set the maximum parallelism of a consumer group; replication factor 3 with min.insync.replicas=2 is the usual production choice.
```
kafka-topics.sh --bootstrap-server localhost:9092 --create --topic telemetry \
  --partitions 12 --replication-factor 3 \
  --config retention.ms=604800000 --config min.insync.replicas=2
kafka-topics.sh --bootstrap-server localhost:9092 --create --if-not-exists --topic events --partitions 6
```

### Change and delete
Partitions can only be added, never removed, and adding them changes which partition a key goes to.
```
kafka-topics.sh --bootstrap-server localhost:9092 --alter --topic telemetry --partitions 24
kafka-topics.sh --bootstrap-server localhost:9092 --delete --topic old-topic      # deletes all its data
```

### Topic configs
```
kafka-configs.sh --bootstrap-server localhost:9092 --entity-type topics --entity-name telemetry --describe
kafka-configs.sh --bootstrap-server localhost:9092 --entity-type topics --entity-name telemetry \
  --alter --add-config retention.ms=86400000,max.message.bytes=2097152
kafka-configs.sh --bootstrap-server localhost:9092 --entity-type topics --entity-name telemetry \
  --alter --delete-config retention.ms              # back to the broker default
```

### Useful topic settings
```ini
# how long to keep data (ms); -1 keeps forever
retention.ms=604800000
# or a size cap per partition
retention.bytes=10737418240
# delete old segments, or compact to keep the last value per key
cleanup.policy=delete
cleanup.policy=compact
# writes with acks=all need this many replicas in sync
min.insync.replicas=2
# largest record batch accepted (default about 1 MB)
max.message.bytes=1048588
# producer = keep whatever the producer used
compression.type=producer
```

## Producing and consuming

### Console producer
```
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic events
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic events \
  --property parse.key=true --property key.separator=:          # type key:value
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic events < events.jsonl
```

### Console consumer
Without a group, the console consumer reads without committing offsets.
```
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic events               # new messages only
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic events --from-beginning --max-messages 10
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic events --from-beginning \
  --property print.key=true --property print.timestamp=true --property print.partition=true --property print.offset=true
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic events --partition 3 --offset 1500
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic events --group debug-cli   # joins a group and commits
```

### kcat (kafkacat)
A fast single-binary client: brew install kcat, apt install kafkacat, or the edenhill/kcat image.
```
kcat -b localhost:9092 -L                                  # brokers, topics, partitions, leaders
kcat -b localhost:9092 -t events -C -o beginning -e        # consume everything, then exit
kcat -b localhost:9092 -t events -C -o -10 -e              # last 10 per partition
kcat -b localhost:9092 -t events -C -c 5 -f '%p %o %k %s\n'   # partition offset key value
kcat -b localhost:9092 -t events -C -o s@1773480000000 -e  # from a timestamp (ms)
echo '{"id":1}' | kcat -b localhost:9092 -t events -P -k flight-42
kcat -b localhost:9092 -t events -C -J -e | jq .           # JSON envelope with headers
```

### Read a time window or a key
```
kcat -b localhost:9092 -t events -C -o s@1773480000000 -o e@1773483600000 -e > hour.txt
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic events --from-beginning \
  --property print.key=true --timeout-ms 10000 | grep '^flight-42'
```

## Consumer groups and offsets

### List and describe groups
LAG is how far each partition's committed offset is behind the end of the log.
```
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --list
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group ingest
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group ingest --members --verbose
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group ingest --state
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --all-groups | awk '$6 > 10000'   # big lag
```

### Reset offsets
Stop every consumer in the group first (the group must be empty). --dry-run is the default; --execute applies it and skips or replays data.
```
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group ingest --topic events \
  --reset-offsets --to-earliest --dry-run
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group ingest --topic events \
  --reset-offsets --to-latest --execute                     # skip everything unread
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group ingest --topic events \
  --reset-offsets --to-datetime 2026-03-14T09:00:00.000 --execute    # replay from a time (UTC)
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group ingest --topic events:0,1 \
  --reset-offsets --shift-by -500 --execute                 # back 500 on partitions 0 and 1
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group ingest --all-topics \
  --reset-offsets --to-offset 1200 --execute
```

### Delete a group or its offsets
```
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --delete --group old-group          # group must be empty
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --delete-offsets --group ingest --topic events
```

### End offsets of a topic
```
kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic events                  # latest
kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic events --time -2         # earliest
kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic events --time 1773480000000   # at a time
```

### Delete records before an offset
Permanently deletes data from the start of the partition up to the offset.
```
cat > delete.json <<'JSON'
{"partitions": [{"topic": "events", "partition": 0, "offset": 5000}], "version": 1}
JSON
kafka-delete-records.sh --bootstrap-server localhost:9092 --offset-json-file delete.json
```

## Client configuration

### Producer settings that matter
```ini
# wait for all in-sync replicas: durable
acks=all
# no duplicates on retry (default true since Kafka 3.0)
enable.idempotence=true
# batch for throughput: wait up to 20 ms, up to 64 KB per batch
linger.ms=20
batch.size=65536
compression.type=lz4
# give up on a send after 2 minutes total
delivery.timeout.ms=120000
```

### Consumer settings that matter
```ini
group.id=ingest
# where to start when the group has no offset: earliest or latest
auto.offset.reset=earliest
# commit yourself after processing, for at-least-once
enable.auto.commit=false
max.poll.records=500
# more than this between poll() calls and the consumer is kicked out (rebalance)
max.poll.interval.ms=300000
session.timeout.ms=45000
# fewer stop-the-world rebalances
partition.assignment.strategy=org.apache.kafka.clients.consumer.CooperativeStickyAssignor
# skip records of aborted transactions
isolation.level=read_committed
```

### Spring Boot (spring-kafka)
```yaml
spring:
  kafka:
    bootstrap-servers: broker1:9092,broker2:9092
    consumer:
      group-id: ingest
      auto-offset-reset: earliest
      enable-auto-commit: false
      key-deserializer: org.apache.kafka.common.serialization.StringDeserializer
      value-deserializer: org.springframework.kafka.support.serializer.JsonDeserializer
      properties:
        spring.json.trusted.packages: "com.example.events"
    producer:
      acks: all
      value-serializer: org.springframework.kafka.support.serializer.JsonSerializer
    listener:
      ack-mode: record
      concurrency: 3
```

## Operations and troubleshooting

### Reassign partitions and elect leaders
```
kafka-reassign-partitions.sh --bootstrap-server localhost:9092 \
  --topics-to-move-json-file topics.json --broker-list "1,2,3" --generate
kafka-reassign-partitions.sh --bootstrap-server localhost:9092 \
  --reassignment-json-file plan.json --execute --throttle 50000000
kafka-reassign-partitions.sh --bootstrap-server localhost:9092 --reassignment-json-file plan.json --verify
kafka-leader-election.sh --bootstrap-server localhost:9092 --election-type preferred --all-topic-partitions
```

### ACLs and quotas
```
kafka-acls.sh --bootstrap-server localhost:9092 --command-config admin.properties --list --topic events
kafka-acls.sh --bootstrap-server localhost:9092 --command-config admin.properties --add \
  --allow-principal User:ingest --operation Read --topic events --group ingest
kafka-configs.sh --bootstrap-server localhost:9092 --alter --entity-type clients --entity-name reporter \
  --add-config consumer_byte_rate=10485760          # 10 MB/s
```

### Common problems
```
Consumer lag keeps growing      more partitions and consumers, bigger max.poll.records, faster processing
Rebalances every few minutes    processing exceeds max.poll.interval.ms: fewer records per poll or longer interval
RecordTooLargeException         raise max.message.bytes (topic), max.request.size (producer), fetch sizes (consumer)
NOT_ENOUGH_REPLICAS             fewer in-sync replicas than min.insync.replicas: check broker health and ISR
UNKNOWN_TOPIC_OR_PARTITION      wrong topic name, or auto-create is off (create it first)
Consumer starts at the end      auto.offset.reset=latest and the group is new
Messages out of order           ordering holds only within one partition: use a key
```

### Performance tests
```
kafka-producer-perf-test.sh --topic perf --num-records 1000000 --record-size 1000 \
  --throughput -1 --producer-props bootstrap.servers=localhost:9092 acks=all
kafka-consumer-perf-test.sh --bootstrap-server localhost:9092 --topic perf --messages 1000000
```

### Read a segment file on a broker
```
kafka-dump-log.sh --files /var/lib/kafka/data/events-0/00000000000000000000.log --print-data-log | head
kafka-dump-log.sh --files /var/lib/kafka/data/__cluster_metadata-0/00000000000000000000.log --cluster-metadata-decoder
```
