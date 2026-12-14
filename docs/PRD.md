# LAST BUMP: product requirements

**Specification status:** v0.1 build scope and release gates, not a statement that every requirement has shipped.
**Repository:** `hutamaadi9898/cartgame` · **Platforms:** mobile and desktop web · **Rendering:** Three.js

## 1. The promise

**Load the cart. Survive the road. Give a friend one move to save it.**

Six everyday objects, a small cart, and a delivery road with enough personality to expose a bad load. You choose how to pack. The cart then drives itself for roughly 23–25 seconds. When cargo falls, the result tells you what came loose and where. Retry with a better load, or send the original packing problem to someone who can change only one piece before running the same route.

- **Core appeal:** spatial choices create a visible, physical payoff. The hard part is packing, not memorizing a keyboard or catching an arbitrary reaction window.
- **Audience:** players around the world who can quickly recognize a loaded cart, falling objects, and a better delivery. A second audience likes daily comparisons and solving a friend's packing mistake.
- **Distinctive hook:** a failed delivery contains a small, playable problem another person can fix. Sharing a rescue creates a new decision for the recipient, not a screenshot that requires context.
- **v0.1 non-goals:** steering or timed jumping, real-time multiplayer, an account wall, native apps, unmoderated user names/chat, open-ended track editors, public trusted leaderboards, paid advantage, or ads that interrupt the attempt. “Global” means accessible to try without an account or region-specific knowledge, not claimed traction.

## 2. Core loop and states

1. **Start:** use a clear **Play** action to enter the first challenge. Show the cart's packing area, all six cargo items, and a short road preview. Teach select/place, rotate, and Start inline; there is no mandatory tutorial sequence before the player can try.
2. **Pack:** select cargo, choose its horizontal position, turn it by 90° where legal, and see its supported landing position before confirmation. The engine accepts only properly bounded, nonoverlapping supported placements in the **10×6 cart profile**. Visual ghost and real placement agree. Every cargo item has a stable ID and an authored footprint; all six must be placed before starting. A cancelled drag/tap never places cargo. A committed piece can be repositioned before Start.
3. **Send:** confirm **Start delivery**. The route plays automatically using the prepared load. Show delivered/remaining cargo and meaningful road cues; never imply manual steering. Show a useful response at each loss, not a wall of numbers. Permit skipping or accelerating *presentation* only if it can be done without obscuring the causal bump, changing deterministic results, or creating a sharable result users can't reproduce; not required for launch.
4. **Learn:** **Delivery complete** or **Cargo lost** states show delivered count and score, the first lost item's identity, the associated road event and a brief reason when the engine can support it. Use conditional language when causality is ambiguous. A score calculation visible to players must match the engine. One data source owns the personal-best result.
5. **Try again:** **Retry** is primary and returns to the same route/seed with the existing layout available for a quick correction. **Reset load** deliberately clears it. After a failure, **Send a rescue** is secondary; after a clear, **Next route** and personal best are available. A retry doesn't reload the site or lock on an animation.

**Controls and accessibility:** touch supports item selection and deliberate fitting without requiring an exact drag trajectory. Explicit Rotate/rule affordances must not depend on knowing a gesture; keyboard supports navigating, placing, rotating (R when gameplay has focus) and starting via accessible controls. Suppress repeat or duplicate commits. Restore focus after dialogs and support Escape without accidentally clearing or launching a load. A blocked Start explains which cargo remains unplaced; the canvas alone is not the only source of instruction or outcome. No timed player input during the normal delivery.

## 3. Authored challenges

Three release challenges keep the same packing vocabulary but stress different tradeoffs. Terrain and cue descriptions are intended tuning targets; the staged layouts, not their names, determine verified outcomes.

