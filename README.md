# Drone Show Simulator

A photoreal 3D drone light show simulator that runs in the browser, on a phone or full screen on a TV.

- **5 places:** harbor city, mountain lake, desert, stadium and alpine valley, all at night.
- **5 starter shows:** First Light, Night Garden, Deep Space, Kinetic Geometry and Countdown 2027.
- **Cameras:** cinematic auto-director, crowd view, slow orbit, fly-through, ride a drone, overhead and free look.
- **Show protocol:** shows are plain JSON in the `drone-show/1` format. Any AI can write one using the prompt in [PROTOCOL.md](PROTOCOL.md). The app validates every show and runs a flight safety check for speed, spacing, height and distance.

## Run it

It is a static site with no build step. Serve the folder with any web server, for example:

```
python3 -m http.server 8000
```

then open http://localhost:8000. Opening `index.html` straight from disk will not work, because browsers block module imports from `file://`.

## Files

| File | What it is |
|---|---|
| `index.html` | Page and controls |
| `app.js` | Renderer, cameras, UI |
| `envs.js` | The five environments |
| `engine.js` | Show format: validation, formations, drone assignment, timing and safety checks. No three.js, runs in Node too. |
| `shows/` | The starter shows |
| `PROTOCOL.md` | The show format guide and AI prompt |
| `drone-show.schema.json` | JSON Schema for the format |
| `lib/` | three.js r160 (MIT licence) |

## Keys

Space play/pause, arrows seek, F full screen, C next camera, N next drone when riding one, 1 to 5 change place.
