#!/usr/bin/env python3
"""Offline FB-06A audit. Read operator payloads, bundled indexes and an optional SQLite snapshot."""

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import unicodedata
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "assets/data"
SOURCES = ("kmbLwb", "citybus", "nlb")
FILES = dict(zip(SOURCES, ("kmb-routes.json", "ctb-routes.json", "nlb-routes.json")))
HK = timezone(timedelta(hours=8))


def local_time(ms):
    return datetime.fromtimestamp(ms / 1000, HK).isoformat(timespec="milliseconds")


def read(path):
    return json.loads(path.read_bytes())


def natural(value):
    return tuple((0, int(s)) if s.isdigit() else (1, s) for s in re.split(r"(\d+)", value))


def ordered(values):
    return sorted(values, key=lambda value: (natural(value), value))


def key(source, row):
    field = "routeNo" if source == "nlb" else "route"
    number = unicodedata.normalize("NFKC", row[field]).strip().upper()
    if source == "kmbLwb":
        return number, row["bound"], str(row["service_type"])
    if source == "nlb":
        return number, "", str(row["routeId"])
    return number, "", ""


def endpoints(source, row):
    if source == "nlb":
        zh = row["routeName_c"].partition(">")
        en = row["routeName_e"].partition(">")
        return zh[0].strip(), en[0].strip(), zh[2].strip(), en[2].strip()
    return tuple(row[f"{side}_{lang}"].strip() for side in ("orig", "dest") for lang in ("tc", "en"))


def summarize(source, rows, visits):
    variant_map = {}
    identities = Counter()
    for row in rows:
        identity = key(source, row)
        # NLB's business identity is routeId even if a conflicting label is present.
        identities[identity[2] if source == "nlb" else identity] += 1
        variant_map.setdefault(identity, endpoints(source, row))

    by_number = defaultdict(list)
    by_bound = defaultdict(list)
    for identity in variant_map:
        number, bound, _ = identity
        by_number[number].append(identity)
        by_bound[number, bound].append(identity)

    result = {
        "raw": len(rows), "numbers": len(by_number),
        "duplicate_key_extra_rows": sum(n - 1 for n in identities.values()),
        "options_with_visits": sum(bool(visits.get(k)) for k in variant_map),
        "visit_ids_absent_from_catalogue": sorted(set(visits) - variant_map.keys()),
        "same_number_multiple_options": {
            number: sorted([list(k[1:]) for k in by_number[number]])
            for number in ordered(by_number) if len(by_number[number]) > 1
        },
        "labelled_circular_numbers": ordered({
            k[0] for k, labels in variant_map.items()
            if any(re.search(r"循環|circular|\bloop\b", s, re.I) for s in labels)
        }),
        "same_first_last_stop_numbers": ordered({
            k[0] for k in variant_map if (v := visits.get(k)) and len(v) > 1 and v[0][1] == v[-1][1]
        }),
        "repeated_stop_option_count": sum(
            len({s for _, s in v}) < len(v) for k, v in visits.items() if k in variant_map
        ),
    }
    if source == "kmbLwb":
        counts = Counter()
        affected = defaultdict(dict)
        different_destination = []
        different_terminal_ids = []
        identical_stop_groups = []
        for (number, bound), choices in sorted(by_bound.items()):
            if len(choices) < 2:
                continue
            choices.sort(key=lambda k: (k[2] != "1", natural(k[2]), k[2]))
            representative = choices[0]
            base = visits.get(representative)
            terminals = {visits[k][-1][1] for k in choices if visits.get(k)}
            if len(terminals) > 1:
                different_terminal_ids.append([number, bound])
            if len({variant_map[k][2:] for k in choices}) > 1 or len(terminals) > 1:
                different_destination.append([number, bound])
            signatures = defaultdict(list)
            for k in choices:
                if visits.get(k):
                    signatures[tuple(s for _, s in visits[k])].append(k[2])
            identical_stop_groups.extend([number, bound, types] for types in signatures.values() if len(types) > 1)
            for option in choices[1:]:
                actual = visits.get(option)
                if not base or not actual:
                    counts["unknown"] += 1
                    continue
                same_stops = [s for _, s in base] == [s for _, s in actual]
                counts["same_ordered_stop_ids" if same_stops else "different_ordered_stop_ids"] += 1
                if base == actual:
                    counts["same_ids_and_sequences"] += 1
                if not same_stops or variant_map[representative] != variant_map[option]:
                    counts["different_endpoints_or_stops"] += 1
                else:
                    counts["same_endpoints_and_stops"] += 1
            affected[number][bound] = ordered(k[2] for k in choices)
        result.update({
            "directions": len(by_bound),
            "multi_variant_numbers": {n: affected[n] for n in ordered(affected)},
            "multi_variant_direction_counts": dict(Counter(b for v in affected.values() for b in v)),
            "multi_type_numbers": ordered(n for n, ids in by_number.items() if len({k[2] for k in ids}) > 1),
            "top20": sorted(
                ((n, len(ids), len({k[2] for k in ids}), sorted(k[2] for k in ids if k[1] == "I"),
                  sorted(k[2] for k in ids if k[1] == "O")) for n, ids in by_number.items()),
                key=lambda item: (-item[1], natural(item[0]), item[0]),
            )[:20],
            "one_bound": ordered(n for n, ids in by_number.items() if len({k[1] for k in ids}) == 1),
            "no_type_1": ordered(n for n, ids in by_number.items() if all(k[2] != "1" for k in ids)),
            "no_type_1_by_bound": [[n, b, ordered(k[2] for k in ids)]
                                  for (n, b), ids in sorted(by_bound.items()) if all(k[2] != "1" for k in ids)],
            "destination_difference_candidates": different_destination,
            "different_terminal_id_directions": different_terminal_ids,
            "identical_ordered_stop_id_groups": identical_stop_groups,
            "comparisons_beyond_one_reference_per_multi_direction": dict(counts),
        })
    elif source == "nlb":
        result["ordered_endpoint_pairs"] = len({(k[0], *value) for k, value in variant_map.items()})
        result["ordered_end_stop_id_pairs"] = len({
            (k[0], v[0][1], v[-1][1]) for k in variant_map if (v := visits.get(k))
        })
        result["single_route_id_numbers"] = ordered(n for n, ids in by_number.items() if len(ids) == 1)
    return result


