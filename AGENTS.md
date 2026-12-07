# Testing & Release Workflow — Water Business Manager

## Three-Level Testing Strategy
1. **Development testing:** Use `start-desktop.bat`.
2. **Packaged application testing:** Build the `win-unpacked` Electron application and test `release/win-unpacked/Water Business Manager.exe`.
3. **Installer testing:** Build the NSIS `Setup.exe` **only** when explicitly requested for final installation or release verification.

## Mandatory Checks per Implementation Task
- Run TypeScript checks.
- Run relevant automated tests.
- Test the development desktop (`start-desktop.bat`).
- Build and test `win-unpacked` whenever production Electron behavior, frontend assets, preload, embedded server, database paths, or packaged functionality could be affected.
- Preserve development/production parity.
- **Do not** build NSIS after every change.

## Client-Ready Verification & Release Guardrails
- When final client-ready verification is requested: build NSIS, install it on Windows, and test the actual installed application.
- **Never** publish a GitHub release, push tags, or change the application version without explicit user authorization.