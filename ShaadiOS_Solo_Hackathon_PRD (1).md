PRODUCT REQUIREMENTS / V2.0

# ShaadiOS

Winter Hacks 2026  |  Solo-developer edition  |  17 December 2026

Adaptive seating for Indian winter weddings

**Product vision**

Turn a complex wedding guest list into a valid, comfortable seating plan, then adapt it to last-minute changes while moving as few existing guests as possible.

## The problem

At a large winter wedding, family groups want to sit together, certain guests need to be separated, wheelchair-accessible spaces are limited, and some tables are exposed to cold draughts. Late RSVPs or table closures can invalidate a painstakingly prepared chart. Manual spreadsheets offer no reliable way to check every rule or minimize disruption.

## The solution

A desktop-first web workspace for one organizer. Import guests, configure tables and zones, set rules, generate and inspect a seating plan, then preview and approve a revised plan when circumstances change. The solver runs on AWS, not merely the website.
| Constraint | Working assumption |
| --- | --- |
| Build window | 17–20 December; 88 elapsed hours per earlier organizer schedule; 40 focused work hours planned. |
| Developer | One person; AI-assisted coding, with manual verification of core logic. |
| Budget | $100 AWS credits expected; target spend under $15, subject to eligibility and usage. |
| Scale | 400 confirmed guests as target; benchmark 40, 100 and 400. No performance claim until measured. |
| Data | Synthetic guest lists only for public hackathon demo. |



## North-star outcome

A deployed, end-to-end flow that produces a verified feasible plan and shows a measurable before/after repair, without silently breaking hard rules. No AI model training required.

Status: proposed requirements, not implemented or benchmarked. This version supersedes the earlier team-oriented PRD for hackathon scope.


---


01 / PRODUCT SCOPE

# Goals & release priorities

One organizer, one event, one reliable workflow.

## Primary user and jobs to be done

**Wedding organizer / family planner:** import a list quickly, configure suitable seating, resolve conflicts, understand the result, and handle a change without manually rearranging everyone.
| Priority | Feature | Definition of done |
| --- | --- | --- |
| P0 | Guest input | Sample dataset, CSV upload, edit/add/remove guests; clear row errors. |
| P0 | Venue setup | Table count, capacities, warm zones, accessible slots and availability. |
| P0 | Rule editor | Separate / together pairs; required accessibility; preferred warmth and family grouping. |
| P0 | Generate plan | CP-SAT solver returns validated assignments, status and score breakdown. |
| P0 | Visual planner | Table map, occupancy, guest search, validation summary. |
| P0 | Adaptive repair | Add/cancel guest or close table; compare moves; approve or discard draft. |
| P0 | Save/export | Keep current event and approved plan in browser session/local storage; export CSV. |
| P0 | AWS deployment | Public synthetic-data demo, AWS-hosted API, logging and basic abuse controls. |
| P1 | Natural-language rules | Bedrock proposes typed rules; organizer confirms before solving. |
| P1 | Cloud persistence | DynamoDB saved events only with authenticated access and ownership checks. |
| P2 | Additional experience | Drag-and-drop, QR check-in, exact chair layout, multiple events. |



## Non-goals

No real wedding bookings, payments, invitations, catering, live temperature sensors, mobile app, custom ML training or multi-user collaboration. No LLM-generated seat assignments. No real guest records in the public demo.

**Scope gate**

If Day 3 arrives without a stable end-to-end flow, cut all P1/P2 features and simplify visual styling. Do not remove independent validation or adaptive repair.


---


02 / USER EXPERIENCE

# Workflow & screens

A small number of screens with a visible path from import to a revised plan.
| Screen | Required interactions |
| --- | --- |
| 1. Setup / guests | Load demo fixture or CSV; show row errors, confirmed count, group IDs and accessibility/warmth flags; edit and add guests. |
| 2. Venue | Generate tables with capacity; set warm/neutral zones, accessible slots and available/closed status. Use a fixed grid or simple SVG coordinates. |
| 3. Rules | Add guest pair rules; choose required or preferred where supported; detect invalid references. Show rule list and remove/edit actions. |
| 4. Seating planner | Generate button, loading/error state, table cards or SVG map; guest lookup; occupied/available seats; score and solver status. Approve validated draft. |
| 5. Change & review | Start from approved snapshot; add late RSVP, cancel guest or close table. Preview revised chart, moves and unmet preferences. Approve or discard; export CSV. |



