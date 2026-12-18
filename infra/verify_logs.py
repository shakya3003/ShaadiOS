"""Match a benchmark JSONL file to the application log and Lambda reports in Sydney."""

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
from .hosting import aws, STACK


def reports(events, expected):
    """Map API request IDs to platform timings without publishing AWS identifiers."""
    active, matched = {}, {}
    for row in events:
        stream = row["logStreamName"]
        message = row["message"].strip()
        if message.startswith("START RequestId:"):
            active.pop(stream, None)
        elif message.startswith("{"):
            data = json.loads(message)
            rid = data.get("request_id")
            if rid not in expected:
                continue
            if (data.keys() != {"request_id", "status", "duration_ms"} or data["status"] != 200
                    or data["duration_ms"] != expected[rid]):
                raise ValueError("Application log fields or measured duration do not match")
            active[stream] = (rid, row.get("timestamp"))
        elif message.startswith("REPORT RequestId:") and stream in active:
            rid, timestamp = active.pop(stream)
            init = re.search(r"Init Duration: ([0-9.]+) ms", message)
            if rid in matched or "Status: error" in message or "Status: timeout" in message:
                raise ValueError("Unexpected Lambda report")
            matched[rid] = {"start_type": "cold" if init else "warm",
                            "init_ms": float(init[1]) if init else None}
            if timestamp is not None:
                matched[rid]["logged_at_ms"] = timestamp
    if expected.keys() != matched.keys():
        raise ValueError(f"Matched {len(matched)} of {len(expected)} application and platform log pairs")
    return matched


def verify(rows):
    expected = {r["request_id"]: r["duration_ms"] for r in rows if "request_id" in r}
    if not expected:
        raise ValueError("The report has no application responses")
    times = [datetime.fromisoformat(row["start"]).timestamp() for row in rows]
    stack = aws("cloudformation", "describe-stacks", "--stack-name", STACK)["Stacks"][0]
    if {"Key": "Project", "Value": "ShaadiOS"} not in stack.get("Tags", []):
        raise ValueError("Unexpected stack")
    group = next(o["OutputValue"] for o in stack["Outputs"] if o["OutputKey"] == "LogGroup")
    events = aws("logs", "filter-log-events", "--log-group-name", group,
                 "--start-time", str(int((min(times) - 60) * 1000)),
                 "--end-time", str(int((max(times) + 90) * 1000)))["events"]
    return reports(events, expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("measurements", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    rows = [json.loads(line) for line in args.measurements.read_text().splitlines()]
    result = verify(rows)
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(result, output, indent=2)
    print("Verified", len(result), "safe application logs. Cold starts:",
          [v["init_ms"] for v in result.values() if v["start_type"] == "cold"])


if __name__ == "__main__":
    main()
