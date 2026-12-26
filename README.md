# All DeX

**Open-source Android screen-sharing and remote-control prototype.**

All DeX is intended to let a user view and control their own Android device from a Windows, Linux, or macOS computer. The design uses Android MediaProjection, a user-enabled Accessibility Service, WebRTC, and a WebSocket signaling service.

> **Status: early prototype / not production-ready.** This repository contains extracted source excerpts and design notes. It has not been built or tested end-to-end. It is not an installable release.

## Repository layout
- `server/` — Node.js WebSocket signaling prototype.
- `android/` — Android Kotlin/XML source excerpts and integration notes.
- `desktop/` — Electron desktop source excerpts and integration notes.
- `docs/` — architecture, original specification, limitations, and security checklist.

## Consent and safety
- Screen sharing must start only after Android's system MediaProjection confirmation.
- Remote input requires the device owner to manually enable the Accessibility Service in Android Settings.
- A completed app must show a persistent sharing notification and an obvious disconnect control.
- Use only with devices you own or have explicit permission to administer. Never hide the sharing/control state or bypass Android consent prompts.

## Current limitations
- This is not a complete Android Studio or Electron project yet.
- WebRTC signaling, ICE ordering, lifecycle, and session binding need integration and tests.
- The sample signaling server lacks production-grade authentication, TLS termination, rate limiting, strict message validation, and robust session cleanup.
- No TURN deployment, CI builds, signed installers, or APK releases are included.

## Development
See the platform READMEs and `docs/SECURITY-AND-STATUS.md`. For the signaling prototype:

```sh
cd server
npm install
npm start
```

Before network testing, put the service behind TLS and configure clients to use a `wss://` endpoint.

## Contributions
Issues and pull requests are welcome. Include OS/device versions, reproduction steps, and logs with personal data removed. Please report security concerns privately to the repository owner.
