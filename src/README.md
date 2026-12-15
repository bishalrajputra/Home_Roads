# Real 3D test page source

`real3d.js` is the source of `js/real3d.bundle.js` (used by `real3d.html`). It uses three.js and
[3d-tiles-renderer](https://github.com/NASA-AMMOS/3DTilesRendererJS) to show Google Photorealistic 3D Tiles.

Rebuild after editing:

```
npm i three@0.170.0 3d-tiles-renderer@0.5.5 esbuild
npx esbuild src/real3d.js --bundle --format=esm --minify --outfile=js/real3d.bundle.js
```

The Google Maps API key is typed by the player and kept only in their browser (localStorage); it is never in the repo.
The walking person is `assets/people/Soldier.glb` from the three.js examples (Mixamo animations).