## Happy path

Load fixture → review guests → configure tables → set rules → generate → inspect validation → approve → simulate late guests → repair → compare → approve → export.

## Interface behavior

- Show the previous approved plan until the user explicitly approves a valid draft. Edits after a solve make that draft stale; require a new solve before approval.

- Distinguish required rules from preferences using text and icons, not color alone. Show warm/accessible zones and occupancy clearly.

- For failures, retain the previous approved snapshot and explain the next action. Never display an invalid or partial plan as successful.

- Use loading and retry states. Disable repeat submissions while solving. Desktop-first; basic mobile readability is sufficient.

**Demo scenario**

Start with 392 guests and 40 tables of 10 seats (8 spare). Add 8 late RSVPs with suitable hard constraints. Compare adaptive repair against a fresh solve on the same updated inputs. If repair has zero moves, that is a valid result; include a separate table-closure fixture with sufficient spare capacity to exercise forced moves.


---


03 / FUNCTIONAL REQUIREMENTS

# Acceptance criteria

Every P0 requirement must have an observable check.
| ID | Requirement | Acceptance check |
| --- | --- | --- |
| S01 | Import and edit guest data | Reject duplicate IDs, malformed rows and unsupported statuses; show row-specific errors. Confirmed guests only are seated. |
| S02 | Configure venue | Positive capacities; 0 ≤ accessible slots ≤ capacity; stable table IDs; closed tables receive no guests. |
| S03 | Manage constraints | Reject unknown guest IDs, self-pairs and directly contradictory hard rules; do not silently weaken requirements. |
| S04 | Solve and validate | Every confirmed guest assigned exactly once; no capacity, access, hard pair or zone violations. Display solver status and elapsed time. |
| S05 | Repair from approved plan | Use old assignments; add/cancel guests or close a table; return moved guest IDs, old/new table, preference changes; never mutate approved plan. |
| S06 | Explain quality | Display hard violation count, preference counts by category, relocation count and affected tables; no claim of optimality unless proven. |
| S07 | Approve and export | Reject stale/invalid drafts; export guest_id, display_name, table_id and plan version; no conflict notes. CSV values escaped safely. |
| S08 | Persist locally | Refresh restores inputs and approved plan on same browser; reset clears saved data. No account or cross-device guarantee. |
| S09 | Cloud deployment | Deployed UI invokes actual AWS solver API; health endpoint works; logs contain request ID, status, duration, not guest names or payloads. |



## Outcome metrics

Target zero hard violations for every accepted plan. Aim for a validated 400-guest result in a 15-second solver budget and total API response under 25 seconds. Report actual success rate, p50/p95 if sample size permits, and moves compared to baseline. If target scale fails, show the largest tested feasible fixture and disclose it.


---


04 / CORE ENGINE

# Constraint optimization

OR-Tools CP-SAT, Python; table-level assignment rather than individual seat geometry.

## Decision variables and hard rules

Let x[g,t] be 1 if confirmed guest g is assigned to open table t, otherwise 0. For each guest, sum over tables equals 1. For each table, sum over guests is at most capacity. For wheelchair users, sum over those guests is at most accessible_slots. Disallowed zones or closed tables force x[g,t] = 0.

For required separate pairs (a,b), impose x[a,t] + x[b,t] ≤ 1 for every table. For required together pairs, impose x[a,t] = x[b,t]. Treat group cohesion as soft by default; do not force an oversized family to one table.

## Soft objective and adaptive repair

Initial solve: minimize a nonnegative integer preference penalty P. Use one penalty per missed warm-zone preference and a sparse family cohesion term (e.g., number of tables used by each group beyond one). Keep weights explicit and bounded. Preferred pair rules can be deferred.

Repair: define M as the number of still-confirmed guests whose previous table differs, including guests forced to move by a closure; exclude new and cancelled guests. Minimize (P_max + 1) × M + P, where P_max is a valid upper bound on all soft penalties. This makes fewer moves strictly preferable to better soft score; cap weights to avoid integer overflow. Use prior assignments as solver hints.

## Solver workflow

