"""Exercise the two Day 1 cases against a selected HTTP deployment."""

import argparse
import json
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from backend.models import parse_request
from backend.validator import score_plan
from .scenarios import heater, heater_failure, large_event


def measure(base, event):
    data = json.dumps(event, separators=(",", ":")).encode()
    parsed = parse_request(data)
    request = Request(base.rstrip("/") + "/optimize", data, {"Content-Type": "application/json"})
    started = monotonic()
    try:
        with urlopen(request, timeout=35) as response:
            body = json.load(response)
    except (HTTPError, URLError, TimeoutError) as error:
        return {"status": f"HTTP {getattr(error, 'code', 'unavailable')}",
                "total_ms": round((monotonic() - started) * 1000)}
    body["total_ms"] = round((monotonic() - started) * 1000)
    if not body["request_id"] or body["input_revision"] != parsed["input_revision"]:
        raise ValueError("Missing request ID or wrong revision")
    if body["status"] in ("FEASIBLE", "OPTIMAL"):
        score = score_plan(parsed, body["assignments"])
        if (body["validation"]["hard_violations"] != 0 or not body["plan_id"]
                or body["prior_plan_id"] != event.get("prior_plan_id")
                or any(body[key] != value for key, value in score.items())):
            raise ValueError("Unverified plan, comparison or metrics")
    elif (body["status"] not in ("UNKNOWN", "INFEASIBLE")
          or not {"assignments", "plan_id", "metrics", "moved_guests"}.isdisjoint(body)):
        raise ValueError("Unexpected solver response")
    return body


def report(label, body):
    keys = ("status", "request_id", "solver_ms", "duration_ms", "total_ms", "validation", "metrics")
    print(label, json.dumps({k: body[k] for k in keys if k in body}), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", help="API base URL, without /optimize")
    parser.add_argument("--case", choices=("heater", "large", "both"), default="both")
    args = parser.parse_args()
    passed = True
    if args.case != "large":
        event = heater()
        first = measure(args.base, event)
        report("heater-initial", first)
        passed = "assignments" in first
        if passed:
            sleep(1.2)
            repair = measure(args.base, heater_failure(event, first))
            report("heater-repair", repair)
            metrics = repair.get("metrics", {})
            passed = (first["metrics"]["warm_met"] == 17 and metrics.get("move_count") == 4
                      and metrics.get("unchanged_count") == 36 and metrics.get("warm_met") == 8)
    if args.case != "heater":
        if args.case == "both":
            sleep(1.2)
        large = measure(args.base, large_event()[0])
        report("large-initial", large)
        passed = passed and "assignments" in large
    if not passed:
        raise SystemExit("At least one scenario missed its target. Review the recorded results.")


if __name__ == "__main__":
    main()
