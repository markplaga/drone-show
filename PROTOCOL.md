# Drone Show Protocol (drone-show/1)

This is the show format for the Drone Show Simulator. A show is one JSON file. It names how many drones fly, then lists scenes. Each scene moves every drone into a shape and holds it there. The app works out which drone goes where, flies them in straight lines, and checks the show for speed, spacing and height problems.

Any AI can write a show. Copy the prompt at the bottom of this guide (or press **Copy the AI prompt** at the foot of this window), paste it into the AI, and describe the show you want. Then paste the JSON it gives back into **Load show**.

A machine-readable JSON Schema for the format sits beside this guide as `drone-show.schema.json`. The schema checks structure; the app's safety check covers the flight rules a schema can't express.

## How a show plays

1. All drones sit on a launch pad grid at ground level (2 m apart, centred on x 0, z 0) for a 3 second preflight.
2. Each scene has a **transition** (seconds spent flying from the last shape to this one) and a **hold** (seconds spent in the new shape, where motion like spin plays).
3. Lights cross-fade from the old colour to the new one during the transition.
4. Drones a scene does not need turn their lights off and wait on a dark grid behind the formation.
5. A show should end with a scene whose formation is `{"shape": "pad"}`. If it does not, a landing is added for you.

## Space and units

- Metres and seconds throughout. Angles are degrees.
- **y is up.** The ground is y 0. The audience stands out in front on the **+z** side, looking toward **-z**.
- Flat shapes default to the **xy** plane, which faces the audience. Use `"plane": "xz"` for a flat shape lying level like a carpet, and `"plane": "yz"` for one seen edge-on.
- A layer's `center` defaults to `[0, 60, 0]`: 60 m up, straight over the pad.
- Good working area: x from -80 to 80, y from 15 to 120, z from -40 to 40.

## Limits

| Limit | Value |
|---|---|
| Drones per show | 1 to 1000 |
| Top speed, any direction | 8 m/s |
| Top climb or descent speed | 5 m/s |
| Closest two airborne drones may get | 1.5 m |
| Highest altitude | 150 m |
| Furthest from the pad centre | 200 m |

The safety check flags any break of these as an error. It adds a note when neighbours in a formation sit closer than 2.1 m, since tight shapes leave less room during moves.

## Rules of thumb

- **Transition time:** at least 0.32 s for every metre a drone must climb or descend, and at least 0.2 s for every metre it travels in total. The default easing (`easeInOutSine`) peaks at about 1.6 times the average speed, so leave room. Lift-off to 60 m needs about 20 s.
- **Spacing:** keep neighbours about 2.2 m apart or more. A circle of radius r holds about 2.8 × r drones. A sphere of radius r holds about 2 × r² drones. A disk of radius r holds about 0.5 × r² drones.
- **Spin:** a drone at distance r from the centre moves at spin × r × 0.0175 m/s. Keep that under 8 (under 5 when the spin axis is x or z, because drones then climb and dive).
- **Stagger** looks lovely but can make paths cross. Check the safety report after using it.
- `"assign": "keep"` keeps each drone in the same slot as the scene before. Use it when the next shape is the same set of points, only moved, rotated or recoloured.
- Text needs a lot of drones: each letter is a 5 by 7 dot pattern, about 15 to 20 dots per letter. Use `height` of 14 m or more so the dots stay at least 2.2 m apart.

## Show (top level)

| Field | Type | Notes |
|---|---|---|
| `format` | string | Required. Exactly `"drone-show/1"`. |
| `title` | string | Required. |
| `drones` | integer | Required. 1 to 1000. |
| `scenes` | array | Required. At least one scene. |
| `author`, `description` | string | Optional. |
| `environment` | string | Optional place to show it in: `harbor`, `lake`, `desert`, `stadium` or `alpine`. |
| `seed` | integer | Optional. Changes random choices like twinkle timing. |
| `music` | object | Optional. `bpm` (number), `offset` (seconds), `cues` (array of `{"t": seconds, "label": "text"}`). Cues show as marks on the timeline. |
| `parking` | object | Optional. `{"center": [x, y, z]}` moves the dark waiting grid. |

## Scene

