# OMS Calendar Windows

Electron desktop shell for the existing OMS Calendar companion. The app and calendar, business To do and personal To do widgets share the same persistent Chromium partition. Authentication and all data operations use the existing OMS authorization and RPCs. No new backend tables, service credentials, or guest-message actions are introduced.

## Use

Install the x64 executable on Intel/AMD Windows 10/11, or arm64 on ARM Windows. Sign in with the existing OMS account. Choose **위젯 → 달력 위젯 표시 / 사업 To do 위젯 표시 / 개인 To do 위젯 표시**. Drag the widget header and resize its edges; ⌖ toggles always-on-top. Close the main window to keep widgets running. Exit fully from the tray menu. Autostart is opt-in.

The widgets are independent desktop windows, not Windows 11 Widgets Board providers. They refresh every minute, on focus/resume, and after a successful To do completion. Existing data remains visible on temporary connection errors; a restart requires online session verification. Logout clears every widget immediately, including when an earlier request completes later. Photo-required tasks open the existing app editor rather than bypassing attachment requirements.

## Development

Node 24: `npm ci`, `npm run icons`, `npm run native`, `npm test`, `npm run test:desktop`, `npm start`.
The desktop smoke suite launches the real Electron app against an isolated local fixture with synthetic accounts. It never calls production APIs. It needs a desktop session (or Xvfb on Linux); Windows CI tests real Windows windows. The small loopback test-origin override only works in an unpackaged development process.

`npm run dist:win` produces NSIS per-user installers for x64 and arm64. The Windows workflow runs the smoke tests first, records SHA-256 hashes and publishes immutable versioned GitHub Release assets after merge to main. Increment the version for another release; do not replace an existing release silently. Windows code signing is not configured. Builds are unsigned and may show a SmartScreen/unknown-publisher notice.

## Security and limits

Remote contents have nodeIntegration off, sandbox and contextIsolation on. IPC verifies the top frame and exact trusted origin. Deep links accept only specific pages and bounded fields. New windows, external protocols, webviews, automatic downloads and browser permission requests are restricted. Tokens remain in the existing browser session storage; native window preferences contain only geometry and UI settings. No tokens or private calendar data are written to the window-state JSON.

Native Windows reminders and Win+W board providers are not part of v1.0.0. Website changes are loaded normally; native updates require a new installer. The setup preserves app data on upgrades and uninstall, matching a regular desktop application.

## Desktop persistence (1.1.0)

Business and personal To do use separate windows and preference keys; the existing `todo` native window state is reused for the business widget. The original unscoped web widget remains compatible with 1.0.0.

The default ▣ desktop mode uses a small .NET Framework Win32 helper. It listens for foreground/minimize events and maintains opted-in OMS windows above the desktop and below ordinary applications, including after Win+D. It does not intercept shortcuts, inject into Explorer, change window parents/DPI awareness, or touch another application’s windows. It validates each HWND belongs to its parent OMS process, exits when that process or its input pipe closes, and has a timer fallback for shell changes. Normal floating mode and always-on-top remain available.

The helper is compiled on Windows and packaged as an extra resource. The test-only DesktopProbe is never packaged: it sends the actual Win+D key combination and checks hit-tested visibility for both widgets while the main app is covered. Windows shell behavior can vary with third-party shell replacements; desktop mode requires the standard Explorer desktop.
