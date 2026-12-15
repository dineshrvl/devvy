# Write a journey: a test suite

A suite is a YAML file. Name it `something.suite.yml` for autocomplete:

```yaml
name: Shop
users: 10          # people at the same time
repeat: 5          # journeys per person
steps:
  - POST https://shop.test/login {"user": "ann"}
  - GET https://shop.test/cart
  - parallel:                    # at the same time
      - GET https://shop.test/products
      - GET https://shop.test/recommendations
  - run: checkout.k6.js          # your own k6 script, a .jmx, a .py or .sh file
thresholds:
  "step{step:POST /login}": ["p(95)<800"]
```

Every step, and the whole journey, gets its own timing. Problems are underlined when you save. QPT files (`workflows:`, `k6_tests:`, `agents:`) run as they are.