| Field | Type | Notes |
|---|---|---|
| `name` | string | Shown on screen. |
| `transition` | number | Seconds to fly into this scene. Default 6. |
| `hold` | number | Seconds to stay in it. Default 4. |
| `easing` | string | `easeInOutSine` (default), `linear`, `easeInOutQuad`, `easeInOutCubic`, `easeInOutQuint`, `easeOutCubic`, `easeInCubic`. Stronger easings fly faster in the middle. |
| `assign` | string | `auto` (default, shortest safe paths) or `keep`. |
| `stagger` | object | `{"by": "x", "amount": 3}` delays each drone by up to `amount` seconds along `x`, `y`, `z`, `radial`, `index` or `random`. Add `"reverse": true` to flip it. `amount` must be shorter than `transition`. |
| `formation` | object | One layer. Use this **or** `layers`, never both. |
| `layers` | array | Several layers flown at once. |
| `color`, `effect`, `motion` | | Defaults for every layer in the scene. A layer's own value wins. |

## Layer

Every layer has `shape` plus any of these:

| Field | Type | Notes |
|---|---|---|
| `count` | integer | Drones in this layer. Layers without a count share the drones that are left. |
| `center` | [x, y, z] | Default `[0, 60, 0]`. |
| `rotate` | [x, y, z] | Degrees, applied x then y then z. |
| `scale` | number or [x, y, z] | Stretches the shape. |
| `color` | colour | See Colours. Default white. |
| `effect` | effect | See Effects. |
| `motion` | motion | See Motion. Plays during the hold. |
| `brightness` | number | 0 to 1. Default 1. |
| `name` | string | For your own notes. |

## Shapes

| Shape | Extra fields (defaults) |
|---|---|
| `pad` | None. Lands every drone. Only as a scene's single `formation`. |
| `grid` | `size` [width, height] ([40, 40]), `cols` (auto), `plane` |
| `line` | `from` [x, y, z] ([-20, 0, 0]), `to` ([20, 0, 0]). Relative to `center`. |
| `circle` | `radius` (20), `arc` degrees (360; less makes an arc), `plane` |
| `polygon` | `sides` (6), `radius` (20), `plane` |
| `star` | `points` (5), `radius` (20), `innerRadius` (0.45 × radius), `plane` |
| `disk` | `radius` (20), `plane`. Filled circle. |
| `sphere` | `radius` (20). Even shell. |
| `torus` | `radius` (25), `tube` (5), `plane` of the ring (`xz`) |
| `helix` | `radius` (15), `height` (60), `turns` (3), `strands` (2). Vertical. |
| `cylinder` | `radius` (15), `height` (40). Vertical shell. |
| `cone` | `radius` (15), `height` (40). Point at the top. |
| `cube` | `size` (30). Edges only. |
| `spiral` | `radius` (30), `innerRadius` (0.08 × radius), `turns` (3), `plane` |
| `wave` | `size` [width, depth] ([60, 60]), `amplitude` (5), `wavelength` (30). A rippled level sheet. |
| `curve` | `curve` name, `size` (40), `plane`, plus curve fields below |
| `text` | `text`, `height` (14), `letterSpacing` columns (1), `density` 1 to 4 (1), `plane` |
| `path` | `points` list of [x, y] or [x, y, z], `closed` (false), `plane`. Drones spread evenly along the lines. |
| `points` | `points` list of [x, y] or [x, y, z], `plane`. One drone per point. |

Curves for `"shape": "curve"`:

| Curve | Fields |
|---|---|
| `heart` | none |
| `rose` | `k` petal number (5) |
| `butterfly` | none |
| `lissajous` | `a` (3), `b` (2), `phase` degrees (90) |
| `infinity` | none |
| `trefoil` | none. A knot with depth. |
| `spiral` | `turns` (3) |
| `flower` | `petals` (6) |

Text supports A to Z, 0 to 9, space and `! ? . , - ' : & + #`. Use `*` for a small heart. `text` and `points` have a fixed number of dots; if `count` is smaller, some dots are dropped. Extra drones in their layer stay dark.

## Colours

A colour is a hex string like `"#ff8800"` or an object:

| Mode | Fields |
|---|---|
| `solid` | `value` hex |
| `gradient` | `stops` (2 or more hex), `axis` (default `y`) |
| `rainbow` | `cycles` (1), `speed` cycles per second (0, still), `saturation` 0 to 1 (1), `axis` |
| `palette` | `colors` (hex list), `by`: `index` (default), `random`, `x`, `y`, `z`, `radial` or `angle` |

