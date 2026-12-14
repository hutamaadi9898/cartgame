# 0.3 impact hill-climb

Goal: every visually identifiable road obstacle should communicate contact, and failure should change an object's shape or contents. An uneventful **result** is allowed; an invisible **impact** is not. Phone-sized browser emulation is the primary evidence, not projected desktop screenshots.

## Frozen 0.2 baseline

Road markers were centered on the cart at the time of the effect. At 4 world units per second and a ±0.9135 axle offset, the front wheel hit the crest 228 ms before the impact and had already left the obstacle 113 ms before the cart reacted. A stable reference layout delivered 6/6, but its eggs moved only about 1.1 px relative to the cart at 390 px. Damaged cargo received a line about 1.6 px thick at that width. No-WebGL mode ignored bump motion entirely. The HUD polling interval could also delay the impact sound.

A proper score bug was separate: in a reproducible legal Orchard layout, adding a toolbox on top of the crate over the eggs did not change egg stress at any bump. The old model stopped at the first supporting layer.

## Gates

1. Run the frozen v0.2 entry point and establish quantitative wheel-contact, visible motion, and failure evidence. Do not compensate only with a damage multiplier.
2. Align the obstacle profile, front wheel and back wheel to the same deterministic time model. Grounded baseline wheel penetration is a failure.
3. Show a material- and mass-dependent cargo response on both successful and unsuccessful loads. Reject any animation that launches every parcel with the same displacement.
4. Verify indirect support load on a legal layout; new rules must be versioned, and both old generations of rescue links must retain exact scores.
5. Use real silhouette changes and independent material effects. The game should not call an iron toolbox or a rope coil shattered. Broken cargo stays visibly damaged after dust settles.
6. Keep audio on the simulation clock, not the HUD refresh. Avoid duplicate cues across replay, pause or tab backgrounding.
7. Maintain compatibility rendering and reduced-motion support. Neither mode may hide the consequence of damage.
8. Keep stable draw calls and bounded geometry during a simultaneous failure; no lost fragments after rewind if the scene is replayed.
9. Run keyboard, desktop and touch browser flows with safe and damaged cases, plus static nested links and UTC dates.
10. Hold separate independent release review, record accepted changes and limitations.

## Retained changes and measured comparisons

| Pass | Result |
| --- | --- |
| 1. Baseline | Reproduced the 228 ms offset and the roughly 1.1 px safe egg response at a 390 px viewport. Reasoned separately about display defects and outcome defects. |
| 2. Wheel phase | Matched the front crest to the authored event and rear crest to +0.45675 s. Measured +0.118 for the speed strip, −0.065 for the rut, and +0.17 world units for the ramp. Front and rear remain on their own height profiles rather than following the deck as rigid parts. |
| 3. Safe movement | Rejected the rigid cargo-and-cart bounce. First Orchard gravel hit lifts intact cargo by 0.189–0.403 board cells depending on the item. Native-width mobile projection showed about 4.2–9.5 px of separation. Do not confuse that with new breakage. |
| 4. Support logic | Rejected applying full inherited impact to every layer. Kept half of inherited force per layer, divided among actual supports. The toolbox-over-crate repro now raises the egg's first-hit stress to 76% instead of 28% and moves failure from 18.5 to 8.0 seconds. All 366 reference daily dates still have a known clear. |
| 5. Damage geometry | Rejected the break stripe. Kept real changed geometry and effects for all 12 items, including yellow yolk, split stoneware and unlit lanterns. Damage survives the initial hit; lost cargo slides/falls, then leaves damage at its world-space landing position. |
| 6. Clock and feedback | Trigger front/rear contact and break audio separately from HUD rendering. Prevent a long frame from skipping key beats; exact floating-point boundary and off-grid break tests guard against delayed/early status. Fall damage sounds at landing; captions count simultaneous losses and never report that empty cargo held. |
| 7. Fallback and reduced motion | WebGL-disabled mobile drives over the same profiles. Reduced motion removes ornamental travel of the panorama/particles but preserves wheel and cargo states required to read outcomes. |
| 8. Performance | Six simultaneous failures use at most three extra pooled draws and 2,388 extra triangles in the low-grade stress run. Across 10,800 simulation renders and 120 route resets the pool reused its buffers and did not retain growth after GC. These are not device frame rates. |
| 9. Entry-point regression | Chromium touch exercise uses real pack inputs: two axle contacts, 6/6 safe, 4/6 after two rut failures, then no old damage on Watch run. Opaque v1 (853) and v2 (694→848) still work; v3 scores 687→848 on the same relay setup. |
| 10. Independent release gate | Mobile A/B at 390 px: contact 3→9, clear motion 4→8, egg damage 2→8. Release recommended for playtest. Small debris at normal phone scale and subtle soft-goods deformation are the most obvious limits. Hardware performance remains untested. |

The score comparison is an independent visual assessment, not a claim that every surface is physically simulated. The score model is deterministic, and the 3D response uses authored contact and damage profiles rather than a general-purpose rigid-body/fracture engine.
