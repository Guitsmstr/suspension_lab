# E2-S16 — evidence (2026-12-23)

Development Mac, 1440 × 900 window. `before-after.jpg`: left E2-S14, right this story.

| Check | Result |
|---|---|
| Physics suite, typecheck, lint, build | pass; nothing recaptured |
| Unit tests | 76 pass |
| Launch, touch and ring suites, `CHECK_GPU=1` | 0 failures; ring ran before the last Baja grass reduction |
| Frame time with display sync | 16.7 ms median and p95 up to 16.8 ms in Alta and Baja |
| GPU time per frame, start line | Alta 8.4 ms (E2-S14: 7.5); Baja 4.7 ms (3.9), before the Baja grass reduction |
| Uncapped p95 at the ford, Alta | 26.1 ms (E2-S14: 20.1): isolated slow frames |
| Draw calls | PC 132 of 180; phone profile 91 of 100 |
| Cocora assets | about 5.7 MB; water sounds 318 KB opus or 659 KB mp3 |
| Water sound | no level jump at loop seams; hardest pass peaks at -0.2 dBFS (before: clipped at +1.5) |

## Not measured

A real phone, a slower PC, Safari, and the launch suite in software rendering. The sound was set by analysis, not by ear.

## Pending

Independent validation.
