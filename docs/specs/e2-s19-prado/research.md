# E2-S19 — Prado reference survey

## Proposed visual target

Toyota Panama, five-door Land Cruiser Prado 250, 2.8 diesel **TX-H / MID G8TXH-2**, Super White II (040). The [distributor catalogue](https://documentos.toyotarp.com/d/xwiE2eDzG9PnYPKeSv2C/catalogo-toyota-land-cruiser-prado.pdf) is dated July 2026 in its PDF metadata. See pages 1–2 for the face and tail, 4 for size and profile, 6 for paint and the left-hand-drive dashboard, and 8 for the grade table. The catalogue lists 040 in the range, not a colour-by-grade availability matrix. The [live distributor page](https://www.toyotarp.com/modelo/land-cruiser-prado/) has rolled over to MY2027. Its studio turntable shows bronze even on the white tab; use those views for proportions, not paint. Publication date is not evidence of a specific vehicle's build date.

The rectangular units have a slim light strip, bright reflector bank and amber outer ends. The silver perforated surround, open rectangular grid, raised letters, black lower bumper and split-spoke 18-inch wheels distinguish this reference from round-lamp editions and the vertical-slat, oval-badge VX-L. The TX-H table specifies a sunroof, not the high grade's panoramic roof. [Toyota's 250 launch](https://global.toyota/en/newsroom/toyota/40658942.html) adds high-angle roof, underside and seat references. Do not transplant the right-hand-drive dashboard.

## Size evidence

| Measure | Target (mm unless indicated) | Basis |
| --- | ---: | --- |
| Length / body width / wheelbase | 4,925 / 1,980 / 2,850 | Panama p. 4 |
| Height | 1,925 | Panama p. 4 gives 1,925–1,935 across grades. [Toyota Japan specifications](https://toyota.jp/pages/contents/landcruiser250/001_p_001/pdf/landcruiser250_spec_202612.pdf) p. 1, note 4, ties the lower figure to 265/65 R18. |
| Tyre | 265/65 R18 | Panama p. 8, MID; unloaded diameter 18 × 25.4 + 2 × 265 × 0.65 = 801.7 mm |
| Clearance | 215 | Toyota Japan p. 1, note 6 for R18; [Toyota Chile](https://tcl-s3-bucket.s3.amazonaws.com/web/media/documents/Prado-mb.pdf), WX column |
| Front / rear tracks | 1,664 / 1,668 | [Toyota UK technical sheet](https://media.toyota.co.uk/wp-content/uploads/sites/5/pdf/260216-Land-Cruiser-Tech-Specs.pdf), Dimensions; also [Toyota Peru 2026 catalogue](https://www.toyotaperu.com.pe/sites/default/files/2026-02/catalogo-lcprado-2026.pdf) p. 9. Panama does not specify tracks. |
| Front / rear overhangs | 935 / 1,140 | Toyota UK, Dimensions. Sum with wheelbase = 4,925 mm. |

The Peruvian dimension illustration on p. 9 and its table disagree, and its photos show a different grille. It is not a scale drawing for this trim. The Chilean mobile sheet names WX and VX-L; the desktop table's XEI HV and SEG HV headings conflict with the actual model selector. Chile's [WX selector](https://toyota.cl/api/vehicles/360_galleries/97) lists only sand and blue. Neither market's vehicle replaces Panama's visual target.

## Reference measurements, not asset results

The [Panama studio sequence](https://www.toyotarp.com/wp-content/uploads/toyota-land-cruiser-prado-360-4v8-09.webp) uses 1,400 × 875 canvases. Substitute the two-digit frame below in the URL. The five views share one camera on a turntable. A first estimate from 81 hand-picked landmarks left errors up to 8 px, so the build uses a second one, fitted to 40 wheel-cap positions in 20 frames: RMS 0.43 px, maximum 1.29 px. Visible cap faces are outboard of the track centres. Coordinates are unscaled pixels from the top left.

| Frame | Direction | Example landmarks (u, v) |
| --- | --- | --- |
| 00 | Front | TOYOTA centre (700,425); outer lamp corner (924,395); fog (884,512); skid upper corner (806,550) |
| 04 | Front left | Caps (626,582), (1081,540); B foot (898,337); lamp corner (466,395) |
| 09 | Left | Caps (296,564), (1049,565); arch crowns (298,405), (1048,403); A/B/C feet (450,344), (751,341), (997,314); belt break (862,337) |
| 14 | Rear left | Caps (291,535), (737,581); wiper (1127,314); step (1008,511) |
| 18 | Rear | Glass corner (511,332); wiper (700,314); lamp inner base (506,449); step (512,517) |

At the side hub plane, 753 px / 2.85 m gives approximately 264 px/m. The 2% target there is about 26 px; the same conversion is not valid at every depth or angle. The studio car sits about 32 mm lower than the published unladen height, so the model is measured at studio height and raised by that amount on output. The bronze reference has a studio shadow, which is not part of the outline. White [Toyota Europe views](https://www.toyota.co.uk/new-cars/land-cruiser) are a secondary lighting and paint check, not the source for wheel or trim geometry. All reference files, markings and camera calibration stay outside the repository.

## Driving data (the `prado` car)

The trim above is the 2.8 turbo diesel, not the 2.4 turbo petrol hybrid sold in North America: Panama's catalogue lists the TX-H with the 2.8 (1GD-FTV). The car's physics follow that trim.

| Item | Value used | Basis |
| --- | --- | --- |
| Engine | 150 kW at 3,000–3,400 rpm, 500 Nm at 1,600–2,800 rpm | Panama catalogue; [Toyota Japan specifications](https://toyota.jp/pages/contents/landcruiser250/001_p_001/pdf/landcruiser250_spec_202612.pdf); curve ends below 1,600 and above 3,400 rpm are estimates |
| Gearbox | 8AT 4.413, 2.808, 1.950, 1.511, 1.274, 1.000, 0.793, 0.651, R 3.645; final 3.583 | Toyota Japan; [Toyota UK technical sheet](https://media.toyota.co.uk/wp-content/uploads/sites/5/pdf/260216-Land-Cruiser-Tech-Specs.pdf) |
| Transfer | permanent 4WD, lockable centre, 1.000 / 2.566 | Toyota Japan. The 40:60 front/rear split is Toyota's long-standing one, not confirmed for this generation |
| Suspension | independent double wishbone front, four-link rigid rear with lateral rod, coils | Toyota UK |
| Brakes, steering | ventilated discs 340 / 335 mm; 3.24 turns; turning radius 6.0 m | Toyota UK, Toyota Japan |
| Kerb mass | 2,400 kg | Toyota UK 2,415–2,565; Toyota Japan 2,380–2,410; [auto-data](https://www.auto-data.net/en/toyota-land-cruiser-prado-j250-first-edition-2.8-d-4d-204hp-4wd-automatic-52102) 2,520 (First Edition) |
| Weight split, CoM, inertia | 53 % front nominal (51 % measured at rest), 0.75 m above ground, 4,400 / 4,700 / 1,150 kg m² | Estimates: nothing published |

| Behaviour | Published | Simulated (flat asphalt) |
| --- | --- | --- |
| 0–100 km/h | 12.3 s (Toyota); measured 11.0 s ([Auto Bild](https://www.autobild.de/artikel/toyota-land-cruiser-2.8-l-d-4d-test-28772153.html)), 11.27 and 11.47 s ([CarExpert](https://www.carexpert.com.au/car-videos/watch/L7v81vHA)), 10.69 s (South African VX-L test) | 10.6 s |
| 80–120 km/h | measured 8.68 s (CarExpert, Altitude) | 8.7 s |
| Top speed | 169 km/h (Toyota UK, 105 mph); 170 km/h ([cars-data](https://cars-data.com/en/toyota/land-cruiser/2024/250-2-8-d-4d-navigator--110365/specs)); 165 km/h (Auto Bild); 175 km/h (auto-data) | 169 km/h |
| 100–0 km/h | measured 39.7 m (Auto Bild), 42.16 and 42.45 m (CarExpert) | 41.7 m |
| Coasting, 100 to 80 km/h | not published; follows from drag, 1.2 % rolling resistance (estimate) and engine braking | 13.5 s (20 s before E2-S23) |
| Lateral limit | 0.70 g ([Edmunds](https://www.edmunds.com/car-news/2026-toyota-land-cruiser-tested.html), the hybrid of the same platform) | 0.68 g |
| Turning circle | 12.0 m | 11.95 m at the outer front tyre |
| Roll in a bend | not published | 7.0°/g |

Not expressed by the simulation: torque converter multiplication (the slipping launch clutch stands in), Torsen torque biasing (the open centre keeps 40:60), an unlocked low range (4L is always centre-locked), a rear differential lock, adaptive dampers, stabiliser disconnect and terrain modes.

The E2-S23 figures were read from search summaries of the cited tests, not from the full articles.
