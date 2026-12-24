# Home Roads Drone

An Android app that shows the live camera of a DJI Mavic 2 Pro with real place and road names on top of it. The names come from OpenStreetMap and are placed from the drone's GPS position, height and camera direction. The app never sends flight commands: you fly with the sticks as usual.

**Status: test version.** It has not been flown with a real drone yet.

## Install and try it without a drone

1. Open the APK file on an Android phone (Android 7 or newer) and allow the install when asked.
2. Press **Demo flight** and type a place, or press **Where I am now**. You see a drawn ground with the real names of that place.
3. Press **Record** to save a video with the names on it. Videos go to the gallery, in `Movies/HomeRoadsDrone`. They have no sound.

## Fly with the drone

1. Create an app at [developer.dji.com](https://developer.dji.com): type Mobile SDK, Android, package name `com.homeroads.dronear`.
2. In this app press **DJI App Key** and paste the key. It is stored only on the phone. **Never put it in this public repository.**
3. Close DJI GO 4 fully, because only one app can use the remote controller.
4. Switch on the remote and the drone, plug the phone into the remote, and press **Fly with my drone**. The first start needs internet so that DJI can check the key.
5. Before take-off, or in a safe hover with a second person watching the drone, press **Align** and drag the yellow road lines onto the real roads. The app remembers it.

This app does not show DJI's warnings, no-fly alerts or camera settings. Keep the drone in sight, follow the local drone rules, and set the return-to-home height in DJI GO 4 beforehand.

### Align buttons

| Button | Use it when |
|---|---|
| Drag the picture | Names sit to one side, or too high or low |
| Wide / HQ video | The camera is set to "Full FOV" or photos (Wide), or to 4K "HQ" (HQ video) |
| Zoom − / + | Names fit in the middle but drift near the edges |
| Earlier / Later | Names run ahead of the video, or behind it, while turning |

## Without internet

**Save an area** downloads names and ground heights for about 5 km around a place. Do it at home on Wi-Fi. Places you have already seen are also kept.

## How exact are the names?

GPS and compass errors move names by a few metres, more when the drone is far from the place or the compass is disturbed. Names behind hills are hidden, but names behind buildings are not. OpenStreetMap has few names in some areas; anyone can add missing ones at openstreetmap.org.

## Build

Needs JDK 17 or newer and the Android SDK (platform 34).

```
./gradlew :core:test :app:testDebugUnitTest   # tests
./gradlew :app:assembleDebug                  # app/build/outputs/apk/debug/app-debug.apk
```

- `core/`: placement maths, map reading and label choice. Plain Java, tested without a phone.
- `app/`: screens, DJI link, downloads and recording.
- `app/test-signing.keystore` is a public key for test builds only. A store release needs a private one.
- The app targets Android 13 on purpose: DJI's SDK 4.18 [crashes on Android 14](https://github.com/dji-sdk/Mobile-SDK-Android/issues/1256) when an app targets that version.
