# Blast Radius: design brief (sample)

Built with the [Game-Anything](https://github.com/HKUDS/Game-Anything) workflow (clarify → style → greybox → slice). This folder holds the **greybox sample**: one playable night for review before the full build.

## Owner's words

> Use this skill https://github.com/HKUDS/Game-Anything — and create AWS saac03 exam concepts and quizzes. Create a small sample for me to review before building full. It should go to learn repo.

## How "concepts and quizzes" maps to Game-Anything

Game-Anything's product rules forbid quizzes and lesson screens *inside* a game. Instead, the exam concepts become the rules that decide outcomes. So the sample is split in two:

| Piece | What it is |
|---|---|
| **The game** (`index.html`) | You design the architecture, then live through the night. Each concept appears as a *ruling*: what happened and the AWS rule that caused it. |
| **Exam check** (`quiz.html`) | Eight exam-style questions, kept outside the game. They test the same rules on new businesses, and three of them flip the game's answer. |

The concept explanations themselves stay in the existing [SAA-C03 Handbook](../../saa-c03-handbook/index.html). Every ruling and every quiz explanation links to the matching floor.

## Pitch

**Role:** on-call solutions architect. **Repeated action:** choose a service for each slot, then handle the pages that come in. **Stakes:** an exam-style brief (four requirements and a budget). **Hook (one sentence):** *A read replica isn't a standby, and SNS isn't a queue.* **Big moment:** AZ-a goes dark mid-evening while you watch the database either fail over by itself or wait for you.

- Genre: tower defence with authored waves. You build defences, then incidents test each lane (teardown: `ga-game-design/teardowns/tower-defense.md`, "authored waves at visible junctions").
- Session: about 4 minutes per night. Replayable on new seeds, where timings vary within AWS's documented ranges.

## Defaults used for this sample (`assumed: true`, pending your answers)

- **Domain boundary.** In: one three-tier web app in one Region. Slots for compute, decoupling, RDS, static delivery and S3 archive. Five authored incidents. Out (for now): IAM/security, networking detail (NAT, endpoints), multi-Region DR, analytics.
- **Audience.** You, solo, preparing for SAA-C03. Adult.
- **Look.** Matches the handbook's sketchnote style (graph paper, Kalam, ink outlines). The nearest Game-Anything style pack is *Ink & Paper*.
- **Language.** English (en-GB) only. Game-Anything's catalogue default of zh-CN plus en is dropped.
- **Platform.** Phone first, also desktop, using touch or mouse.
- **Agent support.** Kept light. `rules.js` is pure and seeded, with `create`, `legal`, `apply`, `observe` and `verify` functions. Node tests check determinism, that informed play beats random, and ablations. The full run card and held-out seed splits come with the full build.
- **Prices.** Game credits that keep AWS's relative prices (Spot is far cheaper than On-Demand, Multi-AZ costs about twice Single-AZ, and the S3 classes are in price order).

## Requirements in the sample night

| ID | Requirement | Decided by |
|---|---|---|
| R1 | Stay up through the rush and an AZ failure (≤ 5 min down) | Auto Scaling across 2 AZs, Spot vs On-Demand, Multi-AZ vs replica vs Single-AZ |
| R2 | Never lose an order | SQS vs SNS vs direct writes; synchronous vs asynchronous replication; PITR window |
| R3 | Seat map loads fast in Europe and Asia | CloudFront vs S3 in one Region vs the web servers |
| R4 | Any refund record within 2 hours (kept 7 years) | S3 storage class and Glacier retrieval option |
| R5 | ≤ 80 credits a month | Gold for the lowest spend that meets everything (63–64), Silver for any other design that meets the brief |

An exhaustive search over all 540 designs finds exactly 5 that meet the brief: 2 Gold and 3 Silver.

## Deciding rules and sources

| Rule | Source |
|---|---|
| RDS Multi-AZ fails over automatically, typically in 60–120 s, to a synchronous standby | RDS User Guide, *Failing over a Multi-AZ DB instance* |
| RDS read replicas replicate asynchronously and must be promoted manually | RDS User Guide, *Working with read replicas* |
| RDS latest restorable time is typically within the last 5 minutes | RDS User Guide, *Point-in-time recovery* |
| SQS keeps messages until deleted (default retention 4 days, max 14). Undeleted messages reappear after the visibility timeout | SQS Developer Guide |
| SNS retries HTTP/S delivery (default 3 retries, 20 s apart), then discards the message unless a DLQ is attached | SNS Developer Guide, *Message delivery retries* / *Dead-letter queues* |
| EC2 Spot instances get a two-minute interruption notice | EC2 User Guide, *Spot Instance interruptions* |
| Glacier Flexible Retrieval: expedited 1–5 min, standard 3–5 h, bulk 5–12 h. Deep Archive: standard ≤ 12 h, bulk ≤ 48 h, no expedited | S3 User Guide, *Understanding archive retrieval options* |
| Glacier Instant Retrieval returns data in milliseconds | S3 User Guide, *Glacier storage classes* |
| S3 One Zone-IA stores data in a single AZ | S3 User Guide, *Storage classes* |

`tests/rules.test.mjs` flips each rule in turn and checks that the outcome changes.

## Questions for you before the full build

1. **Scope.** (default) Eight nights, one per exam domain pair, about 40 incidents in total. Or a shorter 4-night run, or one long campaign?
2. **Pacing.** (default) You click through each page. Or a real-time mode where pages arrive on a clock and some decisions are timed?
3. **Difficulty.** (default) The brief lists requirements but incidents are a surprise. Or show a forecast of incident silhouettes (easier)? Or hide some requirements in client small talk (harder, closer to exam wording)?
4. **Quizzes.** (default) One exam check of 8–10 questions per night, plus a final 65-question mock. Or reuse the handbook's mock exam?
5. **Look.** (default) Keep the handbook sketchnote style. Or try a dark "night shift" console look?
6. **Agents.** (default) Light: seeded rules and tests only. Or full Game-Anything agent support (headless runner, baselines, run card)?
