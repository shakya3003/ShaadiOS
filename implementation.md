# ShaadiOS implementation plan

**Winter Hacks · 17–20 December 2026 · one developer · 40 focused hours · IST**

**Lead the demo with a full wedding and a failed heater.** Dinner has started. Asha needs a warm, accessible place and Ravi must sit with her. Every seat is taken. How many people actually have to change tables, and who should the ushers speak to?

The [organizer’s brief](https://www.wemakedevs.org/aws/winter) already suggests wedding seating and late RSVPs. Our contribution is to **explain why a repair needs a certain number of moves**, show the comfort trade-off and give the organizer a short list to act on. The heater failure is a manual zone edit. It uses the AWS solver, approval flow and table grid already in the PRD.

Use the [PRD](ShaadiOS_Solo_Hackathon_PRD%20%281%29.md) for scope, [context.md](context.md) for the handoff and [README.md](README.md) for setup. **P0, browser rule review and custom seating are deployed and verified. Final checks and write-up complete. Narrated demo ready for upload.** The [hosted planner](https://main.dd6uwc3os1fif.amplifyapp.com) generates and approves plans, keeps the approved chart through edits and rejects late responses. Sydney also verified the eight-guest closure, the 40-guest heater swap and one feasible 400-guest solve. See [measurements](README.md#first-scale-checks). Acceptance counts below are targets unless marked verified.

| Day | Finish line |
| --- | --- |
| [17 Dec · 11 h](#day-1) | Prove the eight-guest closure on AWS, test the full-room swap and take a first timing at 400 guests. |
| [18 Dec · 11 h](#day-2) | Approve a full 40-guest plan in the hosted UI. Find Asha and change her table’s zone. |
| [19 Dec · 11 h](#day-3) | Explain and approve a repair, show the ushers who moved, export the chart and record fair comparisons. |
| [20 Dec · 7 h](#day-4) | Verify the submission links and submit by 20:00 IST. |

## Before kickoff

- [ ] Confirm tour registration and Winter Hacks check-in. If pursuing the Amazon interview fast-track, verify student status and profile details **before kickoff**. The [rules, sections 01 and 06](https://www.wemakedevs.org/aws/winter/rules) allow later verification for general entry. Start project code and Git history **at or after 08:00 IST on 17 December**.
- [x] Confirm the container build environment. AWS CLI v2, SAM CLI and [local Docker](infra/README.md#deploy-with-local-docker) with Buildx produced a tested `linux/amd64` image from the deployment archive. Sydney's standard Linux CodeBuild quotas were zero.

## The heater failure

Build this scenario after kickoff. Keep the [eight-guest closure](#first-acceptance-test) as the first engineering test. The cases exercise different rules. A cold table can still seat guests, while a closed table must be empty.

1. **Fill the hall.** Use 40 synthetic guests and four tables of ten. Two warm tables have one accessible slot each. Two neutral tables have none. Asha requires warmth and an accessible slot. Ravi is her required companion. Noor needs the other accessible slot and may sit in any zone. Give 17 other guests only a warmth preference. Leave the remaining 20 unrestricted.
2. **Approve the initial result.** Find Asha by ID in the approved plan. On her table, choose **Heater failed**. Change only its zone from warm to cold. Keep its seats and accessible slot available. The original chart stays visible while AWS computes the draft.
3. **Explain the count.** Asha and Ravi must leave together. The other warm table is full, so two occupants must leave it. Noor is one because Asha needs its only accessible slot. Noor and any other occupant of that table can take the vacated seats. This proves four moves are necessary and sufficient for this example. Let the solver select the fourth guest.
4. **Make the result easy to check.** Highlight the affected tables and list the moves with old and new table IDs. Show guests staying put, hard violations, warmth preferences met before and after, and elapsed time. For a verified four-move result the expected summary is **36 stay · 4 move · 0 hard violations**. Display the actual output even when it differs.
5. **Hand it to the ushers.** On approval, reuse the move rows grouped by departure table. Show the approved version, alias and destination. Keep organizer-only explanations and accessibility details off the usher list. Preserve the full approved CSV export.

**Why comfort belongs on screen.** Initially all 17 warmth preferences can be met. After the failure, Asha and Ravi occupy two of ten warm seats. At most eight of the 17 preferences can be met even with zero hard violations. Show the measured counts. This helps the organizer decide whether to accept the swap or restore heating.

The numeric explanation has [strict conditions](context.md#explaining-a-repair). If the room has a free seat or the guest list changes, show measured moves only. If time is tight, use the zone selector and explain the count in the recording.

## Day 1

**Thu 17 Dec · 11 h · Prove the solver on AWS**

| Focused time | Work in order | Check before moving on |
| --- | --- | --- |
| 0–30 min | Create the repo, ignore secrets and build artifacts, select the AWS account and region, configure spend alerts. | **Verified.** The project uses Sydney (`ap-southeast-2`). AWS reported $100 in free-plan credits at setup. Confirmed the $10, $25 and $50 email alerts before credits and refunds. Per-service credit coverage remains unconfirmed. |
| 30–90 min | Create a Python 3.12 environment. Pin Pydantic, pytest and [OR-Tools](https://pypi.org/project/ortools/#files). Define the guest, table, rule and plan models. Enter the example below. | CP-SAT imports and the example parses. Duplicate IDs fail. |
| 1.5–3 h | Write the independent validator, score and move counter first. Test a broken assignment for each hard rule. | **Complete locally.** [Tests](backend/tests/test_scaffold.py) verify the example, score, moves and violation codes for each hard rule. |
| 3–5 h | Model only confirmed guests and open, allowed tables. Add capacity, access, pairs, zones and the preference penalty. | **Complete locally.** [Tests](backend/tests/test_solver.py) verified eight guests seated, zero hard violations and an optimal penalty of 1 without fixing a particular arrangement. |
| 5–6.5 h | Add the repair objective, hints and move list. Test cancellation, closure and a zone change that keeps seats open. | **Complete locally.** [Tests](backend/tests/test_solver.py) verified two moves for the K closure, zero for a preference-only edit and correct moves for arrivals, cancellations and open-table zone changes. |
| 6.5–7.5 h | Wire the HTTP adapter, preflight, safe errors and bounded solve. | **Complete locally.** [Route](backend/tests/test_scaffold.py) and [request tests](backend/tests/test_requests.py) verified health, initial and repair results, invalid input, infeasibility, simulated timeout, safe errors and the search limit. |
| 7.5–10 h | Deploy the image and routes using the [AWS steps](#aws-deployment). | **Verified on AWS, 18 Dec.** All five [smoke cases](infra/smoke.py) and the extra size-limit check matched CloudWatch. Confirmed the image digest, route throttles, CORS and retention. [First health check](README.md#aws-deployment) took 15.827 s including an initialization timeout and successful retry. |
| 10–11 h | Generate the [40-guest heater case](#the-heater-failure) and a seeded 400-guest list. Run the small repair and a first 400-guest solve on AWS. | **Verified on AWS, 18 Dec.** The heater repair moved four, kept 36 seated and met 8/17 warmth requests. The first 400-guest run was feasible in 16.461 s. Both passed independent validation. [Results](README.md#first-scale-checks). |

### First acceptance test

Use this **fixed approved snapshot** for repair. Initial solves may return any valid seating arrangement.

| Table | Zone | Seats | Accessible slots | Approved guests |
| --- | --- | --- | --- | --- |
| W | Warm | 4 | 1 | A, B, C, D |
| N | Neutral | 4 | 1 | E, F |
| K | Cold | 4 | 0 | G, H |

A and E need accessible seating. B must sit in the warm zone with A. C and G must sit apart. G and H share a family ID. D and H prefer warmth. All eight are confirmed.

- [x] **Validate** the snapshot. Verified zero violations, one missed warmth preference and zero family splits. Moving E to K fails the accessible-slot check even though K has free seats.
- [x] **Close K.** Both local and AWS runs produced the hand-checked repair. Gita and Hari moved from K to N, A–F stayed put and all hard rules passed. Exhaustive enumeration confirmed this was the only valid two-move repair.
- [x] **Remove N’s accessible slot while K stays closed.** The local and AWS APIs reported `INFEASIBLE` with one missing accessible slot and zero missing seats. Neither returned a draft. The approved assignments stayed unchanged.

## Day 2

**Fri 18 Dec · 11 h · Generate and approve from a hosted browser**

- [x] **2 h** — Build one React workspace with sample data. Wire Generate to the deployed API, render status, duration and validation, then publish a first Amplify build. Check CORS immediately. **Verified 18 Dec.** Signed-out Chrome solved 40 guests on [Amplify](https://main.dd6uwc3os1fif.amplifyapp.com). API preflight, table search and mobile width passed.
- [x] **2.5 h** — Add CSV parsing with row errors, guest add/edit/remove, cancellation, group IDs, warmth and accessibility flags. Show confirmed count against open seats. **Verified locally.** CSV, guest edits, cancellation and linked rule removal passed. **20 Dec extension verified on Amplify.** [Custom setup](README.md#custom-seating) supports 1–400 confirmed guests, chosen cancellations and adding numbered aliases while retaining approved seating.
- [x] **2 h** — Add table generation, stable IDs, capacity, slots, zone and availability. Support adding, editing and removing pair and allowed-zone rules. Label **Requires warmth** separately from **Prefers warmth**. **Verified locally.** Stable IDs, zone-only edits, closures, rule changes and invalid inputs tested. **20 Dec extension verified on Amplify.** [Individual sizes, automatic table count and exact fit](README.md#hosted-seating-checks) passed, including 50 tables.
- [x] **2.5 h** — Build searchable table cards with occupancy, accessible slots and zone. Show missed warmth, family splits and hard violations. Reserve space beside the grid for the move list. Keep the same card positions across revisions. **Verified locally.** Search retains table order and the detail panel reports warmth, seating and access.
- [x] **2 h** — Wire approval and revision checks, busy and retry states. Redeploy. Approve 40 guests, find Asha, edit her zone and confirm the approved chart stays intact. Edit during a request and prove the late response cannot be approved. **Verified on Amplify, 18 Dec.** Approved 40 guests, located Asha, held a real repair response until a second edit and confirmed version 1 stayed intact. Discard restored the original zone. The next valid repair became version 2 only on approval. [Evidence](README.md#approval-check).

## Day 3

**Sat 19 Dec · 11 h · Finish repair and freeze P0**

- [x] **2 h** — Preview late RSVPs, cancellations, closure and zone edits against one approved copy. Diff affected tables, guest moves and preference changes. Support discard and approval. Run a separate fresh comparison without overwriting the draft. **Verified locally, 18 Dec.** Chrome showed four repair moves and 26 fresh moves on one heater run. A closure combined with one arrival and one cancellation produced nine moves and 30 unchanged. Discard restored version 2. [Review](frontend/src/components/RepairReview.tsx).
- [x] **1 h** — Reuse the diff for the [heater explanation](context.md#explaining-a-repair) and approved usher list. Test the full case and the spare-seat counterexample. Offer the heater shortcut if time permits. **Verified locally, 18 Dec.** The heater shortcut changed only the zone. Full hall gave four moves and the matching lower bound. One cancellation gave three moves and no bound. [Ushers](frontend/src/components/UsherList.tsx) saw only approved version 2 and the departure groups.
- [x] **1.5 h** — Persist editable inputs and approved data. Restore on refresh, clear on reset and export approved CSV. Check commas, quotes, newlines and [formula-like cells](https://owasp.org/www-community/attacks/CSV_Injection). **Verified locally, 18 Dec.** Chrome reloaded working edits and approved v2, dropped the repair draft and kept all 40 original approved rows in the downloaded CSV. Reset survived reload. [Storage and CSV tests](frontend/src/storage.test.ts).
- [x] **3 h** — Extend the seeded lists into [benchmark scenarios](#benchmarks) and run them locally and on AWS. Tune only the slowest observed step. Choose the largest reliable example for recording. **Verified in both environments, 18 Dec.** [80 calls](README.md#paired-trials) included 68 validated seatings and 12 expected shortages. AWS late-RSVP repairs moved zero guests. One took 38.062 s outside the target despite a warm 1.744 s handler. Use the 40-person heater case live, with recorded 400-person results and the slow call disclosed.
- [x] **2 h** — Run the [release checks](#release-checks) against the deployed build. Fix any path that can lose an approved plan or accept invalid data. **P0 verified, 18 Dec.** [Amplify job 3](README.md#hosted-release-check) passed the signed-out workflows, including a zero-move repair at 400, a ten-seat shortfall and approved CSV after refresh. All 147 tests passed. Six live HTTP checks matched CloudWatch.
- [ ] **Optional P1 · approved after P0** — Check Bedrock availability and cost in Sydney. Translate natural language into proposed rules for explicit organizer review. Validate every rule and keep all assignments in CP-SAT. Preserve manual editing if unavailable. **Partially complete, 19 Dec.** [Amplify job 4](README.md#hosted-rule-review) verified the English and Hinglish browser parser, explicit review, manual editing and two valid Sydney solves. Access and prices checked. The [local Bedrock adapter](README.md#optional-bedrock-suggestions) passed simulated tests. AWS returned `NOT_AUTHORIZED`. Only live model verification remains open.
- [x] **1.5 h** — Rehearse and save a backup recording. Freeze features by evening. If the core flow is unstable, spend the extra hour above on repairs. Keep the heater example as a manual zone edit. Protect validation, approval, comparison, persistence and export. **Verified 20 Dec.** Recorded the production heater, usher, late-arrival, shortage and export flows. The backup decoded in full. Application code is frozen at `4f18b66`.

## Day 4

**Sun 20 Dec · 7 h · Submit by 20:00 IST**

- [x] **1.5 h** — Test from a clean browser and a clean checkout. Run the final regression suite. Check the hosted URL, AWS logs, public files and Git history for secrets. **Verified 20 Dec.** Clean install and 270 tests passed. All 10 rebuilt assets matched job 5. All six signed-out recording requests matched the Sydney logs. Project files and nine Git snapshots passed the pattern check.
- [x] **1.5 h** — Finish the README and short write-up with the user problem, reproducible setup, architecture, actual results, limitations, licenses, credits and AI tools used. **Verified 20 Dec.** Added the [write-up](SUBMISSION.md), reproducible checkout instructions, diagram, observed results, limitations, dependency license details and credits.
- [ ] **2.5 h** — Record and upload a public or unlisted YouTube video. Aim for 2:50. Keep the backup until upload and playback work. **Partially complete, 20 Dec.** The 2:26 narrated 1080p video and subtitles passed local checks. YouTube upload and signed-out playback remain open.
- [ ] **1.5 h** — Test repo, demo and video links signed out. Submit the public repo, video and write-up on the event form and save confirmation. The [official deadline](https://www.wemakedevs.org/aws/winter) is midnight at the end of Sunday IST. Keep the last four hours as contingency. **Partially verified, 20 Dec.** Signed-out Chrome loaded the [repository](https://github.com/shakya3003/ShaadiOS), [write-up](SUBMISSION.md), comparison image and live app. API health and Custom setup passed. Public or unlisted YouTube playback, event check-in and submission confirmation remain unverified.

## AWS deployment

```mermaid
flowchart LR
    H[Amplify Hosting] -->|React app| B[Browser]
    B <-->|HTTPS JSON| A[API Gateway HTTP API]
    A <--> L["Lambda · CP-SAT and validator"]
    E[Private ECR image] --> L
    L -->|Request ID, status, timing| C[CloudWatch]
    B <-->|Inputs and approved plan| S[localStorage]
```

1. **Start in one region.** Use the project’s Sydney region (`ap-southeast-2`). Aim for **under $15**. Check credit eligibility and set the PRD’s $10, $25 and $50 [budget alerts](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html). Review spend at $10. Notifications can lag and cannot cap charges.
2. **Package once per version.** Use local Docker or upload a clean archive to CloudShell. Use a [Python 3.12 Lambda image](https://docs.aws.amazon.com/lambda/latest/dg/python-image.html) with pinned runtime dependencies installed inside Linux. Build with `--platform linux/amd64 --provenance=false`, target Lambda `x86_64`, test the handler and [push to private ECR](https://docs.aws.amazon.com/cloudshell/latest/userguide/tutorial-docker-cli.html) in the same region. Tag by clean commit or hash the build inputs for an archive. Exclude local virtual environments and credentials.
3. **Deploy one small stack.** Use [SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-resource-function.html) with the pushed image URI, a logging-only execution role, short log retention, `GET /health`, `POST /optimize` and the API URL as output. Start with 2,048 MB, one CP-SAT worker and a 25 s Lambda timeout. Budget 10–15 s for solving, leaving time for parsing, model construction, checking and serialization. Measure cold starts against the [30 s HTTP API limit](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html).
4. **Bound public access.** Use synthetic data only. Enforce the [request limits](context.md#api-contract), [route throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) and low [reserved concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html) where account quota allows. Keep logs to request ID, status and timing. Inspect an error log too.
5. **Connect the browser.** Set only the public API URL in `VITE_API_BASE_URL`. Upload the contents of `frontend/dist/` as a [prebuilt Amplify app](https://docs.aws.amazon.com/amplify/latest/userguide/manual-deploys.html). Allow the exact hosted origin via [API Gateway CORS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-cors.html). Keep localhost for development only. CORS provides no authentication. Verify the hosted browser can solve and match a request ID in CloudWatch.
6. **If blocked**, spend up to 90 minutes troubleshooting container packaging. Switch between CloudShell and local Docker for build-tool issues. If Lambda packaging remains blocked, use the PRD’s small EC2 HTTPS fallback with the same solver, checks, API contract and throttling.
7. **After judging**, disable public access and remove unused compute, images, hosting and logs. Confirm spend.

## Benchmarks

| Synthetic case | What to demonstrate |
| --- | --- |
| 40 guests, 4 × 10 seats | [Heater failure](#the-heater-failure). Check for four moves, 36 unchanged and zero hard violations. Inspect warmth preferences independently. Record the actual result. |
| Same baseline, one cancellation | Cancel any guest other than Noor at the other warm table in the same edit as the heater failure. Three moves now suffice. The cancelled guest is excluded. The full-room explanation must disappear. |
| 40 guests, 5 × 10 seats | Separately close an occupied table. Prepare a known feasible redistribution and retain the original snapshot. Everyone at the closed table must move. |
| 100 guests | Mix zones, accessible seats, families and required pairs. Cancel a seated guest and check that the guest disappears without adding a move. |
| 392 → 400 guests, 40 × 10 seats | Generate a valid full example, hold out eight RSVPs and their dependent rules, solve and approve 392, then restore the eight and their rules. Zero moves is a legitimate result. |
| 400 guests, 39 open tables of 10 | Demonstrate a shortage of ten seats. Use this as failure handling. A successful closure needs the separate spare-capacity case. |

For each change, keep a single approved baseline. Run repair and fresh solve as **two separate requests** so their time budgets never share one gateway timeout. Use identical updated data, worker count, seed and time limit. Compare both validated outputs to the baseline using stable table IDs. Show each run’s moves, warmth preferences met, family splits and elapsed time. Include ties and losses. Only report a difference if both runs passed validation.

Record fixture, environment, cold/warm start, attempts, status, hard violations, solver time, end-to-end time, moves and preference penalties. Start with three paired trials per size. Show raw times and success counts for small samples. Report p50 and p95 only with enough runs. If 400 times out, profile model construction, skip family terms for singletons and retest. If it still fails, show the largest verified scale and disclose the failed runs.

## Release checks

| PRD | Observable pass condition |
| --- | --- |
| S01–S03 | Bad CSV rows, duplicate IDs and unsupported statuses are identified. Invalid capacity, excess slots, missing IDs, self-pairs and contradictory rules are blocked. Closed tables stay empty. |
| S04–S06 | Every confirmed guest appears once. Hard rules independently pass. Timeouts without a solution show `UNKNOWN`. The closure, arrival, cancellation and heater cases show correct moves and comfort changes. Disable the explanation when its assumptions fail. |
| S07–S08 | Edits invalidate drafts. Discard, failure and refresh preserve approved data. The usher list reflects only the last approved move rows and omits reasons. CSV has four columns including the approved version. Reset clears local data. |
| S09 | Signed-out hosted UI calls the real solver. Health succeeds. Oversized input is rejected. Throttling is configured. Logs omit guest data. The repo contains only synthetic guests and no AWS keys. |

## Video outline

The [judges rely on the recording](https://www.wemakedevs.org/aws/winter/rules). Show AWS in action and keep the video under three minutes.

| Time | On screen |
| --- | --- |
| 0:00–0:12 | Open on a full hall. “Dinner has started. Asha’s heater just failed. Who needs to change tables?” |
| 0:12–0:35 | Show the 40-guest input, required pair and accessibility slots. Generate, validate, approve and locate Asha. |
| 0:35–1:10 | Change the zone, keep the table open and show the AWS repair. Explain why two guests leave and two must make room. Inspect actual moves and warmth changes. |
| 1:10–1:35 | Compare to the fresh solve. Approve and show the exact list the ushers need. |
| 1:35–2:05 | Switch to the separate late-RSVP run. Show the largest verified scale and actual move counts. Label recorded runs with their guest counts. |
| 2:05–2:25 | Close a table at capacity. Show the shortfall and export the surviving approved plan. |
| 2:25–2:50 | Match an earlier request ID to a redacted Lambda log. Show measured latency and the AWS architecture. |
