import SwiftUI
import WebKit
import Speech
import AVFoundation

@main struct SaathApp: App {
  var body: some Scene { WindowGroup { WebHost().ignoresSafeArea() } }
}

/// Same guide as Android, bundled in web/. Native powers: listen (Apple speech) only. No taps, no screen reading, no floating bubble (iOS does not allow it).
final class Listener: NSObject, WKScriptMessageHandler, WKUIDelegate {
  /// Microphone for Gemini Live: the page asks via getUserMedia; allow it only after the user's own button tap (the page starts Live only on tap) and only for our bundled page.
  func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) { decisionHandler(type == .microphone ? .grant : .deny) }
  func stopLive() { js("try{Live.on&&Live.stop('Mic band: app peeche gaya.')}catch(e){}") }
  weak var web: WKWebView?
  private let engine = AVAudioEngine()
  private var task: SFSpeechRecognitionTask?
  private var req: SFSpeechAudioBufferRecognitionRequest?
  private var silence: Timer?
  private var best = ""
  private var finished = false

  private func js(_ s: String) { DispatchQueue.main.async { self.web?.evaluateJavaScript(s) } }
  private func q(_ s: String) -> String { "'" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'").replacingOccurrences(of: "\n", with: " ") + "'" }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let d = m.body as? [String: String], let a = d["a"] else { return }
    switch a {
    case "caps":
      func ok(_ t: String) -> String { if let r = SFSpeechRecognizer(locale: Locale(identifier: t)) { return r.isAvailable ? "true" : "false" }; return "false" }
      js("window.__nativeCaps&&window.__nativeCaps({hi:\(ok("hi-IN")),or:\(ok("or-IN")),svc:true})")
    case "listen": listen(d["lang"] ?? "hi-IN")
    case "stop": finish()
    case "liveToken": liveToken(d["pw"] ?? "", d["lang"] ?? "hi", d["voice"] ?? "Sulafat")
    default: break
    }
  }

  // Gemini Live token. Public build: the Worker issues rate-limited one-use tokens without a passcode. Falls back to passcode login only if asked (401).
  static var pw: String? = nil
  private let base = "https://saathapp.pages.dev"
  private func liveToken(_ pwIn: String, _ lang: String, _ voice: String) {
    let allowed = ["Sulafat","Aoede","Charon","Kore","Puck","Leda"]
    let body = try? JSONSerialization.data(withJSONObject: ["lang": lang == "or" ? "or" : "hi", "voice": allowed.contains(voice) ? voice : "Sulafat"])
    func post(_ cookie: String?, _ done: @escaping (Int, String) -> Void) {
      var r = URLRequest(url: URL(string: base + "/api/live-token")!); r.httpMethod = "POST"; r.httpBody = body
      r.setValue("application/json", forHTTPHeaderField: "Content-Type"); if let c = cookie { r.setValue(c, forHTTPHeaderField: "Cookie") }
      r.timeoutInterval = 20
      URLSession.shared.dataTask(with: r) { data, resp, _ in
        done((resp as? HTTPURLResponse)?.statusCode ?? 599, String(data: data ?? Data(), encoding: .utf8) ?? "") }.resume()
    }
    let finish: (Int, String) -> Void = { st, b in self.js("window.__nativeLiveToken&&window.__nativeLiveToken(\(st),\(self.q(b)))") }
    post(nil) { st, b in
      if st != 401 && st != 303 { finish(st, b); return }
      guard let pw = pwIn.isEmpty ? Listener.pw : pwIn else { finish(401, ""); return }
      var l = URLRequest(url: URL(string: self.base + "/login")!); l.httpMethod = "POST"
      l.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
      l.httpBody = ("username=saath&password=" + (pw.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")).data(using: .utf8)
      let cfg = URLSessionConfiguration.ephemeral; cfg.httpShouldSetCookies = false
      final class NoRedirect: NSObject, URLSessionTaskDelegate { func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest n: URLRequest, completionHandler c: @escaping (URLRequest?) -> Void) { c(nil) } }
      URLSession(configuration: cfg, delegate: NoRedirect(), delegateQueue: nil).dataTask(with: l) { _, resp, _ in
        let h = (resp as? HTTPURLResponse)
        let ck = (h?.value(forHTTPHeaderField: "Set-Cookie") ?? "").split(separator: ";").first.map(String.init)
        guard h?.statusCode == 303, let cookie = ck, cookie.hasPrefix("saath_session=") else { Listener.pw = nil; finish(401, ""); return }
        Listener.pw = pw
        post(cookie) { st2, b2 in finish(st2, b2) }
      }.resume()
    }
  }

  private func listen(_ tag: String) {
    SFSpeechRecognizer.requestAuthorization { st in
      guard st == .authorized else { self.js("window.__nativeError('perm','')"); return }
      AVAudioSession.sharedInstance().requestRecordPermission { granted in
        guard granted else { self.js("window.__nativeError('perm','')"); return }
        DispatchQueue.main.async { self.begin(tag) }
      }
    }
  }

  private func begin(_ tag: String) {
    finish(silent: true)
    // Never substitute another language: if Apple has no recogniser for this locale, say so.
    guard let rec = SFSpeechRecognizer(locale: Locale(identifier: tag)), rec.isAvailable else { js("window.__nativeError('lang','')"); return }
    do {
      let s = AVAudioSession.sharedInstance()
      try s.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker])
      try s.setActive(true, options: .notifyOthersOnDeactivation)
      let r = SFSpeechAudioBufferRecognitionRequest(); r.shouldReportPartialResults = true; req = r
      let node = engine.inputNode
      node.removeTap(onBus: 0)
      node.installTap(onBus: 0, bufferSize: 1024, format: node.outputFormat(forBus: 0)) { buf, _ in
        r.append(buf)
        if let ch = buf.floatChannelData?[0] { var sum: Float = 0; for i in 0..<Int(buf.frameLength) { sum += ch[i] * ch[i] }
          let rms = sqrt(sum / Float(max(1, buf.frameLength))); self.js("window.__nativeLevel&&window.__nativeLevel(\(min(1, rms * 12)))") }
      }
      engine.prepare(); try engine.start()
      best = ""; finished = false
      armSilence(8.0)
      task = rec.recognitionTask(with: r) { res, err in
        if let res = res { self.best = res.bestTranscription.formattedString
          if res.isFinal { self.deliver(res.bestTranscription.segments.last?.confidence ?? -1); return }
          DispatchQueue.main.async { self.armSilence(1.8) } }
        if err != nil { DispatchQueue.main.async { self.deliver(-1) } }
      }
    } catch { js("window.__nativeError('net','audio start failed')") }
  }

  private func armSilence(_ t: TimeInterval) {
    silence?.invalidate()
    silence = Timer.scheduledTimer(withTimeInterval: t, repeats: false) { _ in self.req?.endAudio(); DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.deliver(-1) } }
  }

  private func deliver(_ conf: Float) {
    guard !finished else { return }; finished = true
    let text = best; finish(silent: true)
    if text.isEmpty { js("window.__nativeError('nomatch','')") } else { js("window.__nativeResult(\(q(text)),\(conf > 0 ? Double(conf) : -1))") }
  }

  func finish(silent: Bool = false) {
    silence?.invalidate()
    if engine.isRunning { engine.stop(); engine.inputNode.removeTap(onBus: 0) }
    req?.endAudio(); task?.cancel(); task = nil; req = nil
    if !silent && !finished { finished = true; js("window.__nativeError('nomatch','')") }
  }
}

