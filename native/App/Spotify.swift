import AuthenticationServices
import CryptoKit
import Foundation
import Security

struct Problem: LocalizedError { var text: String; var status = 0; var errorDescription: String? { text } }

enum Vault {
    private static func query(_ k: String) -> [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "standby", kSecAttrAccount as String: k] }
    static func get(_ k: String) -> String? {
        var q = query(k); q[kSecReturnData as String] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func set(_ k: String, _ v: String?) {
        SecItemDelete(query(k) as CFDictionary)
        guard let v else { return }
        var q = query(k); q[kSecValueData as String] = Data(v.utf8); q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(q as CFDictionary, nil)
    }
}

@MainActor
final class Spotify: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = Spotify()
    static let redirect = "standby-login://callback"
    private var access = "", expires = Date.distantPast, waitUntil = Date.distantPast
    private var refreshing: Task<String, Error>?
    private var session: ASWebAuthenticationSession?
    var connected: Bool { Vault.get("refresh") != nil }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }

    private func random() -> String { b64(Data((0..<48).map { _ in UInt8.random(in: 0...255) })) }
    private func b64(_ d: Data) -> String { d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
    private func form(_ p: [String: String]) -> Data {
        var ok = CharacterSet.alphanumerics; ok.insert(charactersIn: "-._~")
        return Data(p.map { $0 + "=" + ($1.addingPercentEncoding(withAllowedCharacters: ok) ?? "") }.joined(separator: "&").utf8)
    }

    func connect(_ client: String) async throws {
        let verifier = random(), state = random()
        var c = URLComponents(string: "https://accounts.spotify.com/authorize")!
        c.queryItems = ["client_id": client, "response_type": "code", "redirect_uri": Self.redirect, "state": state, "code_challenge_method": "S256",
                        "code_challenge": b64(Data(SHA256.hash(data: Data(verifier.utf8)))),
                        "scope": "user-read-playback-state user-modify-playback-state user-library-read playlist-read-private playlist-read-collaborative user-read-recently-played"]
            .map { URLQueryItem(name: $0.key, value: $0.value) }
        let back: URL = try await withCheckedThrowingContinuation { done in
            let s = ASWebAuthenticationSession(url: c.url!, callbackURLScheme: "standby-login") { url, error in
                if let url { done.resume(returning: url) } else { done.resume(throwing: error ?? Problem(text: "Spotify was not connected.")) }
            }
            s.presentationContextProvider = self
            session = s
            if !s.start() { done.resume(throwing: Problem(text: "The Spotify page could not open.")) }
        }
        session = nil
        let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard items.first(where: { $0.name == "state" })?.value == state, let code = items.first(where: { $0.name == "code" })?.value else { throw Problem(text: "Spotify was not connected.") }
        Vault.set("client", client)
        _ = try await fetchToken(["grant_type": "authorization_code", "code": code, "redirect_uri": Self.redirect, "code_verifier": verifier])
    }
    func disconnect() { Vault.set("refresh", nil); access = ""; expires = .distantPast }

    private func fetchToken(_ p: [String: String]) async throws -> String {
        var r = URLRequest(url: URL(string: "https://accounts.spotify.com/api/token")!); r.httpMethod = "POST"
        r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        r.httpBody = form(p.merging(["client_id": Vault.get("client") ?? ""]) { a, _ in a })
        let (d, res) = try await URLSession.shared.data(for: r)
        let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] ?? [:]
        guard (res as? HTTPURLResponse)?.statusCode == 200, let t = j["access_token"] as? String else {
            if j["error"] as? String == "invalid_grant", p["grant_type"] == "refresh_token" { disconnect() }
            throw Problem(text: j["error_description"] as? String ?? "Spotify sign-in failed.")
        }
        access = t; expires = Date().addingTimeInterval((j["expires_in"] as? Double ?? 3600) - 60)
        if let n = j["refresh_token"] as? String { Vault.set("refresh", n) }
        return t
    }
    /// One place hands out the key, so the screen and the widgets never fight over it.
    func token(fresh: Bool = false) async throws -> String {
        if !fresh, Date() < expires { return access }
        if let t = refreshing { return try await t.value }
        guard let old = Vault.get("refresh") else { throw Problem(text: "Spotify is not connected.") }
        let t = Task { try await fetchToken(["grant_type": "refresh_token", "refresh_token": old]) }
        refreshing = t; defer { refreshing = nil }
        return try await t.value
    }

    @discardableResult
    func call(_ path: String, _ method: String = "GET", _ body: [String: Any]? = nil, retried: Bool = false) async throws -> [String: Any] {
        guard Date() > waitUntil else { throw Problem(text: "Spotify asked for a short pause.", status: 429) }
        var r = URLRequest(url: URL(string: "https://api.spotify.com/v1" + path)!); r.httpMethod = method; r.timeoutInterval = 12
        r.setValue("Bearer " + (try await token(fresh: retried)), forHTTPHeaderField: "Authorization")
        if let body { r.httpBody = try JSONSerialization.data(withJSONObject: body); r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let (d, res) = try await URLSession.shared.data(for: r)
        let http = res as? HTTPURLResponse, code = http?.statusCode ?? 0
        if code == 401, !retried { return try await call(path, method, body, retried: true) }
        if code == 429 { waitUntil = Date().addingTimeInterval(Double(http?.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 10) }
        let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] ?? [:]
        guard (200..<300).contains(code) else { throw Problem(text: (j["error"] as? [String: Any])?["message"] as? String ?? "Spotify error \(code)", status: code) }
        return j
    }

    static func song(_ any: Any?) -> Song? {
        guard let t = any as? [String: Any], let uri = t["uri"] as? String, let title = t["name"] as? String, t["type"] as? String != "episode" else { return nil }
        return Song(id: t["id"] as? String ?? uri, uri: uri, title: title, artist: ((t["artists"] as? [[String: Any]])?.first?["name"] as? String) ?? "",
                    album: ((t["album"] as? [String: Any])?["name"] as? String) ?? "", ms: t["duration_ms"] as? Double ?? 0)
    }
    func liked() async throws -> [Song] { ((try await call("/me/tracks?limit=30"))["items"] as? [[String: Any]] ?? []).compactMap { Self.song($0["track"] ?? $0["item"]) } }
    func play(_ uris: [String]) async throws {
        do { try await call("/me/player/play", "PUT", ["uris": uris]) }
        catch let e as Problem where e.status == 404 {
            let all = ((try await call("/me/player/devices"))["devices"] as? [[String: Any]] ?? []).filter { $0["id"] is String && $0["is_restricted"] as? Bool != true }
            guard let d = all.first(where: { $0["type"] as? String == "Smartphone" }) ?? all.first, let id = d["id"] as? String else { throw Problem(text: "Open the Spotify app once first.", status: 404) }
            try await call("/me/player/play?device_id=" + id, "PUT", ["uris": uris])
        }
    }
}

