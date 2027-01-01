# Avenue 07

Endless night driving in the rain. Vite, TypeScript, Three.js (WebGL2). All
geometry, textures and sound are generated in code; the HUD font is bundled.

    npm install
    npm run dev        # http://localhost:5173
    npm run typecheck
    npm run build      # type-check + production bundle in dist/
    npm run preview

Play it: https://micro9854.github.io/avenue-07/

## Controls

A/D or arrows steer, W pushes past cruise speed, S brakes, R restarts,
P pauses, M mutes, V toggles the 9:16 frame, Q opens quality, F shows stats.
Touch: drag to steer, second finger brakes.

URL options: `?q=low|medium|high|auto`, `?frame=9x16`, `?stats`.

## Budgets

Measured on a GTX 1650 SUPER, full frame including GPU completion.

| Preset | Draw calls | Triangles | 1920x1080 | 3840x2160 |
| ------ | ---------- | --------- | --------- | --------- |
| Low    | 23         | 69k       | 1.6 ms    | 4.7 ms    |
| Medium | 47         | 138k      | 3.0 ms    | 8.6 ms    |
| High   | 49         | 141k      | 3.9 ms    | 11.2 ms   |

A 60 fps frame is 16.7 ms. Keep Low under 30 draws and High under 60.
Anything on layer 0 is drawn twice on Medium/High (once for the mirror); put
things the road need not reflect on layer 1 (`MAIN_ONLY`).

## Tuning the wet road

Look: `WET` in `src/render/Road.ts`. To try values live, in the console:

    __avenue.wet.reflect = 1.3; __avenue.applyWet()

| Too flat                         | Too shiny or busy             |
| -------------------------------- | ----------------------------- |
| `reflect` 1.0 -> 1.3             | `reflect` 1.0 -> 0.7          |
| `puddles` 0.5 -> 0.8             | `puddles` 0.5 -> 0.2          |
| `smear` 0.24 -> 0.32 (longer streaks) | `bump` 0.42 -> 0.25 (fewer flecks) |

Cost: `src/render/quality.ts`. If it is too heavy, lower `reflScale` first
(mirror resolution), then `taps` (samples per road pixel), then `dpr`.
`reflScale: 0` with `taps: 0` switches a preset to the analytic reflection
that Low uses.

## Layout

- `src/game` fixed 120 Hz simulation, no rendering imports
- `src/render` scene, shaders, pools, post, quality presets
- `src/audio` Web Audio synthesis
- `src/ui` HUD
