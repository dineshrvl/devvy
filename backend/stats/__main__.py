"""Run the daily collector once:  python -m stats   (in the container: docker compose exec backend python -m stats)."""
import asyncio
import json
import logging

from .collector import collect_all

logging.basicConfig(level=logging.INFO)
print(json.dumps(asyncio.run(collect_all()), indent=2))