- Preflight: capacity and accessible-slot totals, references, contradictory rules; these checks are necessary but not sufficient for feasibility.

- Run CP-SAT with a bounded time limit; initially use 10–15 seconds and test worker count/memory. Do not read assignments if no feasible incumbent exists.

- Independently verify all hard constraints and compute score/moves from returned assignments. Never rely on solver status alone.

- Return OPTIMAL or FEASIBLE with verified plan; INFEASIBLE only if proven; UNKNOWN if no solution/proof before stopping; MODEL_INVALID as an internal error. Preserve the approved plan on failure.

**Benchmark design**

Use identical updated inputs and equal solver time limits for fresh and repair runs. Report both move counts and preference scores; do not promise improvement if the baseline is already optimal or the time limit prevents it.


---


05 / TECHNICAL DESIGN

# AWS architecture & API

A stateless synchronous solver is the fastest viable architecture for one developer.

**P0 request path**

React + Vite / Amplify Hosting → API Gateway HTTP API → Python Lambda container (OR-Tools + Pydantic) → validated JSON result → browser state / CSV export. ECR stores the image; CloudWatch records metrics and errors.
| Component | Implementation decision |
| --- | --- |
| Frontend | React, Vite, Tailwind, SVG or table grid. Browser localStorage for synthetic demo inputs and approved snapshot. |
| Backend | Python Lambda handler, Pydantic schemas, pure solver/validator modules. No FastAPI required in deployed P0. |
| Container | ECR + single-architecture Lambda base image; match image and function architecture (Mac M4 build must target chosen platform). |
| API / timeout | HTTP API has a 30-second integration limit [2]. Solver 10–15 seconds; Lambda timeout ~25 seconds, with remaining time for validation and overhead; measure cold starts. |
| Optional persistence | DynamoDB only after P0, with Cognito/JWT ownership checks; async job architecture only if needed. |
| Fallback | If container deploy blocks progress, use a small EC2 Python API with HTTPS; if scale is slow, simplify soft objective or demo smaller fixture honestly. |



## API contract
| Endpoint | Request / response |
| --- | --- |
| GET /health | 200: service status; no sensitive configuration. |
| POST /optimize | Guests, tables, rules, optional previous assignments, input revision. 200: solver status, assignments (if feasible), validation, score, move list, duration, revision. |
| HTTP errors | 422 invalid input; 429 throttled; 500 sanitized unexpected error; no internal stack trace. INFEASIBLE / UNKNOWN are normal solver outcomes (200). |



Reject requests beyond 400 confirmed guests, 50 tables, 1,000 explicit pair rules and a conservative payload cap (e.g. 512 KB); tune caps during tests. API Gateway throttle, low Lambda reserved concurrency and CORS allowlist. CORS is not authentication. Public demo processes synthetic records only.


---


06 / DATA & QUALITY

# Data contract, tests & security

Data structures are intentionally small and independently testable.
| Entity | Fields / rules |
| --- | --- |
| Guest | id, display_name, group_id, status (confirmed/cancelled), requires_accessible, prefers_warm. |
| Table | id, capacity, accessible_slots, zone (warm/neutral/cold), available, optional x/y coordinates. |
| Rule | id, type (together/separate/allowed_zone), guest IDs, zone if relevant; P0 pair/zone rules are required. |
| Plan | id, revision, status, assignments {guest_id: table_id}, metrics, prior_plan_id, moved_guests, duration_ms. |
| Event state | guests, tables, rules, input_revision, approved_snapshot, draft. Increment revision on edit; approve only matching revision. |



## Minimum test suite
| Scenario | Expected behavior |
| --- | --- |
| Small / 40 / 100 / 400 guests | Check exactly-one, capacity, accessibility, separation, together and allowed zones. Log run time and status. |
| Late guests / cancellation | Valid new plan; moved count excludes new/cancelled guests; previous snapshot unchanged until approval. |
| Closure / impossible venue | Move forced guests where feasible; impossible capacity or contradictory rules produces clear failure. |
| Timeout / bad input | No incumbent → UNKNOWN, not INFEASIBLE; invalid payload rejected; no invalid plan exported. |
| Refresh / stale draft / AWS | Reload local state; stale approval blocked; deployed API passes smoke test and rejects excessive input. |



## Privacy and cost controls

