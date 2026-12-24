# Home Roads: drive and race your real streets

**New: 3D game view (`drive.html`).** Press **Play here** on the globe and the real streets around that spot are rebuilt as a 3D game world: textured roads with lane markings, sidewalks, bridges with pillars, buildings with windows (hospitals get red crosses), parks, rivers, trees, street lamps, traffic lights and STOP signs. You get a detailed car or a cyclist, AI traffic that follows the real roads, keeps its lane (left or right side by country) and stops at red lights, day / sunset / night, shadows, reflections and glow. Keys: `N` time of day, `C` camera, `L` labels.

Two versions:
- `index.html`: **the main game. No key, no sign-up, nothing to type.** It opens on a spinning 3D Earth with satellite photos. Spin and zoom to any place, or type a country, city, village or street, then press **Play here**.
- `earth.html`: optional Google photo-real 3D mode. Only the game owner adds a key once inside the file (`OWNER_KEY` at the top of the script); players never see a key box.

A web game where you search any place on Earth and drive a car or ride a cycle on its real roads, between real 3D buildings, with real traffic signals, stop signs and crossings from OpenStreetMap.

## How to play

1. Open `index.html` in Chrome, Edge or Firefox (double-click works; hosting it online is better, see below).
2. Spin and zoom the Earth, or type a country, city, village or street and press **Find**. Put the yellow circle on the street you want and press **Play here**. **World** in the game takes you back to the Earth.
3. Drive with **W A S D** or the arrow keys. On a phone, use the on-screen buttons.

| Key | Action |
|---|---|
| W / ↑ | Accelerate |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Handbrake |
| R | Back onto the road (or the race route) |
| C | Camera: chase, top-down, street level |
| H | Horn (car) or bell (cycle) |
| L | Map layers panel |

## Features in this prototype

- **Any place in the world**: search powered by OpenStreetMap (Nominatim).
- **Car and Cycle** with different speed and handling.
- **Real roads**: the game knows where the roads are. Leave the road and you slow down. Hit a building and you bounce.
- **Real 3D buildings** and optional **satellite photo ground** for a Google Earth feel.
- **Map layers on/off**: town names, shops and places, street names, house numbers, 3D buildings, signals.
- **Street name display** in English and the local script.
- **Learn your roads**: real traffic signals, STOP signs, give-way signs, zebra crossings and rail crossings appear on the map. A yellow warning sign shows what is ahead. Light colours are simulated, because real signal timing data is not public.
- **Road sense score**: you lose points for running red lights, rolling through STOP signs, speeding over crossings, crashes and driving off road. You gain points for stopping properly.
- **Race mode**: a random race on real roads, or **Pick finish** to tap any spot on the map. You get a route with checkpoints, a timer, green road-sign style turn directions and spoken directions.
- **Ghost racing**: your best run is saved and replayed as a purple ghost.
- **Challenge a friend**: after a race, copy a link. Your friend races the exact same route and sees your time to beat.
- **Mini-map** that turns with you.

## Drone app (`drone/`)

A separate Android app that shows a DJI Mavic 2 Pro's live camera with real place and road names on it. See [drone/README.md](drone/README.md).

## Fly mode (`fly.html`)

Pick **Fly** on the menu (or **Fly here** while driving) to fly over the real Earth:

- **Fighter jet**: fast, with an afterburner (Space).
- **Plane**: a big passenger plane with slow, gentle turns.
- **Helicopter**: hover, go up and down, and land anywhere flat.

The ground is the real satellite photo on a 3D globe, with real hills (AWS Terrain Tiles), real 3D buildings and place names (OpenStreetMap through OpenFreeMap). If you hit the ground or a building, you see a slow-motion crash. No key is needed.

Keys: W S or arrows to move the nose, A D to bank and turn, Shift and Ctrl for power (for the helicopter, up and down), C for the camera, and R to restart. On phones, use the stick on the screen and the power slider.

## Google Earth mode (`earth.html`): the real Google 3D world

`earth.html` drives inside **Google Photorealistic 3D Tiles**, the same 3D photo-mesh Google Earth uses: the real homes, bridges, hospitals, shops, trees and hills. It streams in as you drive, so you can roam 10 to 20 km and more. You drive on the real ground (up ramps, over bridges, up hills) and bump into real buildings when you leave the road.

