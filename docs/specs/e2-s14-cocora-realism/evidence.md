# E2-S14 — evidence (2026-12-22)

Development Mac, 1440 × 900 window. Before/after: `before-after.jpg` (left: before, right: final).

| Check | Result |
|---|---|
| Physics suite | all pass; recordings and corridor mesh agreement unchanged, nothing recaptured (R8) |
| Unit tests, typecheck, lint, build | 61 pass, clean |
| Launch, touch and ring suites, `CHECK_GPU=1` | 0 failures |
| Launch suite, software rendering | 0 failures in 7.5 min, run before the final commit split and not repeated after it |
| Frame time with display sync, driving from four spots | Alta 16.7 ms median, 16.8 ms p95 at density 1.5; Baja the same at density 1 (R9) |
| Frame time uncapped, median | Alta 14.0–15.4 ms at density 1.5, p95 31–34 ms; Baja 5.2–9.0 ms |
| Same, before this story | Alta 12.1–15.2 ms at density 2; Baja 3.0–6.8 ms |
| Draw calls | PC 131 of 180; phone profile 90 of 100 |
| Props clear of the corridor below 3.5 m | at least 0.27 m, both levels, two seeds |
| Cocora assets | about 4.1 MB, loaded only with Cocora (R10) |
| Load to playable in Cocora | about 1.2 s from the local server |

Alta has little headroom on this Mac: a slower PC will probably need Baja.

## Not measured

A slower PC and a real phone. The stream outside the ford has no water drag (accepted in the spec).

## Pending

Independent validation and stakeholder review.
