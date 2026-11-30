# Saath: Aap boliye. Saath seekhiye.

A voice-first companion that helps an older or less tech-confident person in India finish tasks on a smartphone, one spoken step at a time. Hindi, Odia and Hinglish, with the interface also available in English. She taps every button herself. Saath never orders, pays, sends, deletes or taps anything on its own.

If she says "nahi mil raha" (I can't find it), Saath asks "abhi screen par kya dikh raha hai?" (what is on your screen now?), listens to her description and continues from what she says. It never pretends it can see the screen.

Live: https://saathapp.pages.dev

## What is inside

- **Web app** (`public/`): a single-page voice guide. Gemini Live is the voice: real-time two-way conversation with automatic understanding of Hindi, Odia, English and mixed Hinglish speech. Replies stay in the chosen conversation language unless the user asks to switch.
- **Guest use**: no login needed. An optional account (username + password only, no email or phone) keeps language and voice settings across devices.
- **Phone madad (helper mode)**: on Android, Saath can open the phone's own apps pre-filled after the user approves a recap: Clock alarm/timer, dialer with a number typed in, Maps search, Wi-Fi/Bluetooth/display/sound settings, camera, new-contact screen. She always presses Save, Start, Call or the switch herself.
- **Android app** (`android/`): native WebView shell with a floating overlay bubble that can sit over other apps while Saath guides her.
- **iOS** (`ios/`): early project files, in preparation; not yet built or tested on a device.
- **Cloudflare Worker** (`cloudflare/`): serves the site and the account service, and mints one-use ephemeral Gemini Live tokens so the API key never leaves the server.
- **Voice previews** (`public/voices/`): short pre-generated clips so the user can hear each Gemini voice before choosing.

## Run (web)

    docker compose up --build
    # open http://localhost:8080 (Chrome), allow the microphone

It starts and works with no .env and no keys: the page loads, accounts are off, and voice falls back to the browser's own speech recognition where available (Hindi works in Chrome; Odia may not). The status line says "key not set".

Plain Node works too:

    node server.js   # http://localhost:8080, no dependencies

## Optional key (full Gemini understanding + Live)

    cp .env.example .env     # add GEMINI_API_KEY (free key from Google AI Studio)
    docker compose up --build

The key stays on the server. Never commit a real key.

## Android

    # the app bundles the web UI; copy it into assets first
    ./scripts/sync-web.sh
    cd android && gradle assembleDebug        # or open android/ in Android Studio

The APK then works fully offline for the guide UI; Live voice needs the deployed Worker URL (already set in the source).

## Deploy (Cloudflare)

    cd cloudflare
    npx wrangler deploy   # needs your own Cloudflare account + GEMINI_API_KEY secret

## Environment variables

See `.env.example`: GEMINI_API_KEY, GEMINI_MODEL, LIVE_MODEL, PORT.

## Honest limits

- Free tier only: all users share one free Gemini quota; Live sessions end after about 10 minutes and can be restarted.
- Hindi and Odia strings are machine-assisted and have not been reviewed by a native speaker; mistakes are possible, and the app says so.
- Voice recognition of Odia speech in the browser (non-Live fallback) is not guaranteed.
- iOS is not built; Android overlay needs the "display over other apps" permission.
- Prototype: not for real emergencies, money or medical use.
