#!/usr/bin/env python3
"""Build the stop-to-route index from official responses cached by build-nearby-stops.py."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import subprocess
import hashlib


KMB = "https://data.etabus.gov.hk/v1/transport/kmb"


def build(cache, stops_path, output, mapping_path):
    def read(file):
        return json.loads((cache / file).read_text(encoding="utf-8"))

    def kmb_json(file, url):
        if (cache / file).exists():
            return read(file)
        data = subprocess.check_output([
            "curl", "--compressed", "--fail", "--silent", "--show-error",
            "--connect-timeout", "10", "--max-time", "150", url,
        ])
        result = json.loads(data)
        (cache / file).write_bytes(data)
        return result

    seed = json.loads(stops_path.read_text(encoding="utf-8"))
    mapping = json.loads(mapping_path.read_bytes())
    reviewed = {(r["number"], r["bound"]): r for r in mapping["citybus"]}
    city_directions = []
    unresolved = []

    # Metadata is stored once per route option; each stop references it with its official sequence.
    def index(groups, destinations, origins=None):
        table = []
        by_stop = defaultdict(list)
        for route, visits in sorted(groups.items()):
            number, direction, variant = route
            if len({seq for _, seq in visits}) != len(visits):
                raise ValueError(f"Ambiguous sequence for {route}")
            terminal = max(visits, key=lambda visit: visit[1])[0]
            zh, en = destinations.get(route, ("", ""))
            row = [number, direction, variant, zh, en, terminal]
            if origins:
                row.extend(origins[route])
            table.append(row)
            for stop, seq in sorted(visits, key=lambda visit: (visit[1], visit[0])):
                by_stop[stop].append([len(table) - 1, seq])
        print(f"{len(table)} route options; {len(by_stop)} stops; {sum(map(len, by_stop.values()))} visits", flush=True)
        return {"routes": table, "stops": dict(sorted(by_stop.items()))}

    kmb_groups = defaultdict(list)
    raw_kmb = kmb_json("kmb-route-stops.json", f"{KMB}/route-stop")["data"]
    if len(raw_kmb) < 30_000:
        raise ValueError("Expected a complete KMB Route-Stop catalogue")
    for row in raw_kmb:
        route = (row["route"], row["bound"], str(row["service_type"]))
        stop, seq = row["stop"], int(row["seq"])
        if route[1] not in ("I", "O") or not re.fullmatch(r"[A-Fa-f0-9]{16}", stop) or seq < 1:
            raise ValueError(f"Invalid KMB visit {route} {stop} {seq}")
        kmb_groups[route].append((stop, seq))
    kmb_routes = kmb_json("kmb-routes.json", f"{KMB}/route/")["data"]
    kmb_destinations = {
        (row["route"], row["bound"], str(row["service_type"])): (row["dest_tc"], row["dest_en"])
        for row in kmb_routes
    }
    if len(kmb_routes) != len(kmb_destinations) or kmb_destinations.keys() != kmb_groups.keys():
        raise ValueError("KMB catalogue and sequences disagree")

    city_groups = defaultdict(list)
    city_destinations = {}
    city_origins = {}
    catalogue = read("ctb.json")["data"]
    city_catalogue = {row["route"]: row for row in catalogue if row["co"] == "CTB"}
    if len(catalogue) != len(city_catalogue) or sorted(city_catalogue) != seed["citybusRoutes"]:
        raise ValueError("Citybus catalogue and seed disagree")
    for number, row in sorted(city_catalogue.items()):
        endpoints = [row[field].strip() for field in ("orig_tc", "orig_en", "dest_tc", "dest_en")]
        if not all(endpoints):
            raise ValueError(f"Missing Citybus endpoints for {number}")
        for direction, bound in (("outbound", "O"), ("inbound", "I")):
            route = (number, bound, "")
            payload = read(f"ctb-{number}-{direction}.json")
            if payload.get("type") != "RouteStop" or not isinstance(payload["data"], list):
                raise ValueError(f"Invalid Citybus response for {route}")
            for visit in payload["data"]:
                stop, seq = visit["stop"], int(visit["seq"])
                if (visit["co"], visit["route"], visit["dir"]) != ("CTB", number, bound) or not re.fullmatch(r"\d{6}", stop) or seq < 1:
                    raise ValueError(f"Invalid Citybus visit {route} {stop} {seq}")
                city_groups[route].append((stop, seq))
            if route not in city_groups:
                continue
            visits = sorted([seq, stop] for stop, seq in city_groups[route])
            # Preserve the public destination even if the final visit is a return leg or a branch.
            origin, destination = endpoints[:2], endpoints[2:]
            if bound == "I":
                origin, destination = destination, origin
            previous = reviewed.get((number, bound))
            if previous and previous["catalogue"] == endpoints and previous["stops"] == visits:
                # Keep reviewed directional labels used by timetable guards (including 西灣河 (嘉亨灣)).
                origin, destination = previous["origin"], previous["destination"]
            city_origins[route] = origin
            city_destinations[route] = destination
            city_directions.append(dict(number=number, bound=bound, origin=origin, destination=destination,
                                        stops=visits, catalogue=endpoints))
        if not any((number, bound, "") in city_groups for bound in ("O", "I")):
            unresolved.append(number)

    if len(city_groups) < len(reviewed) or len(unresolved) > len(city_catalogue) // 10:
        raise ValueError("Citybus direction coverage dropped; review empty responses before publishing")

    # Do not carry forward a reviewed joint boarding pair if either operator changed it.
    for pair in mapping["joint"]:
        number = pair["number"]
        current = next(r for r in city_directions if (r["number"], r["bound"]) == (number, pair["citybusBound"]))
        if current != reviewed[number, pair["citybusBound"]]:
            raise ValueError(f"Review Citybus joint evidence for {number}")
        for visit in pair["stops"]:
            for service, stop, seq in visit["kmb"]:
                if (stop, seq) not in kmb_groups[number, pair["kmbBound"], service]:
                    raise ValueError(f"Review KMB joint evidence for {number}/{service}")

    nlb_groups = defaultdict(list)
    nlb_destinations = {}
    nlb_origins = {}
    # NLB route IDs carry the direction. The published array is in stop sequence order.
    nlb_routes = read("nlb.json")["routes"]
    if len(nlb_routes) != seed["nlbRoutes"] or len({str(r["routeId"]) for r in nlb_routes}) != len(nlb_routes):
        raise ValueError("NLB route IDs and seed disagree")
    for row in nlb_routes:
        route = (row["routeNo"], "", str(row["routeId"]))
        visits = read(f"nlb-{route[2]}.json")["stops"]
        if not visits or route in nlb_groups:
            raise ValueError(f"Missing or duplicate NLB route {route}")
        for seq, record in enumerate(visits, 1):
            stop = str(record["stopId"])
            if not re.fullmatch(r"\d+", stop):
                raise ValueError(f"Invalid NLB stop ID {stop}")
            nlb_groups[route].append((stop, seq))
        nlb_destinations[route] = tuple(
            text.partition(">")[2].strip() or text.strip() for text in (row["routeName_c"], row["routeName_e"])
        )
        nlb_origins[route] = tuple(
            text.split(">", 1)[0].strip() if ">" in text else "" for text in (row["routeName_c"], row["routeName_e"])
        )

    if not city_groups or not nlb_groups:
        raise ValueError("Missing Citybus or NLB Route-Stop data")

    data = {
        "capturedAt": seed["capturedAt"],
        "sources": {
            "kmbLwb": index(kmb_groups, kmb_destinations),
            "citybus": index(city_groups, city_destinations, city_origins),
            "nlb": index(nlb_groups, nlb_destinations, nlb_origins),
        },
    }
    mapping["citybus"] = city_directions
    mapping["provenance"]["directions"] = {
        "capturedAt": seed["capturedAt"],
        "catalogue": hashlib.sha256((cache / "ctb.json").read_bytes()).hexdigest(),
        "emptyBothBounds": unresolved,
        "source": "https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/{route}/{direction}",
    }
    print(f"Citybus without either sequence: {unresolved}")
    mapping_path.write_text(json.dumps(mapping, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-dir", type=Path, required=True)
    parser.add_argument("--stops", type=Path, default=Path("assets/data/nearby-stops.json"))
    parser.add_argument("--output", type=Path, default=Path("assets/data/nearby-stop-routes.json"))
    parser.add_argument("--mapping", type=Path, default=Path("assets/data/bus-service-mapping.json"))
    args = parser.parse_args()
    build(args.cache_dir, args.stops, args.output, args.mapping)
