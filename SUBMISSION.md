# ShaadiOS · Winter Hacks 2026

Dinner has started at a winter wedding. The heater at Asha’s table fails. She needs warmth and an accessible seat, Ravi has to stay with her, and every table is full. Which guests should the ushers ask to move?

[Try the planner](https://main.dd6uwc3os1fif.amplifyapp.com) with the synthetic Winter reception sample. Generate and approve the chart, find Asha, choose **Heater failed** and preview the repair.

## What the organizer sees

In the recorded run, Asha and Ravi had to leave together. Two other people had to make room. **Four moves were necessary, and four were enough.** The repair kept 36 people at their tables. A fresh solve of the same change moved 27. Both satisfied every required rule and met 8 of 17 warmth preferences, down from 17 before the failure. The organizer can inspect this trade-off before approval. Ushers receive names and destinations without private reasons.

At a second reception, eight late arrivals took attendance from 392 to 400 without moving a returning guest. Closing a ten-seat table then left ten people without places. ShaadiOS explained the shortage and kept the approved seating available for export.

## How it works on AWS

AWS Amplify serves the React planner. Organizers can import CSVs, vary table sizes and review simple English or Hinglish rules. In Sydney, API Gateway invokes a Python Lambda packaged through Amazon ECR. OR-Tools CP-SAT prioritizes keeping returning guests seated, then optimizes comfort and family grouping. An independent validator checks every assignment. CloudWatch records request IDs, status and timing. Approval stays in the browser.

The demo uses synthetic guests and one event per browser. Solve times vary. The recorded 400-person repair took 2.36 seconds from the browser, and a previous trial took 38.06 seconds. [Reproduction steps and measurements](README.md) include both cases.

Built with OpenAI Codex for coding, tests, documentation and demo preparation. The video uses Kokoro synthetic narration. The public rule parser uses local phrase matching. The optional Bedrock integration was tested with simulated responses only.
