# Desktop client (Electron prototype excerpts)

The desktop app is intended to run on Windows, Linux, and macOS using Electron. These files are extracted from the initial notes and are **not yet a complete, secure Electron application**.

The initial Electron snippet enables `nodeIntegration` and disables `contextIsolation`; that is unsafe for a renderer that may display remote/untrusted content. A production implementation must use a preload bridge, context isolation, strict IPC validation, and a restrictive Content Security Policy. WebRTC ICE ordering and lifecycle corrections also remain to be integrated.
