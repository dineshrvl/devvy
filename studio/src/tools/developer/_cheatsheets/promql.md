---
lang: plaintext
docs: PromQL basics | https://prometheus.io/docs/prometheus/latest/querying/basics/
docs: PromQL functions | https://prometheus.io/docs/prometheus/latest/querying/functions/
docs: Alerting rules | https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/
docs: Grafana variables | https://grafana.com/docs/grafana/latest/dashboards/variables/
---
PromQL queries Prometheus (and compatible stores such as Thanos, Mimir and VictoriaMetrics). Every series is a metric name plus labels. Counters only go up (use rate), gauges go up and down (use the value, or avg_over_time). Alert and recording rules are YAML; Parse checks them.

## Selecting series

### Metric names and label matchers
```
http_server_requests_seconds_count
http_server_requests_seconds_count{job="flight-api", status="500"}
up{job=~"kafka.*"}                     regex match (anchored: must match the whole value)
up{job!~"test|dev"}                    regex not match
node_filesystem_avail_bytes{mountpoint!="/boot", fstype!="tmpfs"}
{__name__=~"jvm_memory_.*", instance="10.0.1.5:8080"}   select by name pattern
```

### Range vectors, offset and @
A range vector [5m] is every sample in the last 5 minutes; functions like rate need one.
```
http_server_requests_seconds_count[5m]
rate(http_server_requests_seconds_count[5m] offset 1d)   same time yesterday
up @ 1773480000                                           value at a fixed Unix time
rate(errors_total[1h:5m])                                 subquery: 1h of 5-minute steps
```

### Spring Boot, JVM and node exporter names
Micrometer exports these with management.endpoints.web.exposure.include=prometheus.
```
http_server_requests_seconds_count / _sum / _bucket   HTTP requests (labels uri, method, status)
jvm_memory_used_bytes{area="heap"}
jvm_gc_pause_seconds_sum
jvm_threads_live_threads
process_cpu_usage
hikaricp_connections_active / hikaricp_connections_pending
kafka_consumer_fetch_manager_records_lag_max
node_cpu_seconds_total  node_memory_MemAvailable_bytes  node_filesystem_avail_bytes
node_network_receive_bytes_total
```

## Rates and counters

### rate, irate, increase
Use rate for graphs and alerts. The range should be at least 4 times the scrape interval. rate handles counter resets.
```
rate(http_server_requests_seconds_count[5m])          per-second average over 5 minutes
irate(http_server_requests_seconds_count[5m])         last two samples only: spiky, for fast graphs
increase(http_server_requests_seconds_count[1h])      total in the last hour (rate x seconds)
sum(increase(orders_total[1d]))                       orders today-ish (last 24 hours)
resets(process_start_time_seconds[1d])
```

### Network throughput
```
rate(node_network_receive_bytes_total{device!~"lo|docker.*|veth.*"}[5m]) * 8     bits per second
sum by (instance) (rate(node_network_transmit_bytes_total[5m])) * 8 / 1e6           Mbit/s per host
```

### Gauges over time
```
avg_over_time(node_load1[15m])
max_over_time(jvm_memory_used_bytes{area="heap"}[1h])
min_over_time(up[1d])                    0 if it was down at any point today
quantile_over_time(0.95, kafka_consumer_lag[1h])
delta(temperature_celsius[1h])           change of a gauge
deriv(node_filesystem_avail_bytes[6h])   per-second slope (linear regression)
changes(kube_pod_container_status_restarts_total[1h])
```

## Aggregation

### sum, avg, max by labels
by keeps the listed labels; without drops them and keeps the rest.
```
sum(rate(http_server_requests_seconds_count[5m]))                         total req/s
sum by (uri) (rate(http_server_requests_seconds_count[5m]))               per endpoint
sum without (instance, pod) (rate(http_server_requests_seconds_count[5m]))
avg by (instance) (rate(node_cpu_seconds_total{mode!="idle"}[5m]))
max by (topic) (kafka_consumergroup_lag)
count by (version) (app_info)                                              hosts per version
count(up{job="flight-api"} == 1)                                           healthy targets
```

### topk, bottomk, quantile
```
topk(10, sum by (uri) (rate(http_server_requests_seconds_count[5m])))
bottomk(3, node_filesystem_avail_bytes / node_filesystem_size_bytes)
quantile(0.9, rate(http_server_requests_seconds_sum[5m]))
count_values("version", app_build_info)
```

### Error ratio and availability
```
sum(rate(http_server_requests_seconds_count{status=~"5.."}[5m]))
  /
sum(rate(http_server_requests_seconds_count[5m]))

1 - (sum(rate(http_server_requests_seconds_count{status=~"5.."}[30d]))
     / sum(rate(http_server_requests_seconds_count[30d])))      30-day availability
```

### Latency from histograms
histogram_quantile needs the le label kept in the by clause.
```
histogram_quantile(0.95, sum by (le) (rate(http_server_requests_seconds_bucket[5m])))
histogram_quantile(0.99, sum by (le, uri) (rate(http_server_requests_seconds_bucket[5m])))
rate(http_server_requests_seconds_sum[5m]) / rate(http_server_requests_seconds_count[5m])   average latency
histogram_quantile(0.95, sum(rate(request_duration_seconds[5m])))   native histograms (no le)
```

## Operators and joins

### Arithmetic and comparison
A comparison filters series; add bool to get 0 or 1 instead.
```
node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes * 100
(1 - node_filesystem_avail_bytes / node_filesystem_size_bytes) * 100 > 85
up == 0                                 only targets that are down
up == bool 0                            every target, 1 if down
rate(errors_total[5m]) > 0.1 and rate(requests_total[5m]) > 1
```

