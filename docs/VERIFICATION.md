# Last Bump playtest verification

The prototype is for testing the load → ride → change one piece loop. A playable build and passing automation are not market validation.

## Review gates

| Category | Gate to pass |
|---|---|
| First run | From a fresh start, the loading action is obvious and fully reachable at 320 px, short landscape, and desktop. |
| Art direction | Real cargo silhouettes match real menu and HUD art; the title promises the game that follows. |
| HUD | Generated chrome, live readable labels, visible keyboard focus, and no action hidden under a sticky region. |
| Packing | At least one item can be selected and placed by touch, keyboard and mouse. Unsupported layouts give a cause. |
| Ride | The same layout yields the same outcome at any graphics setting. Report identifies cargo, event and a useful correction. |
| Retry and rescue | First click after the report can preserve and fix the load. A fresh browser can open the same failed layout and change one cargo. |
| Responsive and access | Narrow portrait, short landscape, and desktop UI remain functional. Automated checks supplement, not replace, manual accessibility checks. |
| Performance | Report measured transfer estimates and tested Chrome contexts rather than physical FPS. |
| Robustness | Malformed links and an unavailable WebGL renderer don't block the packing game. |

## Iteration log

1. The first model overpunished ordinary loads. The next simulation tuned support damping and was compared against sampled layouts plus complete solutions on every route. Reduced difficulty increased delivered cargo without removing cause-specific failures.
2. Running real Chromium found an integration error that left Play unbound; fixed missing shell IDs, split native Share and Copy paths, and tested the full sender → fresh receiver → receipt flow.
3. Initial creator review found a long route chooser ahead of the first action on short screens and a status strip overlapped by sticky controls. Moved Play before a collapsed route chooser, preserved touch targets, and made the 320 px toolbar flow with its content. The report now gives Fix the load priority after failure and Next route after success.
4. The first 3D pack was judged too close to generic boxes. Later visual passes differentiated the cargo, applied material textures to the generated game world, and reviewed the result at native phone and desktop viewport sizes. The final visuals are not a claim of photoreal rendering on all devices.

## Fixture

On Orchard Lane, load apples at column 5, eggs at 5, milk at 7, toolbox at 2, stoneware at 8, and flowers at 5 (zero-based from rear, in placement order, no rotation). You get 5/6 when the eggs break. A fresh browser opening that rescue can move the flowers to column 0; it delivers 6/6. Changes to physics or versioned links must preserve this reference, or introduce a new ruleset with a clear migration.

## Unknowns

Real Safari/iOS and Android GPU behaviour, cross-device visual calibration, first-time player comprehension without guidance, return rate, willingness to share with friends and willingness to pay are not established by headless emulation or AI design review.

## Independent scoring

The reviewer scored observed behavior and visuals, not effort or potential revenue. The baseline and improved candidates used the same cargo, viewport and inputs. These are assessment scores, not a guarantee.

| Area | R3 | Accepted R4/R5 |
|---|---:|---:|
| First read and main menu | 9/10 | 9/10 |
| Three.js world | 7/10 | 8/10 |
| Generated HUD and readable text | 9/10 | 9/10 |
| Packing controls | 8/10 | 9/10 |
| Motion and visible cause | 8/10 | 9/10 |
| Replay and rescue in the exercised browser flow | 10/10 | 10/10 |
| Responsive layout | 8/10 | 9/10 |
| Accessibility and recovery | 8/10 | 8/10 |
| Stability and performance | 8/8 observed | 8/8 observed; hardware performance unscored |

R4 retains the failure message, names the upcoming road event before contact, and adds Watch run to replay the exact saved layout. The 320 px portrait loading camera and 568 × 320 short landscape loading controls expose the complete cart and controls. R5 replaces Orchard's low-poly foliage with an original ImageGen atlas. It loads after Start with the rest of the Three.js scene; a deliberate 404 returned visually identical procedural fallback frames. In matched local scene observations, packed Orchard at 390 px used 56 draws rather than 57 and approximately 25,938 rather than 31,714 triangles; these counts are not phone frame rates. Replay and share outcomes stayed identical.

The largest gaps are physical device performance, screen reader testing, visually richer non-Orchard scenery, and whether first-time players choose to keep playing or share. These are release and playtest questions, not categories to mark 10/10 without evidence.
