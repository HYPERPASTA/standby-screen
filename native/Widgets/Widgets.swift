import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

let warm = Color(red: 1, green: 0.70, blue: 0.36)

struct Entry: TimelineEntry { var date: Date; var snap: Snapshot; var index = -1 }

struct Provider: TimelineProvider {
    static let sample: Entry = {
        var s = Snapshot(); s.connected = true; s.playing = true
        s.lines = ["The city hums below my window", "One small lamp is still awake", "I turned the phone upon its side"].enumerated().map { Line(t: Double($0.offset), text: $0.element) }
        s.songs = [("Desk Light", "Try-out"), ("Low Tide", "Try-out"), ("Last Train North", "Try-out")].map { Song(id: $0.0, uri: $0.0, title: $0.0, artist: $0.1, album: "", ms: 0) }
        s.song = s.songs[0]
        return Entry(date: .now, snap: s, index: 2)
    }()
    func placeholder(in: Context) -> Entry { Self.sample }
    func getSnapshot(in c: Context, completion: @escaping (Entry) -> Void) { let s = Box.load(); completion(c.isPreview ? Self.sample : Entry(date: .now, snap: s, index: s.index(at: .now))) }
    func getTimeline(in: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let s = Box.load(), now = Date(), i = s.index(at: now)
        var out = [Entry(date: now, snap: s, index: i)]
        // Every lyric line is planned ahead, so iOS can turn them over by itself.
        if s.playing, i + 1 < s.lines.count { for k in (i + 1)..<s.lines.count { out.append(Entry(date: s.startedAt.addingTimeInterval(s.lines[k].t - 0.25), snap: s, index: k)) } }
        completion(Timeline(entries: out, policy: .never))   // the app asks for a new plan when the song changes
    }
}

/// The newest line comes in from the side at the top and pushes the older ones down.
struct Fall: View {
    var lines: [Falling]; var size: CGFloat
    var body: some View {
        VStack(alignment: .leading, spacing: size * 0.28) {
            ForEach(Array(lines.enumerated()), id: \.element.id) { n, line in
                Text(line.text).font(.system(size: n == 0 ? size : size * (n == 1 ? 0.7 : 0.58), weight: .bold, design: .rounded))
                    .opacity([1, 0.5, 0.3, 0.16][min(n, 3)]).minimumScaleFactor(0.6).lineLimit(n == 0 ? 4 : 2).layoutPriority(Double(3 - n))
                    .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .opacity))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).clipped()
    }
}

struct LyricsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "lyrics", provider: Provider()) { e in
            Group {
                if !e.snap.connected { Text("Open StandBy once and connect Spotify.") }
                else if e.snap.song == nil { Text("Pick a song.") }
                else if e.snap.lines.isEmpty || e.index < 0 { VStack(alignment: .leading) { Text(e.snap.song!.title).font(.system(.title3, design: .rounded).bold()); Text(e.snap.song!.artist).opacity(0.7) } }
                else { Fall(lines: e.snap.recent(e.index, 3), size: 19) }
            }
            .font(.system(.headline, design: .rounded)).foregroundStyle(warm)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .containerBackground(.black, for: .widget)
        }
        .configurationDisplayName("Falling lyrics").description("The words of the song Spotify is playing.").supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct SongsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "songs", provider: Provider()) { e in
            let from = min(e.snap.page * 3, max(0, e.snap.songs.count - 1)), songs = e.snap.songs.dropFirst(from).prefix(3)
            VStack(alignment: .leading, spacing: 5) {
                if songs.isEmpty { Text(e.snap.connected ? "No liked songs yet." : "Open StandBy once and connect Spotify.").font(.headline) }
                ForEach(Array(songs), id: \.uri) { s in
                    Button(intent: PlaySong(uri: s.uri)) {
                        VStack(alignment: .leading, spacing: 0) {
                            Text(s.title).font(.system(size: 14, weight: .bold, design: .rounded)).foregroundStyle(s.uri == e.snap.song?.uri ? warm : .white)
                            Text(s.artist).font(.system(size: 11, design: .rounded)).foregroundStyle(.secondary)
                        }.lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                    }.frame(maxHeight: .infinity)
                }
                HStack {
                    Button(intent: PlayPause()) { Image(systemName: e.snap.playing ? "pause.fill" : "play.fill").frame(maxWidth: .infinity) }
                    Button(intent: NextSong()) { Image(systemName: "forward.end.fill").frame(maxWidth: .infinity) }
                    Button(intent: MoreSongs()) { Image(systemName: "chevron.down").frame(maxWidth: .infinity) }
                }.font(.system(size: 17)).foregroundStyle(warm).frame(height: 24)
            }
            .buttonStyle(.plain).containerBackground(.black, for: .widget)
        }
        .configurationDisplayName("Pick a song").description("Your liked songs, one tap to play.").supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct LyricsActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LyricsAttributes.self) { c in
            Group {
                if c.state.lines.isEmpty { VStack(alignment: .leading) { Text(c.state.title).font(.system(.title2, design: .rounded).bold()); Text(c.state.artist).opacity(0.7) }.frame(maxWidth: .infinity, alignment: .leading) }
                else { Fall(lines: c.state.lines, size: 23) }
            }.padding(16).frame(height: 158).foregroundStyle(.white).activityBackgroundTint(.black)
        } dynamicIsland: { c in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) { Fall(lines: Array(c.state.lines.prefix(2)), size: 18).frame(height: 78) }
            } compactLeading: { Image(systemName: "music.note").foregroundStyle(warm) }
              compactTrailing: { Text(c.state.title).lineLimit(1).frame(maxWidth: 60) }
              minimal: { Image(systemName: "music.note").foregroundStyle(warm) }
        }
    }
}

@main
struct StandByWidgets: WidgetBundle { var body: some Widget { LyricsWidget(); SongsWidget(); LyricsActivity() } }