Use aliases and synthetic datasets, never sensitive guest details. Do not log payloads. Use least-privilege IAM, HTTPS, strict CORS, request bounds, throttling, short CloudWatch retention and billing alerts. Do not expose AWS credentials. Public demo is not production-ready; disable the endpoint after judging or add authentication before accepting real data.


---


07 / EXECUTION

# Four-day delivery plan

40 focused hours; schedule assumes the previously established 17–20 December window.
| Day / hours | Deliverable | Exit criterion |
| --- | --- | --- |
| Dec 17 / 11 h | Repo, schemas, fixtures, CP-SAT model, independent validation, API and container deploy smoke test. | Small fixture solves locally and on AWS. |
| Dec 18 / 11 h | React UI, CSV import, table and rule forms, map, API integration, approved snapshot. | Generate and approve a plan from hosted UI. |
| Dec 19 / 11 h | Adaptive repair, diff, export, local persistence, 400-guest benchmarks, security and integration tests. | P0 feature freeze by evening; complete flow works. |
| Dec 20 / 7 h | Regression tests, polish, README, architecture, record and upload demo, submit. | Submit by 20:00 IST; retain buffer before midnight. |



## Budget guardrails (planning allocations, not quotes)
| Service group | Allocation |
| --- | --- |
| Lambda + API Gateway + ECR | $8 |
| Amplify Hosting + CloudWatch | $5 |
| Optional Bedrock / DynamoDB | $2 |
| Unallocated reserve | $85 |



Confirm credit balance and eligibility. Set AWS Budgets alerts at $10, $25 and $50; alerts are not hard spending caps. Keep region consistent and clean up unused resources. No paid third-party APIs needed.

## Submission and demo (2 min 50 sec)

0:00–0:20 problem; 0:20–0:55 import and configure; 0:55–1:25 show verified plan; 1:25–2:05 simulate late arrival / closure and compare moves; 2:05–2:30 show failure handling; 2:30–2:50 show deployed AWS architecture and actual metrics. Public GitHub repo, README, short write-up, YouTube demo under three minutes; disclose AI tools and external dependencies. Recheck organizer portal requirements before submitting.

## Definition of done

All P0 acceptance checks pass; AWS URL works; demo uses synthetic data; measured results recorded; repo contains reproducible setup and no secrets. No P1 work until this gate is met.


---


08 / IMPLEMENTATION NOTES

# Build order & references

Use this page as the handoff for the primary coding agent.

## Suggested repository layout
| Path | Purpose |
| --- | --- |
| backend/models.py | Input/output schemas and validation. |
| backend/solver.py | CP-SAT model and objectives, no AWS dependencies. |
| backend/validator.py | Independent assignment validation and metrics. |
| backend/handler.py | Lambda HTTP adapter and error mapping. |
| backend/tests/ | Small deterministic fixtures and regression tests. |
| frontend/src/ | React views, CSV parsing, API client, state, seating visualization. |
| fixtures/ | Seeded synthetic guest lists and expected scenarios. |
| infra/ | Lambda Dockerfile or container config, deployment instructions, IAM notes. |
| README.md | Setup, AWS architecture, actual benchmark data, limitations, credits and AI disclosure. |



## Implementation sequence

1. Models and fixtures. 2. Independent validator. 3. Initial solver. 4. Repair objective and tests. 5. HTTP adapter and AWS smoke test. 6. React workflow and visualization. 7. Approval/export and failure states. 8. Full deployment and submission. Commit after each tested milestone; avoid parallel agents editing the same files.

## References

- [Organizer event and rules](https://www.wemakedevs.org/aws/winter)

- [Organizer rules](https://www.wemakedevs.org/aws/winter/rules)

- [[1] OR-Tools CP-SAT documentation](https://developers.google.com/optimization/cp/cp_solver/)

- [[2] API Gateway HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)

- [[3] Python Lambda container deployment](https://docs.aws.amazon.com/lambda/latest/dg/python-image.html)

- [[4] OR-Tools solver limits](https://developers.google.com/optimization/cp/cp_tasks)

Design basis: previous ShaadiOS PRD v1.0 and solo-scope discussion. The event schedule is carried forward from earlier organizer review; verify any last-minute updates in the official portal. No AWS resources provisioned or performance tests executed for this document.