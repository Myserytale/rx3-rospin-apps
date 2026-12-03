import json
from functools import lru_cache
from pathlib import Path
from typing import Any


RISK_MAP_PATH = Path(__file__).with_name("risk_map.json")


@lru_cache(maxsize=1)
def load_risk_map() -> dict[str, Any]:
    with RISK_MAP_PATH.open(encoding="utf-8") as file:
        return json.load(file)