def bundled_visits(table):
    visits = defaultdict(list)
    for stop, matches in table["stops"].items():
        for index, seq in matches:
            visits[tuple(table["routes"][index][:3])].append((seq, stop))
    return {k: sorted(v) for k, v in visits.items()}


def directory_stats(td_dir, memberships):
    path = td_dir / "td-routes.xml"
    if not path.exists():
        return {}, {}
    root = ET.parse(path).getroot()
    rows = [{entry.tag: entry.text for entry in row} for row in root]
    numbers = defaultdict(set)
    by_id = {}
    for row in rows:
        numbers[row["ROUTE_NAMEE"]].add(row["COMPANY_CODE"])
        by_id[row["ROUTE_ID"]] = row
    joint = {n: ordered(co for co in numbers[n] if co in ("KMB+CTB", "LWB+CTB"))
             for n in ordered(memberships) if {"kmbLwb", "citybus"} <= set(memberships[n])
             and numbers[n] & {"KMB+CTB", "LWB+CTB"}}
    visit_path = td_dir / "td-visits.xml"
    result = {"route_rows": len(rows), "routes_generated": root.get("generated"),
              "last_update_date_max": max(r["LAST_UPDATE_DATE"] for r in rows),
              "joint_route_numbers": joint}
    if visit_path.exists():
        # TD routeId/routeSeq and stop IDs are independent of operator identities.
        unique = set()
        events = ET.iterparse(visit_path, events=("start", "end"))
        _, visit_root = next(events)
        result["visits_generated"] = visit_root.get("generated")
        for event, row in events:
            if event == "end" and row.tag == "RSTOP":
                route_id, route_seq = row.findtext("ROUTE_ID"), row.findtext("ROUTE_SEQ")
                identity = by_id.get(route_id)
                if route_seq and identity and "CTB" in identity["COMPANY_CODE"].split("+"):
                    n = identity["ROUTE_NAMEE"]
                    if "citybus" in memberships.get(n, ()):
                        unique.add((n, route_id, route_seq))
                row.clear()
        per_number = Counter(n for n, _, _ in unique)
        result["citybus_td_route_directions"] = len(unique)
        result["citybus_td_matched_numbers"] = len(per_number)
        result["citybus_td_one_sequence_numbers"] = ordered(n for n, count in per_number.items() if count == 1)
        result["citybus_unmatched_numbers"] = ordered(n for n, owners in memberships.items()
                                                     if "citybus" in owners and n not in per_number)
    return numbers, result


