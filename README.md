# Riftclash Mobile

A StarCraft-style real-time strategy game built for phones, written in TypeScript.

Mine ore, build a base, train an army and break the enemy's. Three factions that play nothing alike, three game modes (land, sea and air), bots at three levels, and online matches with friends. Everything is designed around a touchscreen held sideways.

**Play in your phone's browser:** https://sdtslmn.github.io/riftclash-mobile/

**Android app:** download `Riftclash.apk` from the [latest release](https://github.com/sdtslmn/riftclash-mobile/releases/latest).

![A Directorate army meets the Horde, with the phone HUD around it](docs/screenshot.png)

This is the mobile edition. The desktop version, played with mouse and keyboard, lives in its own repository at [sdtslmn/riftclash](https://github.com/sdtslmn/riftclash). The two share their starting point but are developed separately, and online rooms never mix them.

## Install it like an app

You do not need an app store. Pick one:

- **Android, from the browser:** open the link above in Chrome and tap **Install app** in the main menu (or Chrome's menu → *Add to Home screen*). It opens fullscreen and works offline.
- **Android, as an APK:** download `Riftclash.apk` from the latest release and open it. Android asks once to allow installs from your browser or file manager.
- **iPhone and iPad:** open the link in Safari, tap the Share button → *Add to Home Screen*. It then opens fullscreen without the Safari bars.

## Playing on a touchscreen

Mobile RTS games have a reputation for fiddly controls. Before building this, I looked at what the ones that work do differently. In reviews of Iron Marines, players complain that units are too small to pick out with a finger. The Hypemasters team found that almost nobody box-selects on a phone, and that walking the camera back to the base to train units wore players out, so they capped sessions at about 15 minutes. Rusted Warfare players ask for pinch to zoom rather than pinch to select. Riftclash Mobile is built around those lessons:

- **Big targets.** The camera starts zoomed in, a finger counts as touching a unit up to 22 pixels away, and buttons scale with the screen.
- **Selection by button.** *Army* selects every combat unit, *Idle* cycles through idle workers, and groups 1 to 3 save and recall squads. Box selection is still there (hold, then drag) for when you want it.
- **Macro from anywhere.** The bar at the top of the screen lists your bases and production buildings with their progress. Tap one to give it orders without moving the camera. **Auto** keeps a building training one unit type whenever you have the ore and supply, so you are not tapping Train every 20 seconds.
- **One tap does the obvious thing.** With an army selected, tapping the map attack-moves there (Settings can switch this to a plain move). Tapping an enemy attacks it, and tapping ore sends workers mining.
- **Shorter matches.** 1v1 maps are smaller than on desktop. Bot-vs-bot games on Hard average about 14 minutes. There is also a *Relaxed* game speed.
- **Thumb-first layout.** The command card sits under your right thumb, with the most used buttons in the bottom corner. Hold any button to read what it does and what it costs.

| Gesture | What it does |
| --- | --- |
| Tap a unit or building | Select it |
| Tap the same unit twice, or hold it | Select every unit of that type on screen |
| Hold, then drag | Draw a selection box (a green ring fills while you hold) |
| Tap the map with units selected | Army attack-moves, workers move |
| Tap an enemy / ore | Attack it / mine it |
| Drag one finger | Move the camera; flick to glide |
| Pinch | Zoom |
| Tap or drag the minimap | Jump the camera |
| Hold a button | Show what it does without using it |
| Android back button | Open the menu (it never quits mid-game) |

Placing a building: select a worker, tap the structure, drag the outline into place and tap **Build**. The outline starts on the nearest free spot and turns red where you cannot build.

![Placing a Habitat: drag the outline, then tap Build](docs/build.png)

The game pauses itself when you switch apps, take a call or hold the phone upright, and keeps the screen awake while you play. In Settings you can choose Sharp, Balanced or Battery saver graphics (Battery saver renders at a lower resolution and 30 frames per second), turn vibration off, and change the interface size.

## The game

Each faction has its own workers, army, structures and rules. They are not equal unit for unit, but they are balanced as a whole.

- **Directorate:** disciplined infantry and artillery. Rigs stay on site while they build and can repair. Medics heal infantry resting near base.
- **Horde:** cheap, fast and many. Crawlers turn into the buildings they make, and everything patches itself up out of combat.
- **Synod:** few, costly and shielded. Lifters start a warp-in and leave, shields recharge, and structures need a Conduit power field.

Modes:

- **Classic:** a land war with full ground armies, on five map types.
- **Naval War:** every player holds an island on the Archipelago map and fights with ships.
- **Air War:** armies are aircraft that fly over water and rock.

The full unit tables are in the [desktop repository's README](https://github.com/sdtslmn/riftclash#three-factions); the numbers are the same here.

**Play now** starts a 1v1 against a bot with your last faction and mode. **Custom game** opens the full setup: up to four players in 1v1, 2v2 or free-for-all, any mix of bots and the map of your choice. **Online** hosts or joins a room by its 5-letter code, peer to peer through a public relay. Bots can fill empty seats.

![The main menu](docs/menu.png)

## Build and run

Node 24 or newer.

```bash
npm install
npm run dev -- --host
```

`--host` makes Vite print a network address, so you can open the game on a phone on the same Wi-Fi while you work on it.

```bash
npm test            # simulation, bots, lockstep and mode tests
npm run typecheck
npm run build       # production build in dist/, with an offline service worker
```

Every push to `main` deploys the web version to GitHub Pages and builds the Android APK.

### Android app

The Android app is the same web build inside a [Capacitor](https://capacitorjs.com) shell: fullscreen, landscape only, with the screen kept on. To build it yourself you need JDK 21 and the Android SDK (Android Studio installs both):

```bash
npm run android                      # build the web app and copy it into android/
cd android && ./gradlew assembleDebug
# the APK is in android/app/build/outputs/apk/debug/
```

Or run `npm run android:open` to open the project in Android Studio and run it on a connected phone.

The GitHub workflow builds a debug-signed APK on every push and attaches it to the release when a `v*` tag is pushed. A debug build is signed with a throwaway key, so installing a newer one over an older one can fail: uninstall the old version first. To get release builds signed with one stable key, add these repository secrets and the workflow uses them automatically: `ANDROID_KEYSTORE_BASE64` (the keystore file, base64-encoded), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.

## How it is built

- **Simulation** (`src/sim`): deterministic, fixed 20 ticks a second, integer positions. The same inputs always give the same game, which is what keeps online play in sync. Mobile adds auto-repeat production and tighter maps.
- **Touch input** (`src/input/touch.ts`): pointer events, so touch, pen and mouse all work. Tap, pan with fling, pinch, long-press box select, double tap, and a draggable building outline. A mouse gets right-click commands and wheel zoom as a bonus.
- **HUD** (`src/ui`): plain HTML over the canvas, sized from the screen height and kept clear of notches with safe-area insets.
- **Rendering** (`src/render`): PixiJS 8 with WebGL. The render resolution is capped by the graphics setting, since a phone with a 3x screen does not need all of it.
- **Bots** (`src/ai`) play all three factions in all three modes.
- **Online** (`src/net`): PeerJS WebRTC with lockstep: only commands go over the network, never game state.

## License

MIT