Axes: `x`, `y`, `z`, `radial` (out from the layer centre), `angle` (around the centre, in the layer's xy view) and `index` (order along the shape).

## Effects

An effect is a name like `"twinkle"` or an object `{"type": "chase", "speed": 1, "amount": 0.6, "axis": "index"}`. `speed` is roughly cycles per second. `amount` (0 to 1) is how deep the dimming goes.

| Effect | Look |
|---|---|
| `none` | Steady. |
| `twinkle` | Each drone softly glimmers at its own pace. |
| `pulse` | The whole layer breathes brighter and dimmer together. |
| `chase` | A bright band runs along `axis`. |
| `strobe` | Fast on and off flashing. Use sparingly. |
| `sparkle` | Random bright flashes over a dimmer base. |

## Motion

Motion plays during a scene's hold, around the layer's `center`.

| Field | Meaning |
|---|---|
| `spin` | Degrees per second. Negative spins the other way. |
| `axis` | Spin axis: `y` (default, like a carousel), `x` or `z`. |
| `wave` | `{"amplitude": 3, "wavelength": 30, "speed": 0.5}`. A ripple that travels along x. `speed` is in waves per second. |
| `breathe` | `{"amount": 0.15, "speed": 0.25}`. The shape grows and shrinks by `amount`. `speed` is in breaths per second. |

## A small worked example

```json
{
  "format": "drone-show/1",
  "title": "Hello Moon",
  "drones": 200,
  "environment": "lake",
  "scenes": [
    { "name": "Rise", "transition": 14, "hold": 2,
      "formation": { "shape": "grid", "plane": "xz", "size": [36, 36], "center": [0, 30, 0] },
      "color": "#ffe9c4" },
    { "name": "Moon", "transition": 20, "hold": 6,
      "formation": { "shape": "disk", "radius": 21, "center": [0, 70, 0] },
      "color": { "mode": "gradient", "stops": ["#9fb4ff", "#ffffff"], "axis": "radial" },
      "effect": "twinkle" },
    { "name": "Ring", "transition": 12, "hold": 8,
      "formation": { "shape": "torus", "radius": 30, "tube": 3, "plane": "xy", "center": [0, 70, 0],
        "motion": { "spin": 6, "axis": "z" } },
      "color": { "mode": "rainbow", "axis": "angle", "speed": 0.1 } },
    { "name": "Hi", "transition": 14, "hold": 6,
      "formation": { "shape": "text", "text": "HI", "height": 16, "center": [0, 60, 0] },
      "color": "#ffffff", "effect": { "type": "chase", "axis": "x", "speed": 0.6, "amount": 0.4 } },
    { "name": "Land", "transition": 22, "hold": 2, "formation": { "shape": "pad" } }
  ]
}
```

The five starter shows in the app (First Light, Night Garden, Deep Space, Kinetic Geometry and Countdown 2027) are bigger worked examples. Open one, then use **Copy current show** in the Load dialog to see its full file.

## Checking a show

When you load a show, the app reports, in order:

1. JSON mistakes, with the line and column.
2. Format errors, with the exact field path, like `scenes[2].formation.radius`.
3. Warnings for fields it does not know (they are ignored).
4. The safety report: speed, climb rate, spacing, height and distance, each with the scene and time. Each item has a button that jumps to that moment.

Fix errors by lengthening transitions, making shapes bigger, or using fewer drones in a shape.

## Prompt for any AI

```prompt
You are writing a drone light show for the Drone Show Simulator. Reply with ONE JSON object only, no commentary, in the format "drone-show/1" described here.

UNITS AND SPACE
- Metres, seconds, degrees. y is up, ground is y = 0. The audience is on the +z side looking toward -z.
- Flat shapes lie in the "xy" plane (facing the audience) unless "plane" is "xz" (level, like a carpet) or "yz" (edge-on).
- A layer's "center" defaults to [0, 60, 0]. Keep drones within x -80..80, y 15..120, z -40..40.

LIMITS (the app checks these)
- 1 to 1000 drones. Speed under 8 m/s, climb or descent under 5 m/s, drones never closer than 1.5 m (aim for 2.2 m), altitude under 150 m, within 200 m of the pad.
- Transition seconds must be at least 0.32 x the vertical distance and 0.2 x the total distance any drone travels. Lifting off to 60 m needs about 20 s. Big reshapes need 10 to 20 s.
- Spacing: circle radius r holds about 2.8r drones, sphere about 2r^2, disk about 0.5r^2. Text: about 18 drones per letter, height 14 m or more.
- Spin: spin(deg/s) x radius x 0.0175 must stay under 8 (under 5 for axis x or z).

SHOW
{ "format": "drone-show/1", "title": string, "drones": int, "environment": "harbor"|"lake"|"desert"|"stadium"|"alpine" (optional),
  "author", "description" (optional), "seed": int (optional),
  "music": { "bpm": n, "offset": s, "cues": [{ "t": s, "label": text }] } (optional),
  "scenes": [ scene, ... ] }
Drones start on a ground pad. The last scene must be { "name": "Land", "transition": T, "hold": 2, "formation": { "shape": "pad" } } where T is at least 0.35 x the height of the previous scene's highest drone (about 25 s from 70 m).

SCENE
{ "name", "transition": s (default 6), "hold": s (default 4),
  "easing": "easeInOutSine" (default) | "linear" | "easeInOutQuad" | "easeInOutCubic" | "easeInOutQuint" | "easeOutCubic" | "easeInCubic",
  "assign": "auto" (default) | "keep" (same drones keep the same slots, for moving or recolouring the same shape),
  "stagger": { "by": "x"|"y"|"z"|"radial"|"index"|"random", "amount": s less than transition, "reverse": bool } (optional, can cause crossings),
  exactly one of "formation": layer OR "layers": [layer, ...],
  "color", "effect", "motion": defaults for the scene's layers }

LAYER
{ "shape": name, "count": int (optional; layers without count share the remaining drones), "center": [x,y,z], "rotate": [x,y,z] degrees, "scale": n or [x,y,z],
  "color", "effect", "motion", "brightness": 0..1, plus shape fields:
  pad (no fields; only as a scene's single formation)
  grid: size [w,h], cols, plane
  line: from [x,y,z], to [x,y,z] (relative to center)
  circle: radius, arc (degrees, 360 = full), plane
  polygon: sides, radius, plane
  star: points, radius, innerRadius, plane
  disk: radius, plane
  sphere: radius
  torus: radius, tube, plane (ring plane, default "xz")
  helix: radius, height, turns, strands
  cylinder: radius, height
  cone: radius, height
  cube: size (edges only)
  spiral: radius, innerRadius, turns, plane
  wave: size [w,d], amplitude, wavelength (level rippled sheet)
  curve: curve = heart | rose (k) | butterfly | lissajous (a, b, phase) | infinity | trefoil | spiral (turns) | flower (petals); size; plane
  text: text (A-Z 0-9 space ! ? . , - ' : & + #, and * for a heart), height, letterSpacing, density 1..4, plane
  path: points [[x,y] or [x,y,z], ...], closed, plane (drones spread along the lines)
  points: points [[x,y] or [x,y,z], ...], plane (one drone per point) }

COLOUR: "#rrggbb" or
  { "mode": "solid", "value": hex }
  { "mode": "gradient", "stops": [hex, hex, ...], "axis": "x"|"y"|"z"|"radial"|"angle"|"index" }
  { "mode": "rainbow", "cycles": n, "speed": cycles per second, "saturation": 0..1, "axis": ... }
  { "mode": "palette", "colors": [hex, ...], "by": "index"|"random"|"x"|"y"|"z"|"radial"|"angle" }

EFFECT: "none"|"twinkle"|"pulse"|"chase"|"strobe"|"sparkle" or { "type": name, "speed": n, "amount": 0..1, "axis": "x"|"y"|"z"|"radial"|"angle"|"index" }

MOTION (plays during hold, around the layer center):
  { "spin": degrees per second, "axis": "y"|"x"|"z", "wave": { "amplitude": m, "wavelength": m, "speed": Hz }, "breathe": { "amount": 0..1, "speed": Hz } }

GOOD SHOWS
- 6 to 12 scenes, 2 to 5 minutes. Open with a lift-off to a low level grid, build to a big moment, end with a landing.
- Vary shape families (flat, 3D, text), keep colours purposeful, and use motion in holds so nothing sits still too long.
- Double-check counts against the spacing numbers above before you answer.

Now write the show described below. Return only the JSON.

MY SHOW:
```
