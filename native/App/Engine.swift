import ActivityKit
import AVFoundation
import UIKit
import WidgetKit

/// Follows what Spotify plays and keeps the StandBy widgets and the full-screen lyrics up to date.
@MainActor
final class Engine {
    static let shared = Engine()
    private(set) var now = Box.load()
    private var activity: Activity<LyricsAttributes>?
    private var shown = -99, started = false, songsAt = Date.distantPast
    private var silence: AVAudioPlayer?

    func start() {
        guard !started else { return }; started = true
        UIDevice.current.isBatteryMonitoringEnabled = true
        for old in Activity<LyricsAttributes>.activities { Task { await old.end(nil, dismissalPolicy: .immediate) } }
        Task { while true { await refresh(); try? await Task.sleep(for: .seconds(now.playing ? 4 : 7)) } }
        Task { while true { await tick(); try? await Task.sleep(for: .milliseconds(300)) } }
    }

    func act(_ a: Remote.Action) async {
        start()
        do {
            switch a {
            case .play(let uri):
                let all = now.songs.map(\.uri), i = all.firstIndex(of: uri) ?? 0
                try await Spotify.shared.play(all.isEmpty ? [uri] : Array(all[i...]))
            case .toggle: try await Spotify.shared.call("/me/player/" + (now.playing ? "pause" : "play"), "PUT")
            case .next: try await Spotify.shared.call("/me/player/next", "POST")
            case .more:
                now.page = (now.page + 1) * 3 < now.songs.count ? now.page + 1 : 0
                publish(); return
            }
            try? await Task.sleep(for: .milliseconds(700))
            await refresh()
        } catch { print("StandBy:", error.localizedDescription) }
    }

    func refresh() async {
        keepAwake()
        let s = Spotify.shared
        guard s.connected else { if now.connected { now = Snapshot(); publish() }; return }
        if !now.connected { now.connected = true; publish() }
        if Date().timeIntervalSince(songsAt) > 900, let list = try? await s.liked() { songsAt = Date(); if list != now.songs { now.songs = list; now.page = 0; publish() } }
        let asked = Date()
        guard let j = try? await s.call("/me/player") else { return }
        let song = Spotify.song(j["item"]), playing = song != nil && j["is_playing"] as? Bool == true
        let heard = Date().addingTimeInterval(-Date().timeIntervalSince(asked) / 2 - (j["progress_ms"] as? Double ?? 0) / 1000)
        let changed = song?.id != now.song?.id
        guard changed || playing != now.playing || (playing && abs(heard.timeIntervalSince(now.startedAt)) > 1) else { return }
        now.song = song; now.playing = playing; now.startedAt = heard
        if changed { now.lines = []; shown = -99 }
        publish()
        if changed, let song {
            for wait in [0, 20, 60] {   // try again later when the lyrics service is busy
                if wait > 0 { try? await Task.sleep(for: .seconds(1)) }
                if let found = try? await Lyrics.find(song) { if now.song?.id == song.id { now.lines = found; publish() }; break }
            }
        }
    }
    private func publish() { Box.save(now); WidgetCenter.shared.reloadAllTimelines(); shown = -99 }

    /// Drops the next line into the full-screen lyrics.
    private func tick() async {
        guard let song = now.song, now.playing else {
            if let a = activity, !now.playing, Date().timeIntervalSince(now.startedAt) > 0, now.song == nil { activity = nil; await a.end(nil, dismissalPolicy: .immediate) }
            return
        }
        let i = now.index(at: Date()); guard i != shown else { return }; shown = i
        let state = LyricsAttributes.ContentState(title: song.title, artist: song.artist, playing: true, lines: now.recent(i, 4))
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(120))
        if let a = activity, a.activityState == .active { await a.update(content) }
        else if UIApplication.shared.applicationState == .active, ActivityAuthorizationInfo().areActivitiesEnabled {
            activity = try? Activity.request(attributes: LyricsAttributes(), content: content)
        }
    }

    /// iOS pauses apps it cannot hear. A silent sound keeps this one going while the phone charges or music plays.
    private func keepAwake() {
        let charging = [.charging, .full].contains(UIDevice.current.batteryState)
        guard Spotify.shared.connected, charging || now.playing else { silence?.stop(); return }
        if silence == nil { silence = try? AVAudioPlayer(data: Self.quiet()); silence?.numberOfLoops = -1 }
        guard silence?.isPlaying != true else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        silence?.play()
    }
    private static func quiet() -> Data {
        let n = 8000; var d = Data()
        func u32(_ v: Int) { withUnsafeBytes(of: UInt32(v).littleEndian) { d.append(contentsOf: $0) } }
        func u16(_ v: Int) { withUnsafeBytes(of: UInt16(v).littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); u32(36 + n); d.append(contentsOf: Array("WAVEfmt ".utf8)); u32(16); u16(1); u16(1); u32(8000); u32(8000); u16(1); u16(8)
        d.append(contentsOf: Array("data".utf8)); u32(n); d.append(Data(repeating: 128, count: n))
        return d
    }
}
