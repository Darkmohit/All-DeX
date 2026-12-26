# Android client (prototype excerpts)

The Kotlin and XML files here are extracted from the original design notes. This is **not a complete Android Studio project**: imports, Gradle configuration, resources, lifecycle wiring, and later review fixes still need integration.

## User consent
- Request Android MediaProjection approval for every screen-sharing session.
- The user must manually enable the Accessibility Service in Android Settings before remote input works.
- Keep the foreground notification visible and provide a clear stop/disconnect action.

## Source status
- Manifest and accessibility config are initial excerpts.
- Kotlin files are early source excerpts, not validated build files.
- Read `../docs/SECURITY-AND-STATUS.md` before building. Pairing sockets and SDP/ICE handling need corrections and tests.
