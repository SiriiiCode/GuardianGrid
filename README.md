# GuardianGrid App

GuardianGrid is now structured as a mobile-first web app/PWA, not a single demo page. It includes an app shell, bottom navigation, install metadata, offline cache support, and interactive safety workflows that can later connect to the existing FastAPI risk engine.

## Run locally

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

Open:

```text
http://127.0.0.1:4173/index.html
```

## App areas

- Trip Safety: destination selection, route comparison, simulated safety map, risk signals, and safe-place routing.
- Guardian: emergency contacts, live sharing state, live voice phrase SOS, live scream detection, and dispatch packet preview.
- Report: anonymous incident reporting and end-trip review.
- Feed: live safety event stream, voice SOS simulation, and silent volume-button SOS simulation.

## Offline behavior

The app is configured as a PWA with a service worker. Core files are cached for offline reloads, route/risk UI falls back to local data, and SOS packets are saved to `localStorage` when the browser reports offline mode.

Live voice phrase detection uses the browser Speech Recognition API when available. Scream detection uses local microphone audio analysis in the browser and does not need a backend.

## Backend integration

The app calls `/predict-risk` when available and falls back to local route profiles when the backend is not running. The same pattern can be extended to `/analyze-risk` and `/analyze-review`.
