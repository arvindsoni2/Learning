# Blast Radius: an SAA-C03 game (sample)

You are the on-call architect for a ticket site on a big on-sale night. Pick a service for each of five slots within a budget, then live through five pages: a traffic rush, Spot reclaim, an AZ outage, a bad release and an audit. The AWS rules decide what survives.

- **Play:** open [`index.html`](index.html). Add `?seed=7` to replay a specific night.
- **Exam check:** [`quiz.html`](quiz.html) has 8 exam-style questions on the same rules, applied to new businesses.
- **Design brief, sources and open questions:** [`design/brief.md`](design/brief.md)
- **Rule tests:** `node --test saa-c03-game/tests/rules.test.mjs`

## Concepts in this sample night

| Concept | Where it bites in the game | Exam task | Handbook |
|---|---|---|---|
| Auto Scaling across AZs, ALB health checks | The rush and AZ-a going dark | 2.2, 3.2 | [Floor 4](../saa-c03-handbook/index.html#f4) |
| Spot vs On-Demand vs a mixed instances policy | Spot capacity reclaimed mid-rush | 4.2 | [Floor 4](../saa-c03-handbook/index.html#f4) |
| SQS buffering and visibility timeout; SNS isn't a buffer | Rush, failover, bad release | 2.1 | [Floor 7](../saa-c03-handbook/index.html#f7) |
| RDS Multi-AZ vs read replica vs Single-AZ, and PITR | AZ-a going dark (with a decision if you're paged) | 2.2, 3.3 | [Floor 6](../saa-c03-handbook/index.html#f6) |
| CloudFront vs S3 in one Region | Seat map speed for fans in Asia | 3.4 | [Floor 3](../saa-c03-handbook/index.html#f3) |
| S3 storage classes and Glacier retrieval tiers | The regulator's two-hour request | 3.1, 4.1 | [Floor 5](../saa-c03-handbook/index.html#f5) |
| "Most cost-effective" | Gold vs Silver grading | 4.x | [Floor 10](../saa-c03-handbook/index.html#f10) |

Built with the [Game-Anything](https://github.com/HKUDS/Game-Anything) workflow (MIT).
