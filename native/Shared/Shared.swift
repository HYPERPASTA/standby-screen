import ActivityKit
import AppIntents
import Foundation

struct Song: Codable, Hashable { var id: String; var uri: String; var title: String; var artist: String; var album: String; var ms: Double }
struct Line: Codable, Hashable { var t: Double; var text: String }   // t = seconds into the song

/// What the app knows, saved where the widgets can read it.
struct Snapshot: Codable {
    var connected = false
    var song: Song?
    var playing = false
    var startedAt = Date.distantPast      // the moment second 0 of the song was (or would have been) heard
    var lines: [Line] = []
    var songs: [Song] = []
    var page = 0

    func index(at date: Date) -> Int {
        let p = date.timeIntervalSince(startedAt) + 0.25
        return (lines.firstIndex { $0.t > p } ?? lines.count) - 1
    }
    /// The newest line first, then the older ones that are falling away.
    func recent(_ i: Int, _ count: Int) -> [Falling] {
        guard i >= 0, i < lines.count else { return [] }
        return (max(0, i - count + 1)...i).reversed().map { Falling(id: $0, text: lines[$0].text.isEmpty ? "♪" : lines[$0].text) }
    }
}
struct Falling: Codable, Hashable, Identifiable { var id: Int; var text: String }

enum Box {
    static let base = "group.standbyshared"
    static let folder: URL? = {
        for g in granted + [base] { if let u = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: g) { return u } }
        return nil
    }()
    /// The installer adds the Apple team to the group's name. The profile it puts in the app says what the name became.
    private static var granted: [String] {
        guard let u = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"), let d = try? Data(contentsOf: u) else { return [] }
        let text = String(decoding: d, as: UTF8.self)
        guard let key = text.range(of: "application-groups</key>"), let end = text.range(of: "</array>", range: key.upperBound..<text.endIndex) else { return [] }
        return text[key.upperBound..<end.lowerBound].components(separatedBy: "<string>").dropFirst().compactMap { $0.components(separatedBy: "</string>").first }.filter { $0.hasPrefix(base) }
    }
    static func load() -> Snapshot {
        guard let u = folder?.appendingPathComponent("now.json"), let d = try? Data(contentsOf: u), let s = try? JSONDecoder().decode(Snapshot.self, from: d) else { return Snapshot() }
        return s
    }
    static func save(_ s: Snapshot) {
        guard let u = folder?.appendingPathComponent("now.json"), let d = try? JSONEncoder().encode(s) else { return }
        try? d.write(to: u, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}

struct LyricsAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable { var title: String; var artist: String; var playing: Bool; var lines: [Falling] }
}

// Buttons. These run inside the app itself, also when it is in the background.
enum Remote {
    enum Action { case play(String), toggle, next, more }
    nonisolated(unsafe) static var run: (@MainActor (Action) async -> Void)?
}
struct PlaySong: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Play a song"
    static var isDiscoverable = false
    @Parameter(title: "Song") var uri: String
    init() {}
    init(uri: String) { self.uri = uri }
    func perform() async throws -> some IntentResult { await Remote.run?(.play(uri)); return .result() }
}
struct PlayPause: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Play or pause"
    init() {}
    func perform() async throws -> some IntentResult { await Remote.run?(.toggle); return .result() }
}
struct NextSong: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Next song"
    init() {}
    func perform() async throws -> some IntentResult { await Remote.run?(.next); return .result() }
}
struct MoreSongs: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Show more songs"
    static var isDiscoverable = false
    init() {}
    func perform() async throws -> some IntentResult { await Remote.run?(.more); return .result() }
}
