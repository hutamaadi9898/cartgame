# Last Bump

**Load the cart. Survive the bump.**

Last Bump is a browser packing game. Place six pieces of cargo on a cart, then send the cart. It drives itself; you decide what to put low, what to support, and what weight to keep off fragile cargo. An eligible failed delivery can become a rescue link: a friend inherits the exact setup and can move or rotate one piece.

- Three routes with distinct road hazards and a shared, UTC-based Daily Delivery. New rides transmit weight through stacked cargo. Existing rescue links retain their original scoring rules.
- Synchronized axle contact and material-specific damage in Three.js, generated HUD artwork, and an accessible HTML packing board.
- Tap or drag cargo to the deck. Rotate, reposition, and undo before sending. Mouse and keyboard work too. Turn cargo with **R**, move the deck cursor with **← / →**, and place with **Enter**. **Escape** pauses.
- No account, multiplayer server, permission to read your contacts, analytics, or ads. Best scores are stored in the current browser; link outcomes re-simulate on the recipient's device.

## Run

Install Node.js 24, then:

```sh
npm ci
npm run dev
```

Build to `dist/` with `npm run build`. Use any static HTTP host, including a subdirectory. To try a production ZIP locally, extract it and serve the folder over HTTP (do not open `index.html` directly). A secure origin such as HTTPS or localhost enables normal clipboard behavior; a selectable rescue link remains available when native share or clipboard is unavailable. For physical-phone testing, expose the preview server on the local network with `npm run preview -- --host 0.0.0.0`, then open it from the phone on the same network. WebGL2 is recommended; the compatibility view keeps the puzzle playable when WebGL2 is unavailable.

## Verify

```sh
npm test
npm run build
npm run audit:bundle
npx playwright install chromium
npm run test:e2e
```

See the [product requirements](docs/PRD.md), [visual direction](DESIGN.md), [asset notes](docs/ART.md), [playtest/quality record](docs/VERIFICATION.md), and [impact and damage verification](docs/IMPACT.md). This repository is a playtest, not a claim about market retention or physical device frame rates.
