"""Event and score types, plus checks shared by local and deployed requests."""

from typing import Annotated, Literal, NotRequired, TypedDict

from pydantic import Field, FiniteFloat, StringConstraints, TypeAdapter, ValidationError

Zone = Literal["warm", "neutral", "cold"]
Identifier = Annotated[str, StringConstraints(pattern=r"^\S(.*\S)?$")]
Assignments = dict[Identifier, Identifier]


class Guest(TypedDict):
    id: Identifier
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    status: Literal["confirmed", "cancelled"]
    group_id: NotRequired[str | None]
    requires_accessible: NotRequired[bool]
    prefers_warm: NotRequired[bool]


class Table(TypedDict):
    id: Identifier
    capacity: Annotated[int, Field(gt=0)]
    accessible_slots: Annotated[int, Field(ge=0)]
    zone: Zone
    available: bool
    x: NotRequired[FiniteFloat]
    y: NotRequired[FiniteFloat]


class PairRule(TypedDict):
    id: Identifier
    type: Literal["together", "separate"]
    guest_ids: Annotated[list[Identifier], Field(min_length=2, max_length=2)]


class ZoneRule(TypedDict):
    id: Identifier
    type: Literal["allowed_zone"]
    guest_ids: Annotated[list[Identifier], Field(min_length=1, max_length=1)]
    zone: Zone


class OptimizeRequest(TypedDict):
    input_revision: Annotated[int, Field(ge=0)]
    guests: list[Guest]
    tables: Annotated[list[Table], Field(max_length=50)]
    rules: list[Annotated[PairRule | ZoneRule, Field(discriminator="type")]]
    prior_plan_id: NotRequired[Identifier]
    previous_assignments: NotRequired[Assignments]


class GuestMove(TypedDict):
    guest_id: Identifier
    old_table_id: Identifier
    new_table_id: Identifier


class PlanMetrics(TypedDict):
    warm_requested: int
    warm_met: int
    missed_warm: int
    family_splits: int
    preference_penalty: int
    move_count: int
    unchanged_count: int
    affected_tables: list[Identifier]


class PlanScore(TypedDict):
    metrics: PlanMetrics
    moved_guests: list[GuestMove]


class SolvedPlan(PlanScore):
    status: Literal["OPTIMAL", "FEASIBLE"]
    solver_ms: int
    assignments: Assignments


class NoPlan(TypedDict):
    status: Literal["INFEASIBLE", "UNKNOWN"]
    solver_ms: int


REQUEST_ADAPTER = TypeAdapter(OptimizeRequest)


class InvalidRequest(ValueError):
    def __init__(self, field: str, message: str):
        super().__init__(message)
        self.field = field


def _schema_error(exc: ValidationError) -> InvalidRequest:
    """Return the first field path without echoing user-supplied values or keys."""
    issue = exc.errors(include_input=False, include_url=False)[0]
    location = issue["loc"]
    if issue["type"] == "extra_forbidden":
        location = location[:-1]
    if location[:1] == ("rules",) and len(location) >= 3:
        # The discriminated union adds a type label absent from the JSON path.
        location = location[:2] + location[3:]
    if location[:1] == ("previous_assignments",):
        location = location[:1]
    field = ".".join(map(str, location)) or "body"
    if issue["type"] == "json_invalid":
        return InvalidRequest(field, "Send a valid JSON object.")
    if issue["type"].startswith("union_tag"):
        return InvalidRequest(f"{field}.type", "Choose together, separate or allowed_zone.")
    return InvalidRequest(field, issue["msg"])


def parse_request(body: bytes) -> OptimizeRequest:
    try:
        event = REQUEST_ADAPTER.validate_json(body, strict=True, extra="forbid")
    except ValidationError as exc:
        raise _schema_error(exc) from exc

    for name in ("guests", "tables", "rules"):
        seen = set()
        for index, row in enumerate(event[name]):
            if row["id"] in seen:
                raise InvalidRequest(f"{name}.{index}.id", "Duplicate ID.")
            seen.add(row["id"])

    for index, table in enumerate(event["tables"]):
        if table["accessible_slots"] > table["capacity"]:
            raise InvalidRequest(
                f"tables.{index}.accessible_slots", "Accessible slots exceed table capacity."
            )

    statuses = {guest["id"]: guest["status"] for guest in event["guests"]}
    if sum(status == "confirmed" for status in statuses.values()) > 400:
        raise InvalidRequest("guests", "The limit is 400 confirmed guests.")
    _check_rules(event["rules"], statuses)
    return event


def _check_rules(rules: list[PairRule | ZoneRule], statuses: dict[str, str]) -> None:
    if sum(rule["type"] != "allowed_zone" for rule in rules) > 1000:
        raise InvalidRequest("rules", "The limit is 1,000 pair rules.")

    pairs = {}
    zones = {}
    for index, rule in enumerate(rules):
        field = f"rules.{index}.guest_ids"
        ids = rule["guest_ids"]
        if any(g not in statuses for g in ids):
            raise InvalidRequest(field, "Rule references an unknown guest.")
        if len(set(ids)) != len(ids):
            raise InvalidRequest(field, "Select two different guests.")
        if any(statuses[g] == "cancelled" for g in ids):
            continue
        if rule["type"] == "allowed_zone":
            if zones.setdefault(ids[0], rule["zone"]) != rule["zone"]:
                raise InvalidRequest(f"rules.{index}.zone", "Conflicting required zones.")
        elif pairs.setdefault(frozenset(ids), rule["type"]) != rule["type"]:
            raise InvalidRequest(field, "Choose either together or separate for this pair.")


def capacity_shortages(event: OptimizeRequest) -> dict[str, int]:
    """A positive deficit proves infeasibility. Zero deficits still require a solve."""
    confirmed = [g for g in event["guests"] if g["status"] == "confirmed"]
    available = [t for t in event["tables"] if t["available"]]
    seats = sum(t["capacity"] for t in available)
    accessible = sum(t["accessible_slots"] for t in available)
    needed = sum(g.get("requires_accessible", False) for g in confirmed)
    return {
        "seats": max(0, len(confirmed) - seats),
        "accessible_slots": max(0, needed - accessible),
    }