| ID | Route | Product purpose | Required evidence |
|---|---|---|---|
| `orchard` | **Orchard Lane** | Teach a visibly stable base and broad, readable first bumps. Early success should reward a sensible arrangement, not a hidden pixel-perfect placement. | Known stable load and two distinct sensible clears; intentionally loose/top-heavy fixture visibly loses cargo with an honest explanation. |
| `harbor` | **Harbor Run** | Make lateral placement and orientation matter through differently shaped dock/road events. | Same cargo IDs and seed reproduce; at least one rotation/reposition changes the outcome, and the turning/bump cues remain legible on a phone. |
| `switchback` | **Rocky Switchback** | Make the consequences of a tall or asymmetric load obvious through a more demanding terrain sequence. | Runnable mastered clear and recoverable actual failed layout. Same controls, no camouflaged hazard or deliberate performance-dependent timing. |
| `daily-YYYY-MM-DD` | **Daily delivery** | One common UTC challenge for friendly comparison, using existing route machinery rather than promising endless custom content. | Same date yields the same canonical layout/seed across time zones and reloads; next UTC date changes deterministically. Open a saved link on its original ruleset/date or show why unsupported. |

A course is not release-ready just because its title appears. Supply a successful fixture, a causal fail fixture, and if feasible a one-edit rescue fixture plus known one-edit losing alternative. Test each with the actual renderer. Native clear/lose rates are playtest measurements, not guessed from mass settings.

## 4. The one-edit rescue

**Sender:** from an eligible failed run, **Send a rescue** creates an ordinary share link. It contains a canonical route/ruleset and the frozen failing load, not the player's account or any delivery promise. Show what the friend will have to fix; the person chooses whether and where to share it. Use native share if available and a selectable **Copy link** fallback. Sending and receiving account messages are not in scope.

**Receiver:** an independent browser opens a rescue intro showing route, original six-piece load and concise failure context. The recipient can inspect the cart and road preview. **Choose a piece** highlights one item; move or rotate that item, preview the exact supported placement, and prepare the same delivery. Other pieces are read-only. Replacing several pieces, adding or removing one, or editing roads, weights, event timings, or simulation is not a rescue. The recipient must see a single clear remaining-edit state. Replay the original and modified run on demand if supported without exceeding the run budget, and allow **Retry rescue** from the original frozen state, not the previous attempt's edited load.

**Ruleset acceptance:**

- Canonical comparison uses stable cargo ID and exact `x/y/turn` placement fields. Exactly one cargo tuple must differ; moving and turning that same cargo is still one edit if the final arrangement is legal. Zero change and two changed IDs must be rejected independently of UI. Engine auto-support may compute the intended piece's new vertical coordinate; it may not silently move another piece and count as one edit.
- Simulate with the same challenge, ruleset, layout constraints and scoring, then display before/after delivered counts. **Rescued** requires the same route's actual successful delivery; if more pieces survive but the delivery still fails, say **Improved**, not **Rescued**. No link can assert a result not reproduced by the deterministic simulation. A puzzle with no verified one-edit solution should be offered as an open challenge only if clearly labeled, or not offered; never promise it is solvable solely because someone failed it.
- v0.1 can be entirely local and link-based: no required server, account, notification, or global state. Include version, challenge/seed, layout and only bounded necessary metadata in a URL-safe encoding. Reject malformed, stale, oversized, duplicate-ID, invalid-coordinate and unsupported-version data before simulation. A checksum detects corruption, not trust or authorship. Keep all names, analytics IDs, emails and arbitrary URLs out of the payload. Links are playable by anyone who has them; make that clear wherever needed.
- If a verified result link is in scope, it carries only the source layout, one diff and enough ruleset information to reproduce the result; it does not “send back” until the player shares it. An optional relay backend, asynchronous inbox, share tracking and ranked scoring are future proposals. A static game does not claim they exist.

**Required walkthrough:** failing sender layout → Share → fresh/private context with no sender storage → see original arrangement → change exactly one item → simulated success → Try again restores original. Also test a real unsuccessful edit, no change, two edits via direct input, invalid link, unsupported version and URL copied via the fallback. Actual UI screenshots or a walkthrough clip supplement this check; they don't substitute for it.