def sqlite_audit(path, bundled):
    if not path.is_file():
        raise ValueError("SQLite snapshot does not exist")
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.execute("PRAGMA query_only=ON")
        cached = dict((source, {"fetched_at": local_time(ms), "payload": json.loads(payload)})
                      for source, ms, payload in db.execute("SELECT source, fetched_at, payload FROM bus_route_cache"))
        stored = {source: summarize(source, payload["payload"]["routes" if source == "nlb" else "data"],
                                    bundled[source] if source != "citybus" else {}) for source, payload in cached.items()}
        keys = {source: {key(source, row) for row in payload["payload"]["routes" if source == "nlb" else "data"]}
                for source, payload in cached.items()}
        favorites = Counter()
        for row in db.execute("""SELECT id, source, route_number, direction, service_type, nlb_route_id, stop_id, stop_seq
                                  FROM bus_favorites"""):
            identity, source, number, direction, variant, nlb_id, stop, seq = row
            route_key = [source, nlb_id] if source == "nlb" else [source, number, direction, variant]
            expected = json.dumps([json.dumps(route_key, separators=(",", ":")), seq, stop], separators=(",", ":"))
            favorites["total"] += 1
            favorites["identity_matches_columns"] += identity == expected
            favorites["kmb_non_type_1"] += source == "kmbLwb" and variant != "1"
        info = {
            "version": db.execute("PRAGMA user_version").fetchone()[0],
            "catalogue_cache_times": {s: v["fetched_at"] for s, v in cached.items()},
            "nearby_source_times": {s: local_time(ms) for s, ms in
                                    db.execute("SELECT source, fetched_at FROM nearby_bus_sources")},
            "nearby_stop_counts": dict(db.execute("SELECT source, count(*) FROM nearby_bus_stops GROUP BY source")),
            "cache_counts": {t: db.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
                             for t in ("bus_route_stop_cache", "bus_stop_cache")},
            "favorites_counts_only": dict(favorites),
            "catalogues": stored,
        }
    return info, keys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--official-dir", required=True, type=Path)
    parser.add_argument("--db", type=Path, help="Local KongDaily SQLite or its consistent export")
    args = parser.parse_args()
    directory = args.official_dir
    nearby = read(DATA / "nearby-stop-routes.json")
    bundled = {s: bundled_visits(nearby["sources"][s]) for s in SOURCES}
    feed = {s: read(directory / f) for s, f in FILES.items()}
    stop_feed = read(directory / "kmb-route-stops.json")
    rows = {s: feed[s]["routes" if s == "nlb" else "data"] for s in SOURCES}
    visits = defaultdict(list)
    for row in stop_feed["data"]:
        visits[key("kmbLwb", row)].append((int(row["seq"]), row["stop"]))
    kmb_visits = {k: sorted(v) for k, v in visits.items()}
    memberships = defaultdict(set)
    for source, routes in rows.items():
        for row in routes:
            memberships[key(source, row)[0]].add(source)
    td_operators, td = directory_stats(directory, memberships)

    def operator(row):
        candidates = {co for code in td_operators.get(row["route"], ()) for co in code.split("+")} & {"KMB", "LWB"}
        return next(iter(candidates)) if len(candidates) == 1 else "unresolved"

    names = {row[0]: row[1:3] for row in read(DATA / "nearby-stops.json")["stops"]["kmbLwb"]}
    a34 = {}
    for row in rows["kmbLwb"]:
        k = key("kmbLwb", row)
        if k[0] == "A34":
            a34[f"{k[1]}:{k[2]}"] = {
                "operator": operator(row), "endpoints": endpoints("kmbLwb", row),
                "visits": [[seq, stop, *names.get(stop, [])] for seq, stop in kmb_visits[k]],
                "same_as_bundle": kmb_visits[k] == bundled["kmbLwb"].get(k),
            }
    report = {
        "input_sha256": {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                         for p in [*(directory / f for f in FILES.values()), directory / "kmb-route-stops.json",
                                   directory / "td-routes.xml", directory / "td-visits.xml",
                                   DATA / "nearby-stop-routes.json", DATA / "nearby-stops.json"] if p.exists()},
        "official_timestamps": {s: p.get("generated_timestamp") for s, p in
                                {**feed, "kmbRouteStops": stop_feed}.items()},
        "official": {s: summarize(s, rows[s], {"kmbLwb": kmb_visits, "citybus": {}, "nlb": bundled["nlb"]}[s])
                     for s in SOURCES},
        "kmb_operator_attribution": {co: summarize("kmbLwb", subset,
                                                 {key("kmbLwb", row): kmb_visits.get(key("kmbLwb", row), [])
                                                  for row in subset})
                                     for co in ("KMB", "LWB", "unresolved")
                                     if (subset := [row for row in rows["kmbLwb"] if operator(row) == co])},
        "kmb_unresolved_numbers": ordered({row["route"] for row in rows["kmbLwb"] if operator(row) == "unresolved"}),
        "kmb_visit_checks": {
            "rows": len(stop_feed["data"]),
            "duplicate_visit_rows": sum(len(v) - len(set(v)) for v in kmb_visits.values()),
            "extra_rows_at_same_seq": sum(len(v) - len({seq for seq, _ in v}) for v in kmb_visits.values()),
            "only_in_bundle": sorted(bundled["kmbLwb"].keys() - kmb_visits.keys()),
            "only_in_official": sorted(kmb_visits.keys() - bundled["kmbLwb"].keys()),
            "changed_shared_sequences": sum(kmb_visits[k] != bundled["kmbLwb"][k]
                                            for k in kmb_visits.keys() & bundled["kmbLwb"].keys()),
        },
        "cross_source_numbers": {n: sorted(memberships[n]) for n in ordered(memberships) if len(memberships[n]) > 1},
        "td": td,
        "bundle": {"route_index_at": local_time(nearby["capturedAt"]),
                   "stops_at": local_time(read(DATA / "nearby-stops.json")["capturedAt"]),
                   "coverage": {s: {"variants": len(v), "numbers": len({k[0] for k in v}),
                                    "visits": sum(map(len, v.values()))} for s, v in bundled.items()}},
        "a34": a34,
    }
    if args.db:
        report["sqlite"], local_keys = sqlite_audit(args.db, bundled)
        report["sqlite"]["key_deltas"] = {}
        for s, local in local_keys.items():
            live = {key(s, row) for row in rows[s]}
            report["sqlite"]["key_deltas"][s] = {"only_local": sorted(local - live), "only_official": sorted(live - local)}
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
