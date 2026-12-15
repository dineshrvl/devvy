# More

- **Temporal clusters**: a suite step `- temporal: host:7233` with `workflow:` and `task_queue:` starts workflows and times start, end to end and schedule-to-start (how long tasks wait for a worker).
- **Python steps**: `- python: warm_cache` runs `def warm_cache(context)` from `performance_scripts.py`. Numbers it returns become rows of their own.
- **Live dashboards**: send results to InfluxDB for Grafana (**Run with options…**).
- **CI**: `node dist/cli.js run shop.suite.yml --compare last-results/` exits 1 on a regression.
- **AI** (off unless you turn on `dmeter.ai.enabled`): write a suite from a description, and explain a run.