### Matching labels between two sides
on() and ignoring() choose the labels to match; group_left copies labels from the "one" side.
```
rate(errors_total[5m]) / on (instance, job) rate(requests_total[5m])
rate(container_cpu_usage_seconds_total[5m])
  * on (namespace, pod) group_left (node) kube_pod_info
sum by (pod) (rate(http_requests_total[5m])) unless on (pod) kube_pod_status_ready{condition="false"}
```

### and, or, unless and absent
```
up{job="flight-api"} or vector(0)                       0 instead of "no data"
absent(up{job="flight-api"})                             1 when the series is missing (target gone)
absent_over_time(heartbeat_timestamp[10m])
metric_a unless metric_b                                 in a but not in b
```

### Time and labels
```
time() - process_start_time_seconds                      uptime in seconds
time() - backup_last_success_timestamp_seconds > 86400   backup older than a day
predict_linear(node_filesystem_avail_bytes[6h], 4 * 3600) < 0   disk full within 4 hours
label_replace(up, "host", "$1", "instance", "(.*):.*")   strip the port into a new label
label_join(up, "target", "/", "job", "instance")
hour()  day_of_week()  day_of_month()                    from the sample time, in UTC
clamp_min(x, 0)  clamp_max(x, 100)  round(x, 0.1)  abs(x)
```

## Alerting and recording rules

### Alert rules
for: waits until the condition has held that long (avoids flapping). Labels route the alert in Alertmanager; annotations are the message.
```yaml run=yaml
groups:
  - name: flight-api
    rules:
      - alert: HighErrorRate
        expr: |
          sum(rate(http_server_requests_seconds_count{job="flight-api",status=~"5.."}[5m]))
            / sum(rate(http_server_requests_seconds_count{job="flight-api"}[5m])) > 0.05
        for: 10m
        labels:
          severity: page
          team: shop
        annotations:
          summary: "flight-api 5xx above 5% ({{ $value | humanizePercentage }})"
          runbook_url: https://wiki.example.com/runbooks/flight-api
      - alert: TargetDown
        expr: up == 0
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "{{ $labels.job }} on {{ $labels.instance }} is down"
```

### More alert rules
```yaml run=yaml
groups:
  - name: infra
    rules:
      - alert: DiskFillingUp
        expr: predict_linear(node_filesystem_avail_bytes{fstype!="tmpfs"}[6h], 24 * 3600) < 0
        for: 30m
        labels:
          severity: warning
      - alert: KafkaConsumerLag
        expr: sum by (consumergroup, topic) (kafka_consumergroup_lag) > 100000
        for: 15m
        labels:
          severity: warning
      - alert: JvmHeapHigh
        expr: sum by (instance) (jvm_memory_used_bytes{area="heap"}) / sum by (instance) (jvm_memory_max_bytes{area="heap"}) > 0.9
        for: 15m
        labels:
          severity: warning
```

### Recording rules
Precompute expensive queries; name them level:metric:operations.
```yaml run=yaml
groups:
  - name: recording
    interval: 1m
    rules:
      - record: job:http_requests:rate5m
        expr: sum by (job) (rate(http_server_requests_seconds_count[5m]))
      - record: job:http_errors:ratio_rate5m
        expr: |
          sum by (job) (rate(http_server_requests_seconds_count{status=~"5.."}[5m]))
            / sum by (job) (rate(http_server_requests_seconds_count[5m]))
```

### Check rules and query from the command line
```shell
promtool check rules alerts.yml
promtool test rules tests.yml
promtool query instant http://prometheus:9090 'up == 0'
curl -s 'http://prometheus:9090/api/v1/query' --data-urlencode 'query=up' | jq '.data.result'
curl -s 'http://prometheus:9090/api/v1/alerts' | jq '.data.alerts[] | .labels.alertname'
curl -X POST http://prometheus:9090/-/reload            # needs --web.enable-lifecycle
```

### Alertmanager routing
```yaml run=yaml
route:
  receiver: default
  group_by: [alertname, job]
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  routes:
    - matchers:
        - severity = "page"
      receiver: pagerduty
    - matchers:
        - team = "shop"
      receiver: shop-slack
receivers:
  - name: default
  - name: pagerduty
    pagerduty_configs:
      - routing_key: "<secret>"
  - name: shop-slack
    slack_configs:
      - api_url: "https://hooks.slack.com/services/XXX"
        channel: "#shop-alerts"
```

## Grafana

### Dashboard variables
Define in Dashboard settings > Variables; use as $name. Multi-value variables need =~ in the query.
```
label_values(up, job)                                  values of a label
label_values(up{job="$job"}, instance)                 chained variable
query_result(topk(5, sum by (uri) (rate(http_server_requests_seconds_count[1h]))))
rate(http_server_requests_seconds_count{job=~"$job", instance=~"$instance"}[$__rate_interval])
```

### Built-in variables
$__rate_interval is the safe range for rate in Grafana: it adapts to zoom and scrape interval.
```
$__rate_interval     range for rate() and increase()
$__interval          step between points
$__range             whole time range of the dashboard (for increase over the view)
$__from / $__to      start and end in ms
${job:pipe}          multi-value as a|b|c   (also :csv, :regex, :json)
```

### Panel tips
```
Legend: {{instance}} {{uri}}                   label values in the series name
Standard options > Unit: bytes(IEC), bits/sec, percent (0-100), percentunit (0.0-1.0), seconds
Thresholds + Color scheme "From thresholds" for traffic-light stat panels
Transform > "Join by field" / "Organize fields" for tables from several queries
Query options > Min interval = scrape interval (e.g. 15s)
Explore (compass icon) for ad-hoc queries; "Inspect > Query" shows the exact request
```