struct WebHost: UIViewRepresentable {
  func makeUIView(context: Context) -> WKWebView {
    let l = Listener()
    let cfg = WKWebViewConfiguration()
    cfg.mediaTypesRequiringUserActionForPlayback = []
    cfg.allowsInlineMediaPlayback = true
    let shim = """
    window.SaathNative={platform:'ios',
      listen:function(l){webkit.messageHandlers.saath.postMessage({a:'listen',lang:l})},
      stop:function(){webkit.messageHandlers.saath.postMessage({a:'stop'})},
      liveToken:function(pw,l,v){webkit.messageHandlers.saath.postMessage({a:'liveToken',pw:pw||'',lang:l,voice:v||''})},
      capabilities:function(){webkit.messageHandlers.saath.postMessage({a:'caps'})},
      startOverlay:function(){},closeOverlay:function(){}};
    """
    cfg.userContentController.addUserScript(WKUserScript(source: shim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    cfg.userContentController.add(l, name: "saath")
    let w = WKWebView(frame: .zero, configuration: cfg)
    l.web = w
    w.uiDelegate = l
    NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak l] _ in l?.stopLive() }
    context.coordinator.listener = l
    if let dir = Bundle.main.url(forResource: "web", withExtension: nil) {
      let idx = dir.appendingPathComponent("index.html")
      var comps = URLComponents(url: idx, resolvingAgainstBaseURL: false)!
      comps.queryItems = [URLQueryItem(name: "mode", value: "app")]
      w.loadFileURL(comps.url!, allowingReadAccessTo: dir)
    }
    return w
  }
  func updateUIView(_ v: WKWebView, context: Context) {}
  func makeCoordinator() -> Coord { Coord() }
  final class Coord { var listener: Listener? }
}
