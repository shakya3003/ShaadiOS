"""API Gateway HTTP API v2 adapter, shared with the local development server."""

import base64
import binascii
import json
from time import perf_counter
from uuid import uuid4

from .models import InvalidRequest, capacity_shortages, parse_request
from .solver import solve
from .validator import score_plan

MAX_BODY_BYTES = 512 * 1024
MAX_ENCODED_BYTES = 4 * ((MAX_BODY_BYTES + 2) // 3)
SIZE_ERROR = "The request body exceeds 512 KiB."
RESPONSE_RESERVE_MS = 1000


def request_bytes(event: dict) -> bytes:
    body = event.get("body")
    if not isinstance(body, (str, bytes)):
        raise InvalidRequest("body", "Send a JSON request body.")
    encoded = event.get("isBase64Encoded", False)
    if len(body) > (MAX_ENCODED_BYTES if encoded else MAX_BODY_BYTES):
        raise InvalidRequest("body", SIZE_ERROR)
    try:
        if isinstance(body, str):
            body = body.encode("utf-8")
        if encoded:
            body = base64.b64decode(body, validate=True)
    except (UnicodeEncodeError, binascii.Error) as exc:
        raise InvalidRequest("body", "Invalid request encoding.") from exc
    if len(body) > MAX_BODY_BYTES:
        raise InvalidRequest("body", SIZE_ERROR)
    return body


def _shortage_message(shortages: dict[str, int]) -> str:
    missing = []
    for key, label in (("seats", "seat"), ("accessible_slots", "accessible slot")):
        count = shortages[key]
        if count:
            missing.append(f"{count} {label}{'s' if count != 1 else ''}")
    return f"Open tables are short by {' and '.join(missing)}. Increase capacity or open a suitable table."


def optimize(event: dict, context: object = None) -> tuple[int, dict]:
    try:
        request = parse_request(request_bytes(event))
    except InvalidRequest as exc:
        return 422, {"error": str(exc), "field": exc.field}

    shortages = capacity_shortages(request)
    if any(shortages.values()):
        return 200, {
            "status": "INFEASIBLE",
            "input_revision": request["input_revision"],
            "shortages": shortages,
            "message": _shortage_message(shortages),
            "solver_ms": 0,
        }

    remaining_ms = getattr(context, "get_remaining_time_in_millis", None)
    deadline = None
    if remaining_ms is not None:
        deadline = perf_counter() + (remaining_ms() - RESPONSE_RESERVE_MS) / 1000
    result = solve(request, deadline=deadline)
    outcome = {
        "status": result["status"],
        "input_revision": request["input_revision"],
        "solver_ms": result["solver_ms"],
    }
    if result["status"] == "INFEASIBLE":
        return 200, {
            **outcome,
            "message": "No plan meets all seating requirements. Check the rules and open tables.",
        }
    if result["status"] == "UNKNOWN":
        return 200, {
            **outcome,
            "message": "The search timed out without a plan. Please try again.",
        }
    if result["status"] not in ("OPTIMAL", "FEASIBLE"):
        raise RuntimeError("Unexpected solver status.")

    # Only issue an ID for a plan that passes the independent checks.
    checked = score_plan(request, result["assignments"])
    if (
        checked["metrics"] != result["metrics"]
        or checked["moved_guests"] != result["moved_guests"]
    ):
        raise RuntimeError("The plan and its reported score disagree.")
    return 200, {
        **outcome,
        "plan_id": str(uuid4()),
        "prior_plan_id": request.get("prior_plan_id"),
        "assignments": result["assignments"],
        "validation": {"hard_violations": 0},
        **checked,
    }


def lambda_handler(event: dict, context: object) -> dict:
    started = perf_counter()
    request_id = "local"
    try:
        gateway_id = event.get("requestContext", {}).get("requestId")
        if isinstance(gateway_id, str) and gateway_id:
            request_id = gateway_id
        match event.get("routeKey"):
            case "GET /health":
                status, body = 200, {"status": "ok", "service": "shaadios"}
            case "POST /optimize":
                status, body = optimize(event, context)
            case _:
                status, body = 404, {"error": "Route not found."}

        elapsed = round((perf_counter() - started) * 1000)
        return json_response(request_id, status, body, elapsed)
    except Exception:
        # Never include solver diagnostics, input data or tracebacks in responses or logs.
        elapsed = round((perf_counter() - started) * 1000)
        error = {"error": "Unable to produce a verified plan. Please try again."}
        return json_response(request_id, 500, error, elapsed)


def json_response(request_id: str, status: int, body: dict, elapsed: int = 0) -> dict:
    payload = {**body, "request_id": request_id}
    if "solver_ms" in body:
        payload["duration_ms"] = elapsed
    encoded = json.dumps(payload, allow_nan=False)
    print(json.dumps({"request_id": request_id, "status": status, "duration_ms": elapsed}))
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": "no-store"},
        "body": encoded,
    }