## 5. Main menu, HUD and art

| State | Requirements |
|---|---|
| Main menu | Play, visible course selection including Daily when implemented, How to Play, Settings, local bests only, a clear path to resume a valid rescue link. Play remains the primary action. Show compact load/error states rather than a dead overlay. |
| Pack | Item tray, packing grid, occupied/invalid/preview states, rotation, 6/6, Start and Cancel. Do not rely on a tooltip or color alone. Keep selected piece and its registration visible above touch fingers where possible. |
| Delivery | Keep the cart, cargo motion and incoming road feature primary. Show route and cargo remaining/delivered, and pause without moving the course. Avoid oversized HUD plates over the wheels or approaching obstacles. |
| Results | Understand the loss or clear, compare performance, Retry/Next; share a rescue only if eligible. Distinguish locally recorded bests from any community claim. |
| Rescues/errors | One edit remaining/used, same route disclosure and actual after-run outcome. Invalid link, WebGL/context loss, asset failure and storage denial have a usable route back. |

**Art direction:** realistically proportioned, weighted objects with believable metal, rubber, wood and worn track materials. Color/value separate payload from road. Camera gives enough approach and center of gravity to make physics easy to read. Detail belongs in silhouettes, materials, contact shadows and lighting; do not let non-playable clutter look like cargo or a hazard. Real tracks, collisions and cargo stay game geometry; do not paste a fake screenshot behind hidden controls.

**Image generation:** provide original generated cover/menu and HUD artwork integrated in the actual browser build, not just a detached concept image. Decorative HUD fascia, plates or icons are optimized textures; copy, live counts, important labels, focus rings and hit targets remain actual accessible DOM. Include digital source/derivative attribution; don't copy third-party logos. Prefer compact texture packs and responsive crops; keep readable defaults if an asset is blocked. Review original-rate full-viewport screenshots/video, rather than close-up framing that hides a collision problem.

**Cross-device:** support 320×568, 390×844, 667×375, 960×540 and 1280×720; include safe insets, portrait layout, reasonable touch targets (~44 CSS px target where practical), keyboard and coarse-pointer affordances, visible focus, non-color status, and playable audio-off mode. Start with clear English, keep UI strings centralized, allow length expansion and no culturally specific instructions. Reduce Motion disables cosmetic shake/parallax/flash, keeps collision feedback, and does not change a run. Pause in background and don't consume actions on return.

## 6. Engineering and deployment

- Fixed **60 Hz simulation**, roughly **30 Hz presentation target on mobile** (render independently); deterministic canonical state, curated seeds, stable contact sorting, and fixed logical events. No physics based on rendering, device size, background-tab duration, provider request timing, or changing wall-clock dates while loading a previously identified challenge. Verify golden results under repeated runs and deterministic render-rate variation. Keep score and first-loss reason independent from presentation.
- TypeScript + Three.js WebGL. Physics/packing, share validation and renderer/UI stay separated. Simulate equally at Low and higher visual quality. Prefer instancing, a quality/DPR cap, limited shadows, restrained lighting and compressed source derivatives. Late-load cosmetic assets and retain usable texture/scene fallbacks. Keep animation of wheel, cargo and cart visually synchronized with the authoritative state.
- **Targets, not measurements:** cold menu compressed ≤400 KiB target; first playable load ≤2.5 MiB compressed hard cap unless explicitly renegotiated. Aim ≥30 fps mobile and 60 fps acceptable desktop on named devices; report p50/p95 frame times and exact quality/settings. Profile startup and context loss. Headless software WebGL validates animation/boot, not physical phone FPS. Test an actual midrange phone and desktop before asserting real-device performance.
- Build from a clean checkout, document local run/build/tests, hosting base path and deep-link behavior, test a production bundle outside the dev profile. User-facing preview links must work anonymously; state TTL if transient. Preserve attribution, asset licenses, version, package hash, changelog and rollback. No credentials or private data in the repo or package.

