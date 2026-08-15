# Quick User Switch

A small GNOME Shell extension that adds a top-bar menu listing logged-in users
on the current seat, with one click switching between them.

Display-manager agnostic — works under GDM, SDDM, and LightDM. Switching to an
already-online session calls `Activate` on the logind session (instant VT
switch, no re-login). "Other user…" brings up a greeter: GDM's
`LocalDisplayFactory.CreateTransientDisplay` when available, otherwise the
freedesktop `org.freedesktop.DisplayManager.Seat.SwitchToGreeter`.

All of this goes over D-Bus directly — no subprocesses. Earlier versions shelled
out to `loginctl list-sessions -o json`, but that output is not stable across
systemd releases: systemd 255 spells the flag `-o json` and includes a `state`
field, while 259 renamed it to `--json=short`, silently ignores `-o json`, and
dropped `state` altogether. The logind D-Bus interface is identical on both.

## Requirements

- GNOME Shell 45–50
- systemd-logind (standard on modern Linux)
- For "Other user…": GDM, or any display manager implementing
  `org.freedesktop.DisplayManager.Seat` (SDDM, LightDM)

## Install (from source)

    just install
    gnome-extensions enable quick-user-switch@cwbudde.github.io

On Wayland you must log out and back in for a freshly installed extension to
load. On X11, `Alt+F2` → `r` reloads the shell in place.

## Pack a release zip

    just pack

Produces `quick-user-switch@cwbudde.github.io.shell-extension.zip` suitable for
upload to <https://extensions.gnome.org>.

## Settings

- **Show inactive logged-in users** (default: on) — when off, only sessions in
  state `active` or `online` are shown.

## Files

| File | Purpose |
|------|---------|
| `extension.js` | Top-bar indicator, menu population, switching logic |
| `prefs.js` | Settings UI (Adw.PreferencesPage) |
| `metadata.json` | Extension manifest |
| `Justfile` | Development, install, and release tasks |
| `schemas/*.xml` | GSettings schema |
| `stylesheet.css` | Menu styling |

## License

MIT — see `LICENSE`.
