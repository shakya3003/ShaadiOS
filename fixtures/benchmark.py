"""Compare repairs with independent fresh HTTP solves. Emit one safe JSON row per call."""

import argparse
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from time import monotonic, sleep
from urllib.parse import urlparse

from backend.validator import score_plan
from .scenarios import heater, heater_failure, hold_back, large_event, spare_hall
from .trial import measure


def with_history(changed, approved):
    return {**changed, "input_revision": changed["input_revision"] + 1,
            "prior_plan_id": approved["plan_id"], "previous_assignments": approved["assignments"].copy()}


def from_scratch(event):
    return {k: v for k, v in event.items() if k not in ("previous_assignments", "prior_plan_id")}


def cancel(event, guest):
    return {**event, "guests": [
        {**g, "status": "cancelled"} if g["id"] == guest else g for g in event["guests"]
    ]}


def heater_with_vacancy(event, approved):
    old = approved["assignments"]
    guest = min(g for g, table in old.items() if table == old["noor"] and g != "noor")
    return cancel(heater_failure(event, approved), guest)


def closure(event, approved):
    counts = Counter(approved["assignments"].values())
    neutral = [t["id"] for t in event["tables"] if t["zone"] == "neutral" and t["available"]]
    closed = max(neutral, key=counts.__getitem__)
    if not counts[closed]:
        raise ValueError("Closure needs an occupied table")
    changed = {**event, "tables": [
        {**t, "available": False} if t["id"] == closed else t for t in event["tables"]
    ]}
    return with_history(changed, approved), counts[closed]


def summary(body, event):
    """Always rescore against the common baseline, even for a history-free response."""
    row = {k: body[k] for k in ("status", "request_id", "solver_ms", "duration_ms", "total_ms",
                                "shortages") if k in body}
    if "assignments" in body:
        metrics = score_plan(event, body["assignments"])["metrics"]
        row["hard_violations"] = 0
        row.update({key: value for key, value in metrics.items() if key != "affected_tables"})
    return row


def run_suite(call, emit, trials=3):
    """One approved baseline per scenario, alternating solve order across attempts."""
    failures = []

    def run(case, attempt, kind, event, *, target=None, shortage=False):
        when = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        request = from_scratch(event) if kind == "fresh" else event
        body = call(request)
        row = {"case": case, "attempt": attempt, "kind": kind, "start": when, **summary(body, event)}
        if shortage:
            ok = (body["status"] == "INFEASIBLE" and "assignments" not in body
                  and body.get("shortages") == {"seats": 10, "accessible_slots": 0})
        else:
            ok = "assignments" in body
            if ok and kind == "repair" and target is not None:
                ok = row["move_count"] == target
            if ok and case == "heater" and kind != "fresh":
                ok = ok and row["warm_met"] == (17 if kind == "initial" else 8)
        emit({**row, "expected": ok})
        if not ok:
            failures.append((case, attempt, kind))
        return body if "assignments" in body else None

    def paired(case, event, *, target=None, shortage=False):
        first_verified = None
        for attempt in range(1, trials + 1):
            order = ("repair", "fresh") if attempt % 2 else ("fresh", "repair")
            for kind in order:
                result = run(case, attempt, kind, event, target=target, shortage=shortage)
                if result and first_verified is None:
                    first_verified = result
        return first_verified

    event = heater()
    initial = run("heater", 0, "initial", event)
    if initial:
        paired("heater", heater_failure(event, initial), target=4)
        paired("vacancy", heater_with_vacancy(event, initial), target=3)

    event = spare_hall()
    initial = run("closure", 0, "initial", event)
    if initial:
        changed, forced = closure(event, initial)
        paired("closure", changed, target=forced)

    event, _ = large_event(table_count=10)
    initial = run("cancellation", 0, "initial", event)
    if initial:
        paired("cancellation", with_history(cancel(event, "G020"), initial), target=0)

    full, _ = large_event()
    initial = run("arrivals", 0, "initial", hold_back(full))
    if initial:
        changed = with_history(full, initial)
        complete = paired("arrivals", changed)
        if complete:
            short, _ = closure(from_scratch(changed), complete)
            paired("shortage", short, shortage=True)
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", help="API base URL without /optimize")
    parser.add_argument("--trials", type=int, choices=(1, 2, 3), default=3)
    parser.add_argument("--output", type=Path, required=True, help="New JSON Lines report file")
    args = parser.parse_args()
    local = urlparse(args.base).hostname in ("localhost", "127.0.0.1", "::1")
    next_start = 0.0

    def call(event):
        nonlocal next_start
        if not local:
            sleep(max(0, next_start - monotonic()))
            next_start = monotonic() + 1.2
        return measure(args.base, event)

    with args.output.open("x", encoding="utf-8") as output:
        def emit(row):
            print(json.dumps(row), file=output, flush=True)
            print(row["case"], row["attempt"], row["kind"], row["status"],
                  row.get("move_count", "—"), row["total_ms"], "ms", flush=True)

        failures = run_suite(call, emit, args.trials)
    if failures:
        raise SystemExit(f"{len(failures)} results missed expectations. Inspect the report.")


if __name__ == "__main__":
    main()
