# 🪣 Bucket

**A Light-Weight, Open-Source Video Downloader.**

Paste a link from YouTube, TikTok, Instagram, X, Reddit, Vimeo, Twitch, SoundCloud and 1000+ other sites, pick quality and format, and download.

## Features
- Clean, minimal dark UI with download, quality and settings panels
- Quality: Best / 4K / 1440p / 1080p / 720p / 480p / 360p
- Video: MP4, MKV, WEBM — Audio: MP3, M4A, OPUS, FLAC, WAV
- Playlists, subtitles, embedded cover & metadata, speed limit, browser cookies
- Live preview, progress, speed, ETA, cancel
- FFmpeg bundled (merging/re-muxing); yt-dlp is fetched automatically on first launch and can be updated in Settings

## Run
```
npm install
npm start
```

## Build installer
```
npm run dist
```
Installers appear in `dist/` (NSIS on Windows, DMG on macOS, AppImage on Linux).

## License
MIT. Only download content you have the right to save.
