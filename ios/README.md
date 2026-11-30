# Saath for iPhone (source only, not compiled or tested)

Status: native Swift source written and reviewed by reading only. It has NOT been built, run or tested: this was prepared on Linux with no Xcode.

What it does: loads the same Gemini Live primary guide (bundled web/). Mic only starts after a deliberate tap (WKUIDelegate grants microphone capture to the bundled page only; Live is stopped when the app resigns active, so no hidden mic). Swift bridge fetches a one-use Gemini token from the Saath Worker (URLSession; passcode login only if the Worker asks). Apple speech recognition remains only for the legacy ?legacy=1 scripted mode. Requires NSMicrophoneUsageDescription (set in project.yml). Not compiled; WKWebView getUserMedia/WebSocket audio on iOS is untested.
What iOS cannot do: float over other apps. The guide lives inside the Saath app. She switches to Swiggy, switches back, and tells Saath what she sees. Saath never taps, types or reads another app.

Install on your own iPhone, free (needs a Mac with Xcode, a USB cable, a free Apple ID):
1. brew install xcodegen   (or create a new iOS App project named Saath and add these files by hand)
2. cd ios && xcodegen generate && open Saath.xcodeproj
3. Xcode > Settings > Accounts: add your Apple ID. In the Saath target > Signing & Capabilities choose your Personal Team.
4. iPhone: Settings > Privacy & Security > Developer Mode on. Plug in, pick the phone, Run. Then Settings > General > VPN & Device Management > trust your Apple ID.
Free-team apps expire after 7 days and need a re-run from Xcode. No paid Apple enrollment is used or needed.
