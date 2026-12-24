# MediaLab AI Studio 1.0.5

Windows x64 source package with a direct per-user Premiere CEP installer. Close Premiere, extract to a persistent writable folder and run 1-Install-MediaLab-Premiere.bat. It enables CEP debug mode for the current user, keeps an existing panel backup under %APPDATA%\MediaLab-Premiere-AI and installs missing tools. Use 4-Check-Setup.bat for diagnostics and 3-Repair-FFmpeg.bat for encoder repair. First use of a local speech model needs internet access. Cloud services need your own keys.

Open Preview.html for the interactive design gallery. Use Ctrl+K inside the extension to find a tool. In Highlights, set the caption and heading tracks, duration, positioning and style modes independently. The defaults are V2 and V3. Load a voice recording and script, proofread, then review or insert. Use a Markdown heading or a Word Heading style for a section, and double asterisks for a phrase. A plain multiword SRT cue only provides estimated internal word times. Keep its .words.json companion for reloading word timing.

See START-HERE-AR.md for the workflow in Arabic and TESTS-AR.md for verification scope. This archive installs the panel and contains desktop source. It does not publish a GitHub release or replace an existing desktop executable.

## Development

Install Node, FFmpeg and ffprobe. Run npm ci in mcp-server. For the test harness run npm install and npm test in tests. On Linux the Chromium tests use @sparticuz/chromium by default. Set CHROME to an existing Chromium binary for a different installation. ML_PREVIOUS can point at a clean 1.0.4 extension folder for the migration test. The default fixture reproduces the legacy version mismatch.

For a local desktop build run npm install and npm run dist at the project root on Windows after installing the MCP dependencies. Review the configured GitHub repository before enabling release automation. The included workflow publishes on pushes to main or master or manual dispatch. Keep personal API keys out of source control. Each bundled typeface includes its license in extension/client/fonts.
