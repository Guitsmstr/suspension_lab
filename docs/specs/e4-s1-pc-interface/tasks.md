# E4-S1 · PC interface — tasks

One conventional commit each; `./scripts/validate.sh` before every commit.

- [x] T1 · Settings store and screen state machine, with unit tests (R5, R12, R13)
- [x] T2 · Graphics level applied live in every track, with resource disposal (R15–R18)
- [x] T3 · Driving HUD, Cocora HUD, key help and messages (R6–R10)
- [x] T4 · Start screen with car pictures and track outlines (R1–R4)
- [x] T5 · Pause and settings, fps counter (R11, R14, R19, R24)
- [x] T6 · Tuning drawer with help texts and restore (R20, R21)
- [x] T7 · Launch suite, keyboard and contrast checks, three sizes, touch regression, parity, evidence (R22, R23, R25)

Order: T1 → T2 → T3 → T4 → T5 → T6 → T7 (all touch `main.ts` or `index.html`, so none run in parallel).
