# Last Bump art and UI assets

The title photo and its recropped phone version are original ImageGen workbench assets. The brief specified a real warehouse, scuffed ochre flatbed, rubber wheels, visibly packed cargo, and a low striped bump. The desktop composition puts the cart right and leaves dark negative space for live text; the phone crop keeps the cart and both the handle and road cue together.

| Production files | Source brief |
|---|---|
| `public/art/title*.webp` | Editorial depot photograph, natural warm light, no words or brand. |
| `public/art/hud-*.webp` | One original transparent six-part freight instrument sheet: orange action plate, petrol secondary plate, ivory button, dark instrument fascia, ivory receipt and marked status chip. Cropped to six WebP skins. |
| `public/art/thumb-*.webp` | Two original transparent six-part cargo catalogs, with matching object name, lighting and three-quarter view. Cropped to 12 icons. |
| `public/art/{road,warehouse-wall,cardboard}.webp` | Three original diffuse material images for the 3D scene; no labels, lighting baked into direction, or third-party brand. |
| `public/art/foliage.webp` | Generated tree silhouettes, registered into four atlas cells and placed behind the 3D foreground. The renderer keeps procedural trees when the atlas fails. |

Live labels, controls, caller-provided values and focus states stay HTML; decorative chrome is not read by assistive technology. The 3D cart, cargo silhouettes and depot geometry are authored in `src/visual.ts`. Barlow Condensed is provided through Fontsource and is distributed with its upstream font licensing.

The review used Impeccable's new-work and live audit guidance, the installed Unslop writing checklist, and the upstream [Taste game design brief](https://github.com/Leonxlnx/taste-skill) as a read-only reference. It did not install the Taste plugin.
