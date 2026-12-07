#!/usr/bin/env python3
"""Derive compact search evidence from the existing operator stop snapshots, offline."""

from collections import defaultdict
import json
from pathlib import Path
import unicodedata

DATA = Path(__file__).resolve().parents[1] / "assets/data"


def destination_evidence(index, stops):
    labels = defaultdict(list)
    for number, bound, variant, zh, en, terminal, *_ in index["sources"]["kmbLwb"]["routes"]:
        zh, en = (unicodedata.normalize("NFC", name.strip()) for name in (zh, en))
        if zh and en:
            labels[number, bound, zh, en].append((variant, terminal))
    stop_names = {row[0]: row[1:3] for row in stops["stops"]["kmbLwb"]}
    cohorts = []
    for (number, bound, zh, en), members in sorted(labels.items()):
        if len(members) < 2:
            continue
        # Disambiguate a published label that corresponds to more than one terminal.
        split = len({terminal for _, terminal in members}) > 1
        cohorts.append([number, bound, zh, en, [
            [variant, terminal, *(stop_names.get(terminal, []) if split else [])]
            for variant, terminal in sorted(members)
        ]])
    return {"capturedAt": index["capturedAt"], "cohorts": cohorts}


if __name__ == "__main__":
    index = json.loads((DATA / "nearby-stop-routes.json").read_bytes())
    stops = json.loads((DATA / "nearby-stops.json").read_bytes())
    asset = destination_evidence(index, stops)
    lines = [json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in asset["cohorts"]]
    (DATA / "bus-display-destinations.json").write_text(
        f'{{"capturedAt":{asset["capturedAt"]},"cohorts":[\n' + ",\n".join(lines) + "\n]}\n",
        encoding="utf-8",
    )
