# E2-S2 — Reference data: Renault Kwid Outsider 1.0 SCe (Brazil, 2025 MY)

Primary source **[R]**: Renault do Brasil, *Catálogo Kwid*, March 2025 (pp. 7, 13, 15–17) —
https://cdn.group.renault.com/ren/br/renault-new-cars/editorial/2025/catalogo/abril/AF_RMA002525_Catalogo_Kwid.pdf.asset.pdf/3d3853313e.pdf
Secondary sources are tagged inline. Confidence: **H** = OEM datasheet, **M** = press/test, **L** = estimate/fallback.

## Engine — B4D 1.0 SCe, 3-cyl inline, 12V, 999 cm³, CR 11.5:1, MPI, flex fuel

| Item | Value | Src | Conf |
|---|---|---|---|
| Max power (gasoline / ethanol) | 68 cv / 71 cv @ 5500 rpm (≈ 50.0 / 52.2 kW) | R | H |
| Max torque (gasoline / ethanol) | 9.4 kgfm / 10.0 kgfm @ 4250 rpm (≈ 92 / 98 N·m) | R | H |
| Idle, rev limiter, full curve | not published | — | — |
| Start & Stop | standard | R | H |

Consistency check: 92 N·m @ 5500 rpm would be 53 kW, so the curve must fall to ≈ 87 N·m at 5500 for 50 kW (gasoline). Torque is therefore nearly flat 4000–5500 rpm.

## Gearbox — 5-speed manual, FWD

| Gear | Ratio | Src | Conf |
|---|---|---|---|
| 1st | 3.769 | R | H |
| 2nd | 2.048 | R | H |
| 3rd | 1.290 | R | H |
| 4th | 0.949 | R | H |
| 5th | 0.791 | R | H |
| Reverse | 3.090 | R | H |
| Final drive | 4.214 | R | H |

Older sheets (autoo.com.br, 2020 MY) list reverse 3.54 and final drive 4.38. The 2025 OEM values take precedence.

## Wheels and tires

| Item | Value | Src | Conf |
|---|---|---|---|
| Tire | 165/70 R14 (Outsider: steel 14" with "Flex Wheel" two-tone covers; optional dark 14" Atlantica alloys) | R | H |
| Loaded radius (derived) | unloaded 0.293 m (177.8 + 115.5 mm), loaded ≈ 0.28 m | derived | M |

## Mass and dimensions

| Item | Value | Src | Conf |
|---|---|---|---|
| Running weight, Outsider | 825 kg (Zen 818) | R | H |
| Wheelbase | 2423 mm | R | H |
| Length / width (no mirrors) / height | 3731 / 1579 / 1481 mm (1759 with mirrors) | R | H |
| Overhang front / rear | 704 / 604 mm | R | H |
| Ground clearance | 185 mm | R | H |
| Approach / departure angle | 24.1° / 41.7° | R | H |
| Track front / rear | ≈ 1387 / 1382 mm (India 2019) | cararac.com | L |
| Weight distribution, Cd, frontal area | not published. Transverse engine ahead of a short wheelbase points to ~60–62 % front. | estimate | L |

## Chassis

| Item | Value | Src | Conf |
|---|---|---|---|
| Front suspension | MacPherson, lower arms, telescopic dampers, coil springs | R | H |
| Rear suspension | rigid/twist axle, coil springs, vertical telescopic dampers | R | H |
| Anti-roll bars, spring rates | not published | — | — |
| Steering | electric power steering, turning circle 10 m (diameter) | R | H |
| Brakes | ABS, ventilated front discs, rear drums | R | H |
| Driver aids | ESP/ESC, traction control (TCS), hill-start assist (HSA), TPMS, all standard on every trim | R | H |

## Performance

| Item | Value | Src | Conf |
|---|---|---|---|
| 0–100 km/h | 13.5 s (ethanol) / 14.0 s (gasoline) | R | H |
| 0–100 km/h, independent test | 14.9 s (2017 pre-facelift, gasoline, Quatro Rodas via car.blog.br); 13.1 s (Revista Carro, Outsider) | press | M |
| 80–120 km/h | ≈ 26 s (Quatro Rodas 2017) | press | M |
| 100–0 km/h braking | 41.5 m (Revista Carro, Outsider) | press | M |
| Top speed | 152 km/h (gasoline) / 156 km/h (ethanol) | icarros.com.br | M |

Gear-speed check (r = 0.28 m loaded): 5th gear at 5500 rpm gives ≈ 175 km/h, so the car is drag-limited near 152–156 km/h in 5th, before the rev limit. That implies Cd·A ≈ 0.65–0.75 m².

## Sound

Inline 3-cylinder, 240° firing interval (order 1-3-2): the dominant firing order is 1.5× crank speed (75 Hz at 3000 rpm). The note is uneven and raspy, with no balance shaft, so the 1.5-order rocking couple is noticeable at idle.
