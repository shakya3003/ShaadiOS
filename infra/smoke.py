"""Check the Lambda image or the deployed SAM stack with the eight-guest fixture."""

import argparse
import json
import os
import subprocess
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def image_request(route, event):
    from backend.handler import lambda_handler

    result = lambda_handler({
        "routeKey": route,
        "requestContext": {"requestId": str(uuid4())},
        "body": json.dumps(event) if event is not None else None,
    }, None)
    return result["statusCode"], json.loads(result["body"])


def http_request(base, route, event, origin):
    method, path = route.split()
    data = json.dumps(event).encode() if event is not None else None
    request = Request(base + path, data=data, method=method, headers={
        "Content-Type": "application/json", "Origin": origin,
    })
    try:
        response = urlopen(request, timeout=35)
    except HTTPError as error:
        response = error
    with response:
        check(response.status in (200, 422), f"{route} returned HTTP {response.status}")
        check(response.headers.get("Access-Control-Allow-Origin") == origin, "Unexpected CORS origin")
        check(response.headers.get("Cache-Control") == "no-store", "Response lacks no-store")
        return response.status, json.load(response)


def exercise(request):
    expected_logs = {}

    def run(label, route, event, code, status):
        started = time.monotonic()
        actual, body = request(route, event)
        elapsed = round((time.monotonic() - started) * 1000)
        check(actual == code and body.get("status") == status, f"{label} failed")
        rid = body["request_id"]
        check(rid and rid not in expected_logs, "Missing or repeated request ID")
        expected_logs[rid] = (code, body.get("duration_ms"))
        if event is not None and code == 200:
            check(body["input_revision"] == event["input_revision"], "Revision mismatch")
            check(body["duration_ms"] >= 0 and body["solver_ms"] >= 0, "Invalid timings")
        if status == "OPTIMAL":
            check(body["plan_id"] and body["prior_plan_id"] == event.get("prior_plan_id"),
                  "Missing plan ID or wrong approved base")
            check(body["validation"]["hard_violations"] == 0, "Invalid seating")
        else:
            check({"assignments", "plan_id", "metrics", "moved_guests"}.isdisjoint(body),
                  "Unexpected plan data")
        print(label, code, status or "invalid input", rid, f"{elapsed} ms total",
              f"{body['solver_ms']} ms search" if "solver_ms" in body else "")
        return body

    run("health", "GET /health", None, 200, "ok")
    event = json.loads(Path("fixtures/eight-guests.json").read_bytes())
    fresh = {k: v for k, v in event.items() if k not in ("prior_plan_id", "previous_assignments")}
    initial = run("initial", "POST /optimize", fresh, 200, "OPTIMAL")
    approved = event["previous_assignments"]
    check(initial["assignments"].keys() == approved.keys(), "Initial guest coverage mismatch")
    check(initial["metrics"]["preference_penalty"] == 1, "Wrong initial penalty")

    tables = {t["id"]: t for t in event["tables"]}
    tables["K"]["available"] = False
    event["input_revision"] += 1
    repair = run("closure", "POST /optimize", event, 200, "OPTIMAL")
    check(repair["assignments"] == {**approved, "G": "N", "H": "N"}, "Wrong closure repair")
    check(repair["moved_guests"] == [
        {"guest_id": g, "old_table_id": "K", "new_table_id": "N"} for g in ("G", "H")
    ], "Wrong move list")
    check(repair["metrics"]["unchanged_count"] == 6 and repair["metrics"]["move_count"] == 2,
          "Wrong repair counts")

    tables["N"]["accessible_slots"] = 0
    event["input_revision"] += 1
    missing = run("shortage", "POST /optimize", event, 200, "INFEASIBLE")
    check(missing["shortages"] == {"seats": 0, "accessible_slots": 1}, "Wrong shortfall")
    invalid = run("invalid", "POST /optimize", {}, 422, None)
    check(invalid.get("field") and invalid.get("error"), "Missing validation error")
    return expected_logs


def aws(region, *args):
    output = subprocess.check_output(["aws", *args, "--region", region, "--output", "json"])
    return json.loads(output)


def verify_logs(region, group, start_ms, expected):
    pending = dict(expected)
    deadline = time.monotonic() + 90
    while pending and time.monotonic() < deadline:
        result = aws(region, "logs", "filter-log-events", "--log-group-name", group,
                     "--start-time", str(start_ms), "--filter-pattern", '"request_id"')
        for event in result["events"]:
            row = json.loads(event["message"])
            rid = row.get("request_id")
            if rid not in pending:
                continue
            check(set(row) == {"request_id", "status", "duration_ms"}, "Unexpected log fields")
            status, duration = pending.pop(rid)
            check(row["status"] == status and row["duration_ms"] >= 0, "Wrong HTTP log record")
            check(duration is None or duration == row["duration_ms"], "Log timing mismatch")
        if pending:
            time.sleep(3)
    check(not pending, f"CloudWatch records missing for {len(pending)} requests")
    print(f"Verified {len(expected)} request IDs in CloudWatch")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--handler", action="store_true")
    target.add_argument("--stack")
    parser.add_argument("--region", default=os.environ.get("AWS_REGION", "ap-southeast-2"))
    args = parser.parse_args()
    if args.handler:
        exercise(image_request)
        return
    stack = aws(args.region, "cloudformation", "describe-stacks",
                "--stack-name", args.stack)["Stacks"][0]
    outputs = {v["OutputKey"]: v["OutputValue"] for v in stack["Outputs"]}
    params = {v["ParameterKey"]: v["ParameterValue"] for v in stack["Parameters"]}
    base = outputs["ApiBaseUrl"]
    check(base.startswith("https://") and base.endswith(f".execute-api.{args.region}.amazonaws.com"),
          "Expected the stack's regional HTTPS API Gateway URL")

    def deployed_request(route, event):
        if event is not None:
            time.sleep(1.1)  # Stay within the configured route rate.
        return http_request(base, route, event, params["WebOrigin"])

    start_ms = int(time.time() * 1000) - 60000
    expected = exercise(deployed_request)
    verify_logs(args.region, outputs["LogGroup"], start_ms, expected)
    print(f"Verified {base}")


if __name__ == "__main__":
    main()