enum Lyrics {
    private static func get(_ path: String, _ q: [String: String]) async throws -> Any? {
        var c = URLComponents(string: "https://lrclib.net/api/" + path)!
        c.queryItems = q.map { URLQueryItem(name: $0.key, value: $0.value) }
        c.percentEncodedQuery = c.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        var r = URLRequest(url: c.url!); r.setValue("StandBy-Screen v1.0", forHTTPHeaderField: "User-Agent"); r.timeoutInterval = 15
        let (d, res) = try await URLSession.shared.data(for: r)
        let code = (res as? HTTPURLResponse)?.statusCode ?? 0
        if code == 404 { return nil }
        guard code == 200 else { throw Problem(text: "lyrics", status: code) }
        return try JSONSerialization.jsonObject(with: d)
    }
    static func find(_ s: Song) async throws -> [Line] {
        let secs = (s.ms / 1000).rounded()
        if let j = try await get("get", ["track_name": s.title, "artist_name": s.artist, "album_name": s.album, "duration": String(Int(secs))]) as? [String: Any],
           let l = j["syncedLyrics"] as? String { return parse(l) }
        let all = try await get("search", ["track_name": s.title, "artist_name": s.artist]) as? [[String: Any]] ?? []
        let best = all.filter { $0["syncedLyrics"] is String && abs(($0["duration"] as? Double ?? 0) - secs) <= 3 }.min { abs(($0["duration"] as? Double ?? 0) - secs) < abs(($1["duration"] as? Double ?? 0) - secs) }
        return (best?["syncedLyrics"] as? String).map(parse) ?? []
    }
    static func parse(_ text: String) -> [Line] {
        text.split(separator: "\n").flatMap { row -> [Line] in
            let words = String(row).replacing(#/\[[^\]]*\]/#, with: "").trimmingCharacters(in: .whitespacesAndNewlines)
            return row.matches(of: #/\[(\d+):(\d+(?:\.\d+)?)\]/#).map { Line(t: (Double($0.1) ?? 0) * 60 + (Double($0.2) ?? 0), text: words) }
        }.sorted { $0.t < $1.t }
    }
}
