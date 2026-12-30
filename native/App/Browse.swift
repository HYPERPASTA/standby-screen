import UIKit
import WebKit

/// SoundCloud's own website, with an Add button that hands the open song or playlist back to the app.
@MainActor
final class Browse: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var web: WKWebView!
    private var done: ((String?) -> Void)?
    private var words = ""

    static func pick(_ words: String) async -> String? {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        guard let top = window?.rootViewController, top.presentedViewController == nil else { return nil }
        return await withCheckedContinuation { c in
            let b = Browse(); b.words = words; b.done = { c.resume(returning: $0) }
            b.modalPresentationStyle = .fullScreen
            top.present(b, animated: true)
        }
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        web.navigationDelegate = self; web.uiDelegate = self; web.allowsBackForwardNavigationGestures = true
        let close = button("Close") { [weak self] in self?.finish(nil) }
        let back = button("Back") { [weak self] in self?.web.goBack() }
        let add = button("Add this to StandBy") { [weak self] in self?.add() }
        let bar = UIStackView(arrangedSubviews: [close, back, UIView(), add])
        for v in [bar, web!] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: safe.topAnchor), bar.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 8),
            bar.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -8), bar.heightAnchor.constraint(equalToConstant: 48),
            web.topAnchor.constraint(equalTo: bar.bottomAnchor), web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        var c = URLComponents(string: "https://m.soundcloud.com/search/sounds")!
        c.queryItems = [URLQueryItem(name: "q", value: words)]
        web.load(URLRequest(url: c.url!))
    }
    private func button(_ title: String, _ run: @escaping () -> Void) -> UIButton {
        let b = UIButton(type: .system, primaryAction: UIAction(title: title) { _ in run() })
        b.tintColor = .orange; b.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        b.widthAnchor.constraint(greaterThanOrEqualToConstant: 64).isActive = true
        return b
    }
    private func add() {
        let parts = web.url?.pathComponents.filter { $0 != "/" } ?? []
        guard let url = web.url, let host = url.host, host == "soundcloud.com" || host.hasSuffix(".soundcloud.com"),
              let first = parts.first, !["search", "discover", "charts", "signin", "you", "stream"].contains(first) else {
            let a = UIAlertController(title: "Open a song first", message: "Tap a song or playlist so its own page opens. Then tap Add.", preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "OK", style: .default)); return present(a, animated: true)
        }
        var c = URLComponents(url: url, resolvingAgainstBaseURL: false); c?.query = nil; c?.fragment = nil
        finish(c?.string)
    }
    private func finish(_ link: String?) {
        web.stopLoading(); web.loadHTMLString("", baseURL: nil)   // stops a song that is playing on the website
        let tell = done; done = nil
        dismiss(animated: true) { tell?(link) }
    }

    // Stay on the website: no jumping to the SoundCloud app or the App Store.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        ["https", "about"].contains(a.request.url?.scheme ?? "") ? .allow : .cancel
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if a.request.url?.scheme == "https" { w.load(a.request) }
        return nil
    }
}
