# Security and implementation status

This repository is a source separation of an early prototype, not a verified application. The original design notes explicitly state that the code has not been run or tested.

## Known functional gaps recorded in the source notes
- Initial Android pairing UI and capture service create separate signaling sockets, so the displayed pairing code may not belong to the streaming session.
- Initial phone SDP handling requests an answer before the remote offer has been applied.
- ICE candidates can arrive before the remote description; both sides need candidate queues.
- Initial renderer event handling is incomplete for connection lifecycle and USB mode.
- Multi-touch gesture dispatch needs serialization/continuation handling to avoid Android rejecting overlapping gestures.
- USB mode needs careful lifecycle handling and explicit local-only transport assumptions.
- No TURN server configuration is supplied; direct ICE connectivity is not guaranteed.
- No end-to-end build, test suite, CI pipeline, signed installers, or APK is present.

## Security work required before public deployment
1. Put signaling behind TLS and accept only `wss://` from remote networks.
2. Add per-IP and per-session rate limits; use strict message schemas and payload-size limits.
3. Bind a pairing session to exactly one phone and one laptop; reject role changes and duplicate joins.
4. Expire paired sessions and clean up timers/sockets on disconnect.
5. Require an explicit phone-side approval before accepting remote control, and display a persistent sharing indicator.
6. Validate every remote action, coordinate, duration, message type, and session state.
7. For Electron, disable Node integration in renderer processes, enable context isolation, use a narrow preload API, validate IPC, and add a restrictive Content Security Policy.
8. Never store pairing codes or credentials in logs. Do not log screen contents or control payloads.
9. Test only on devices/accounts the operator owns or has explicit permission to administer.

## Android platform boundaries
MediaProjection requires Android system confirmation. Accessibility control requires the user to enable the service manually. These are intentional consent boundaries and must not be bypassed or hidden.

## Review notes
The original text contains a section titled “Code review fixes” with proposed fixes for several defects. Those snippets have not been independently verified or integrated into the extracted files. Treat them as review guidance, not as a passing test report.
