import SwiftUI
import WebKit

@main
struct StandByApp: App {
    init() {
        Remote.run = { await Engine.shared.act($0) }
        Task { @MainActor in Engine.shared.start() }
    }
    var body: some Scene {
        WindowGroup {
            Screen().ignoresSafeArea().background(.black).statusBarHidden()
                .persistentSystemOverlays(.hidden).defersSystemGestures(on: .bottom)
                .onAppear { UIApplication.shared.isIdleTimerDisabled = true }   // the screen stays on
        }
    }
}

/// The full-screen clock, icons, song list and falling lyrics (the files in the app folder).
struct Screen: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }
    func makeUIView(context: Context) -> WKWebView {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(context.coordinator, forURLScheme: "standby")
        c.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "native")
        c.userContentController.addUserScript(WKUserScript(source: "window.nativeConnected=\(Spotify.shared.connected)", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.allowsInlineMediaPlayback = true; c.mediaTypesRequiringUserActionForPlayback = []   // SoundCloud's player
        let w = WKWebView(frame: .zero, configuration: c)
        w.isOpaque = false; w.backgroundColor = .black; w.scrollView.contentInsetAdjustmentBehavior = .never; w.scrollView.bounces = false
        w.navigationDelegate = context.coordinator; w.uiDelegate = context.coordinator
        w.load(URLRequest(url: URL(string: "standby://app/index.html")!))
        return w
    }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

@MainActor
final class Bridge: NSObject, WKURLSchemeHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!, name = url.lastPathComponent
        let types = ["html": "text/html", "css": "text/css", "js": "text/javascript", "json": "application/json", "png": "image/png"]
        guard let type = types[url.pathExtension], let file = Bundle.main.url(forResource: name, withExtension: nil, subdirectory: "app"), var d = try? Data(contentsOf: file) else {
            return task.didFailWithError(URLError(.fileDoesNotExist))
        }
        if name == "index.html" { d = Data(String(decoding: d, as: UTF8.self).replacingOccurrences(of: "'self'", with: "'self' standby:").utf8) }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Content-Length": String(d.count)])!)
        task.didReceive(d); task.didFinish()
    }
    func webView(_ w: WKWebView, stop task: WKURLSchemeTask) {}

    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == "standby", let b = m.body as? [String: Any] else { return replyHandler(nil, "no") }
        Task { @MainActor in
            do {
                switch b["do"] as? String {
                case "token": replyHandler(try await Spotify.shared.token(fresh: b["fresh"] as? Bool ?? false), nil)
                case "connect": try await Spotify.shared.connect(b["id"] as? String ?? ""); await Engine.shared.refresh(); replyHandler(true, nil)
                case "browse": replyHandler(await Browse.pick(b["q"] as? String ?? ""), nil)
                case "disconnect": Spotify.shared.disconnect(); await Engine.shared.refresh(); replyHandler(true, nil)
                default: replyHandler(nil, "no")
                }
            } catch { replyHandler(nil, error.localizedDescription) }
        }
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = a.request.url, url.scheme != "standby" else { return .allow }
        if let frame = a.targetFrame, !frame.isMainFrame { return ["https", "about"].contains(url.scheme ?? "") ? .allow : .cancel }   // SoundCloud's player
        _ = await UIApplication.shared.open(url)   // other apps and web pages open outside
        return .cancel
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = a.request.url { UIApplication.shared.open(url) }
        return nil
    }
}
