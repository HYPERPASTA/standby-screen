# StandBy

A bedside screen for the iPhone: a big clock, sideways app icons, and Spotify lyrics that slide in from the side and fall down.

![Falling lyrics](docs/lyrics.png)

| Clock | Icons |
|---|---|
| ![Clock](docs/clock.png) | ![Sideways icons](docs/icons.png) |

> **Status:** early. The web version works. The iPhone app is written but has not been tested on a phone yet.

## What it does

- **Clock** in two styles. It turns dim red at night and moves a little every minute, so it cannot burn into the screen.
- **Icons**: flick up for pages of sideways icons, like on an iPad. You can add your own apps.
- **Spotify**: browse your playlists, search, and play a song.
- **Lyrics**: timed lyrics open by themselves when a song starts.
- **StandBy widgets** (iPhone app only): "Falling lyrics" and "Pick a song" for Apple's own StandBy screen.

## SoundCloud

Works without an account or key. Tap SoundCloud on the home screen, search, open a song or playlist and tap **Add this to StandBy**. You can also paste a link into the search field. Songs play in SoundCloud's own player, with timed lyrics from lrclib.net when the song is found there. Some big-label songs are only a 30-second preview or are blocked by SoundCloud. The StandBy widgets follow Spotify only.

## What you need

- An iPhone with iOS 17 or newer. The web version needs iOS 18.4 or newer to keep the screen on.
- Spotify Premium, and your own free Client ID from the [Spotify developer dashboard](https://developer.spotify.com/dashboard).

Without Spotify you can still try it with three silent sample songs.

## Try it on a computer

You need [Node.js](https://nodejs.org).

```
node server.mjs
```

Then open http://127.0.0.1:8792.

## Build the iPhone app

GitHub builds it on every change to `main`. Open **Actions**, pick the newest finished run and download **StandBy**. The file inside is not signed for your phone, so install it with a sideloading tool and your own Apple account. With a free account it has to be installed again every 7 days.

On a Mac, install [XcodeGen](https://github.com/yonaskolb/XcodeGen), run `xcodegen generate` in the `native` folder and open the project in Xcode.

## Connect Spotify

1. Create an app in the Spotify dashboard and tick **Web API**.
2. Add the Redirect URI that StandBy shows in its Settings.
3. Paste the app's Client ID into StandBy and tap **Connect Spotify**. The Client Secret is not needed.

## Privacy

This project has no server and no tracking of its own. SoundCloud's player and website load from SoundCloud, under its privacy policy. Your Spotify sign-in stays on your phone. To find lyrics, the song's title, artist, album and length are sent to [LRCLIB](https://lrclib.net). If it has nothing, the title and artist are sent to [Lyrics.ovh](https://lyricsovh.docs.apiary.io). Lyrics without times are spread over the song by guess, and the screen says so.

## Good to know

- An app cannot replace Apple's StandBy. The widgets appear inside it, and the full version opens like any other app.
- Not every song has timed lyrics.
- This project is not connected to Apple or Spotify. It was made with the help of Claude.

## Licence

[MIT](LICENSE)
