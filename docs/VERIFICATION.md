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

## 0.2 revision acceptance

The playable 0.1 baseline was criticized by the owner for indistinct controls, weak decisions and toy-like presentation. The revised game treats packing as the player's decision; the cart drives the test course on its own. Each placement needs a deliberate choice of item and location. Predictable weight and support rules, cause-specific feedback and a different hazard profile on later routes matter more than increasing invisible break percentages.

| Round | Candidate and decision rule |
|---|---|
| 1 | Reproduce the baseline at 320, 390 and 1280 px and freeze failure/visual evidence. |
| 2 | Replace auto-selection with one explicit packing decision at a time. Verify the first move separately from the all-loaded state. |
| 3 | Compare old left-anchor targeting with centered pointer targeting, with equivalent click, drag and keyboard controls. Reject a hidden or impossible edge target. |
| 4 | Compare v1 and versioned v2 load survival on fixed valid layouts. Keep a complete solution and a clearly attributable failure per new route. |
| 5 | Replace the black sled with a used orange service cart and material-specific cargo. Compare at unchanged viewport and similar load. |
| 6 | Compare repeated depot walls with photographic route vistas behind an actual 3D street; enforce stable perspective and material seams. |
| 7 | Verify old shared URLs still interpret the old rules and new routes produce new, round-tripping challenge links. |
| 8 | Replace overdecorated interface skins with flat printed assets and disposable packing-slip hierarchy. Check HUD contrast and action clarity. |
| 9 | Retest narrow phone, short landscape and keyboard; verify actual failure, retry, old rescue and new routes in separate browser contexts. |
| 10 | Independent rerun on the production build. Ship only retained candidates with reproducible evidence and record remaining gaps. |

### Retained and rejected in 0.2

1. **Baseline.** Matched Chromium sessions exposed a shifted ghost tap, a 29 px board jump in the reference Orchard phone run, and lookalike Harbor/Switchback backdrops. An independent, stricter critique rubric gave 19/50 (3.8/10), separate from the earlier milestone scores above.
2. **First move.** Retired automatic choice and suggested placements. A new run opens with nothing selected; select or drag a piece, then aim at the deck. A full load switches to one action: send the self-driving cart.
3. **Pointer mapping.** Rejected raw left-anchor taps; tapping a visible ghost commits it, and aiming a wide piece at the far edge still has a legal target. Added real mouse and Chromium touch-drag checks, including cancel behavior and restoring keyboard focus after Undo.
4. **Fair challenge.** The same heaviest-first packing habit delivered 5/6 on Orchard, 4/6 on Harbor and 3/6 on Switchback; a deliberate fixture delivered 6/6 on each. Across all 720 manifest orders with the old autosuggestion strategy, clears changed from 381 to 127, 134 to 14, and 87 to 0 across the three routes. Those are deterministic comparisons, not observed player win rates. All 366 regression-test Daily dates in a leap year retained a known solution.
5. **Cart and cargo.** Retired the black sled and overlarge primitive props. Kept the orange steel tube trolley, worn ImageGen oak, textured rope, a readable clock, and a timber support under the lantern so stacked cargo does not appear to float.
6. **World.** Rejected repeated walls and the harsh cutout edge; kept route-specific 3D verges and barriers, three photographic horizons and a closer packing camera that leaves the ride framing separate. Matched interim Orchard scene samples took 40 rather than 56 draws at 390 px and 61 rather than 78 at 1280 px (not physical-phone FPS).
7. **Links.** Kept the published v1 rescue fixture at 853. A fixed v2 load scored 694 with 5/6; one legal move raised it to 848 with 6/6. Verified the distinction with desktop and emulated touch and checked the UTC date rollover.
8. **HUD.** Rejected duplicate road labels and equal-priority actions. Used a flat ImageGen instrument set, one visible dominant action, preserved pre-send risk feedback, and put the delivery count and first cause ahead of sharing.
9. **Control and layout retest.** Found two regressions the first pass missed: Undo could lose keyboard focus or restore a loaded item as a ghost; actions could fall below the first viewport in landscape. Returned focus to the board or send button, cleared the restored choice, and moved retry controls ahead of the detailed breakdown.
10. **Independent acceptance.** Tested the integrated production revision separately, without judging it from the cover art. Browser checks do not replace an uncoached first-time human session or native mobile GPU profiling.

The 10 rounds are test decisions, not 10 guaranteed improvements. Real-device frame rates and uncoached retention need physical hardware and human playtests.

### Independent playtest verdict

The candidate scored 38/50 (**7.6/10**) against the same stricter 0.1 baseline: controls 8, challenge 7, HUD 8, cargo 7, environment 8. The review used emulated phone and desktop Chromium, not player survey data. The larger gap is not a missing feature: packing is now a meaningful decision, but the ride is still mostly observation, not a second playable system. Cargo is modeled and textured, not photogrammetry, and shadows are simplified on mobile.