On top of the Google 3D world, free OpenStreetMap data adds the game layer: road lines for steering help and street names, signals and STOP signs, turn-by-turn race routes, and switchable labels for hospitals, shops, food, schools and temples, banks and fuel, and village and area names.

### You need one key (pick one)

**Option A: free Cesium ion account (recommended to start, no credit card)**
1. Sign up at https://ion.cesium.com/signup
2. Open **Access Tokens** and copy the **Default** token (a long text starting with `eyJ`).
3. Open `earth.html`, paste the token in the key box, and search your place.

Limits: about 1,000 game loads per month free, personal or non-commercial use. Search also uses Google's place search through this token.

**Option B: your own Google Maps Platform key (for a real launch)**
1. Go to https://console.cloud.google.com, create a project and add a billing account (card needed).
2. Turn on **Map Tiles API**.
3. Create an API key under **Credentials**. Restrict it to Map Tiles API and to your website address.
4. Paste the key (starts with `AIza`) in the key box.

Cost: 1,000 free 3D loads per month, then about **$6 per 1,000 loads** (cheaper at high volume). One "load" is one time a player opens the 3D world; it then streams for hours. Set a budget alert in Google Cloud so you are never surprised.

**Not used (to keep costs zero):** Google Places API for shop and hospital names costs about $32 per 1,000 searches after 5,000 free a month, so labels come from free OpenStreetMap instead. It can be switched on later if you want Google's exact business list.

### Rules to know
- Google's 3D tiles cannot be downloaded or saved for offline play; they always stream live. That is why the game loads as you drive.
- Google and the data providers' logos and credits must stay visible at the bottom of the screen.
- Before a commercial launch, read the Google Maps Platform terms for games, or use a Cesium commercial plan.

### Extra controls in Google Earth mode
`F` switches to look-around mode (drag to rotate, scroll to zoom), and `F` again goes back to driving. The Labels panel has "Show road lines" for learning the road network.

## Data and cost for the free version (`index.html`, no API key needed)

| What | Service | Cost |
|---|---|---|
| Map, roads, 3D buildings | OpenFreeMap (OpenStreetMap data) | Free, no key |
| Satellite photos | Esri World Imagery | Free for light use, attribution shown |
| Place search | Nominatim (OpenStreetMap) | Free, fair-use limits |
| Signals and signs | Overpass API (OpenStreetMap) | Free, fair-use limits |
| Race routes | OSRM demo server (car), FOSSGIS (cycle) | Free, fair-use limits |

The free public servers are fine for a prototype and friends. For a public launch with many players, switch to paid or self-hosted versions (for example MapTiler or Stadia for maps, your own OSRM server). Everything is set in the CONFIG block at the top of the script, so this is a few-line change.

**Google Earth's exact 3D city models** (Google Photorealistic 3D Tiles via CesiumJS) are possible as a later upgrade. They need a Google Cloud account with billing and an API key, and have a monthly free allowance after which you pay per use.

## Putting it online for free

- **Netlify Drop**: go to app.netlify.com/drop and drag the folder in. You get a link in seconds.
- **GitHub Pages**: put `index.html` in a GitHub repo and turn on Pages.

## Architecture and next steps

The game is one HTML file with clear sections: CONFIG, STATE, NETWORK LAYER, MAP, ROAD CACHE, SIGNALS, RACE, PHYSICS, CAMERA, HUD.

- **Multiplayer**: every other racer (the ghost today) is a "remote player" in `S.others`. Live racing needs a small WebSocket server (for example Colyseus, or Cloudflare Durable Objects) that relays positions; the `net` object is the plug-in point.
- **Mobile app**: wrap the same web code with Capacitor for Android and iOS, adding phone tilt steering.
- **More game types**: shooting, delivery, treasure hunt or adventure modes can reuse the map, vehicle, road cache and route systems.
- **Ideas**: AI traffic cars on real roads, day and night, weather, real speed limits from OpenStreetMap, driving-test lessons for your own area, leaderboards per route.
