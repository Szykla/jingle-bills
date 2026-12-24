# Elf on the Shell — Village Pixel Art Polish Notes

## Files changed
- **`repo/village/village.js`** — full procedural pixel-art upgrade on the existing `320×180` logical canvas drawn 4× to `1280×720` (`imageSmoothingEnabled = false`).
- **`repo/village/index.html`** — left unchanged (already sets pixelated rendering, 16:9 sizing, `1280×720` canvas).
- No files outside `repo/village/` were modified.

## What changed

### Atmosphere, sky & snow
- Banded winter night sky with subtle pixel dithering, a faint drifting holiday aurora, twinkling stars (4-point glint on larger stars), and a full moon with craters and a stepped circular halo positioned clear of the title/subtitle and phone.
- Distant snowy hills, mini snow-dusted pines along the horizon, layered snowdrifts with frost glints, outdoor glowing lantern bollards between rooms, and two decorated corner spruce trees.
- Three-layer parallax falling snow (far, mid, near) clipped above the ticker so event text stays crisp.
- Brick, snow-capped chimneys on the rooms with rising drifting smoke puffs (pre-seeded so smoke is visible on frame 1).

### Rooms & festive exteriors
- Beveled masonry sandbox walls with mortar seams, corner quoins, snow resting along the north rim, contact shadows beneath rooms, and auto-sized dark-navy nameplate pills above each room.
- Blinking multi-color Christmas lights draped on sagging cords along the top and bottom walls of every room (flickering briefly when a wall is bumped).
- **Mailroom**: sorting pigeonhole shelves with tucked envelopes, festive wreath, red/gold holiday mat with landed letters, four tied burlap mail sacks, sorting bench with stacked letters and a mug, and a brass-framed mail slot that tilts open and spits tumbling envelopes on start/steps and periodically when idle.
- **Books**: twin colorful bookshelves with a brass scroll plaque, crimson-and-gold diamond rug, carved oak ledger desk with drawers, open ledger book (red entry + bookmark), inkpot and feather quill, brass banker's lamp casting a soft flickering golden glow, stacked ledgers, and a potted poinsettia.
- **Courier**: North Pole map with red pin, hanging green satchel, coiled rope, wreath, banded coin chest (lid flips open with golden coins on `payment`), wrapped holiday parcels, stone dispatch path with warm floor sconces, and an iron portcullis gate in a stone archway with a red/green status lantern that lifts smoothly in sync with the drawbridge.

### River, drawbridge & stone bank
- Layered deep/mid/light river water with animated current streaks and organic jagged drifting ice floes that pass beneath the bridge.
- Timber winch pulley tower, stone abutments, rotating planked bridge deck with hinge and rail, landing splash ripple, and **visible dual iron link chains** running from the pulley wheel to the bridge deck ring as it lowers and lifts.
- Fortified stone bank building with snow-capped pediment roof, icicles, gold coin emblem, engraved `BANK` sign, glowing frosted arched windows, wreath, fluted columns, stone stoop meeting the bridge, and a **circular spoked vault door** that swings open as the courier arrives for a payment to reveal gleaming gold inside.
- `CHF` readout pill below the bank pulses gold when paid; `DOOR OPEN · sealed` / `no seal, no door` status pill sits cleanly clear of the Courier note.

### Elves & interactions
- 2-frame walk cycle with alternating legs/arms, directional facing (`face` flips left/right with movement and wall bumps), gentle breathing/blinking, squash-and-stretch hop animation, rosy cheeks, and per-elf flair (Mailroom satchel strap, Books gold spectacles, Courier green scarf).
- Courier carries a gleaming **gift-wrapped coin** (red ribbon cross and bow) with a faint gold glitter trail on the outbound bridge trip.
- Denials (`fs_deny` / `net_deny`): elf dashes to the hit wall, triggers a wall flash + brief room micro-shake + directional red pixel spark burst + white hit-flash, and recoils backward.

### Santa's phone, scoreboard & ticker
- Handset bezel with status bar, glowing border, and calm idle snowflake screensaver; `"Santa's phone"` label sits in a dark high-contrast pill clear of the snow line.
- `seal_requested`: flyer arcs from Books to the phone; a cream parchment card slides smoothly into the clipped phone screen with `SEAL?` below it.
- `seal_signed`: embossed crimson wax seal with `S` monogram stamps down with a scale overshoot animation and gold spark burst.
- `seal_rejected`: bold outlined red cross stamps onto the card with a brief shake.
- Dynamic `measureText`-sized scoreboard pills (`denied`, `seals`, `declined`), clipped 5-line scrolling ticker with color pips, and subtle `LIVE` / `REPLAY` / `DEMO` badge on the ticker border.

## Preserved requirements & hard rules
- All event kinds (`schemas/event.schema.json`), ticker, scoreboard, and modes (`live`, `replay`, `demo`) preserved.
- Zero external assets, fonts, images, dependencies, or network calls (only existing `fetch` calls for `live` and `replay`).
- Every event string is rendered exclusively via `fillText` (verified zero HTML/DOM injection APIs in `village.js`).
- Clean 16:9 `1280×720` layout using lightweight integer-aligned canvas ops for smooth 60 fps.

## Verification
- Passed `node --check repo/village/village.js` syntax validation.
- Verified zero disallowed DOM/HTML/external-URL patterns via regex scan.
- Rendered and visually inspected four simulated `?demo` frames (`1950ms` wall bump & mail spit, `4850ms` seal request card slide-in, `9050ms` signed wax seal / open bridge with chains / courier carrying gift-wrapped coin / opening bank vault, and `15000ms` declined red cross / lifted bridge / shut gate) using a local scratch Canvas2D rasterizer.
- Note: preview verification used a lightweight Node Canvas2D mock with an approximate bitmap font because no headless browser was available in this environment; opening `repo/village/index.html?demo` in a browser will render the real monospace font with exact `measureText`-sized pills.