## 7. Acceptance matrix and hill-climbing

| Gate | Evidence |
|---|---|
| First run and retry | Native touch and keyboard: title → pack six → Start → real finish/fail → Retry. Invalid slot and cancelled input don't commit. Early retry preserves earlier layout. |
| Three routes / Daily | Reproducible success and failure traces, actual road-event visualization, verified score and first-loss metadata, stable daily date rule or label implemented limitations. |
| Rescue | Independent fresh browser proves cross-device link, clean one-edit success/fail/retry, invalid links rejected, no falsely implied server sync. |
| UI and accessibility | See each required result, keyboard-only setup, phone targets and safe-area fit, Reduce Motion, no blank unsupported scene. Disclose what remains untested. |
| Performance/build | Report compressed transfer, WebGL capabilities, frame timings with test setup, compile and unit/golden outcomes, exact production-url and fail-state checks. No safety-critical crash pathways left in Start/Retry/Rescue. |

**Hill-climb:** freeze incumbent and change one meaningful axis per trial (e.g. ghost affordance, first-loss explanation, camera, or rescue diff strictly). Compare identical challenge/seed and matching input, viewport, quality and normal speed. Independent reviewer scores readability/faithfulness; native interaction metrics and deterministic gates decide acceptance. Keep winner, log failed hypotheses, and revert regressions. Headless automation and reviewer preference do not establish fun or retention.

## 8. Playtest, global validation, and revenue

- Recruit 10 people who haven't seen the game, mix phones and desktops, and do not explain the first screen. Observe first valid placement, ability to start, whether they can explain the loss, and whether they voluntarily try another arrangement. Ask five independent pairs to use the actual rescue link. Report denominators and note confusion rather than smoothing it over.
- **Provisional release-learning gates:** ≥8/10 place an item within 30 seconds uncoached; ≥6/10 failed-attempt players voluntarily retry quickly; ≥4/5 recipients understand and attempt the one-edit rule. These small sample thresholds catch friction; neither market fit nor global reach follows from crossing them. If misses cluster, repair the specific friction and retest with new people. Guard against sacrificing challenge depth to improve onboarding.
- Track meaningful cohorts if/when privacy-reviewed telemetry is added: `valid_placement`, `delivery_started`, `delivery_finished`, `retry`, `rescue_link_created`, `rescue_opened`, `rescue_finished`. Use minimal ruleset/challenge metadata and short-lived anonymous counts; no mandatory tracking for core, raw player identifiers in links, or claims that copying a URL means a friend received it. Distinguish anonymous test observation from shipped telemetry.
- **Revenue hypothesis, not forecast:** start free without ads interrupting retries or selling safer physics. If cold-player tests show voluntary repeat play and actual rescue use, test interest in a supporter pack (visual themes/credits, no speed, score, or one-edit advantage) or optional content after the free core. Pricing, fees, refunds/privacy and support need separate review. A net-revenue scenario needs measured engaged users, observed conversion and real margins. No guarantees about income, virality or player counts.

## 9. Delivery sequence and decisions to confirm

1. Pack/send/retry one genuinely playable route, then verify the exact run in keyboard and mobile browsers.
2. Tune and verify all three routes and Daily configuration; implement linted rescue payload/one-diff checks and send-to-fresh-browser smoke.
3. Integrate generated menu and HUD assets in real layouts; verify fallback, accessibility and budgets.
4. Publish a reproducible artifact/GitHub revision and only the preview and capabilities actually tested; run cold-player sessions and decide the next experiment.

Before freezing ruleset: store exact six cargo definitions and placement semantics; document score and delivery-success threshold; lock route IDs/version and what constitutes a recoverable share; agree whether verified return links ship; name the performance devices and preview host. Clearly label actual shipped options versus proposals.
