# Quick User Switch

A small GNOME Shell extension that adds a top-bar menu listing logged-in users
on the current seat, with one click switching between them.

Display-manager agnostic — works under SDDM, GDM, and LightDM. Switching to an
already-online session uses `loginctl activate` (instant VT switch, no
re-login). Switching to a user without an active session, or selecting "Other
user…", asks the display manager to bring up a greeter via the standard
freedesktop `org.freedesktop.DisplayManager` D-Bus interface.

## Requirements

- GNOME Shell 45, 46, or 47
- `loginctl` (systemd; standard on modern Linux)
- `dbus-send` (standard)
- A display manager that implements `org.freedesktop.DisplayManager.Seat`
  (SDDM, GDM, LightDM all do)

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
