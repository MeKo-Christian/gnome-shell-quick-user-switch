import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    Extension,
    gettext as _,
} from 'resource:///org/gnome/shell/extensions/extension.js';

const DM_BUS_NAME   = 'org.freedesktop.DisplayManager';
const DM_OBJ_PATH   = '/org/freedesktop/DisplayManager/Seat0';
const DM_IFACE      = 'org.freedesktop.DisplayManager.Seat';

// Run a subprocess and return its stdout as a string. Rejects on non-zero exit.
function runAsync(argv) {
    return new Promise((resolve, reject) => {
        let proc;
        try {
            proc = new Gio.Subprocess({
                argv,
                flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
            });
            proc.init(null);
        } catch (e) {
            reject(e);
            return;
        }
        proc.communicate_utf8_async(null, null, (p, res) => {
            try {
                const [, stdout, stderr] = p.communicate_utf8_finish(res);
                if (!p.get_successful())
                    reject(new Error(stderr || `exit ${p.get_exit_status()}`));
                else
                    resolve(stdout);
            } catch (e) {
                reject(e);
            }
        });
    });
}

// Fire-and-forget version: we don't care about the result, but we do log failures.
function spawnAsync(argv) {
    runAsync(argv).catch(err => logError(err, `quick-user-switch: ${argv.join(' ')}`));
}

// Query loginctl for sessions on seat0. Returns array of {id, uid, user, tty, state}.
async function listSessions() {
    // -o json emits {"session":..., "uid":..., "user":..., "seat":..., "tty":..., "state":...}
    const stdout = await runAsync(['loginctl', 'list-sessions', '-o', 'json']);
    let parsed;
    try {
        parsed = JSON.parse(stdout);
    } catch {
        return [];
    }
    return parsed
        .filter(s => s.seat === 'seat0' && s.user)
        .map(s => ({
            id:    String(s.session),
            uid:   s.uid,
            user:  s.user,
            tty:   s.tty || '',
            state: s.state || '',
        }));
}

// Activate an existing session via logind (instant VT switch).
function activateSession(sessionId) {
    spawnAsync(['loginctl', 'activate', sessionId]);
}

// Ask the display manager (any spec-compliant DM) to switch to a user.
// Empty session string lets the DM pick the user's last/default session.
function dmSwitchToUser(userName) {
    spawnAsync([
        'dbus-send', '--system', '--dest=' + DM_BUS_NAME, DM_OBJ_PATH,
        DM_IFACE + '.SwitchToUser',
        'string:' + userName,
        'string:',
    ]);
}

// Ask the display manager to drop to the greeter on this seat.
function dmSwitchToGreeter() {
    spawnAsync([
        'dbus-send', '--system', '--dest=' + DM_BUS_NAME, DM_OBJ_PATH,
        DM_IFACE + '.SwitchToGreeter',
    ]);
}

function lockScreen() {
    spawnAsync([
        'dbus-send', '--session', '--dest=org.gnome.ScreenSaver',
        '/org/gnome/ScreenSaver', 'org.gnome.ScreenSaver.Lock',
    ]);
}

const QuickUserSwitchIndicator = GObject.registerClass(
class QuickUserSwitchIndicator extends PanelMenu.Button {
    _init(settings) {
        super._init(0.0, 'Quick User Switch');

        this._settings = settings;
        this._currentUser = GLib.get_user_name();

        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        box.add_child(new St.Icon({
            icon_name: 'system-users-symbolic',
            style_class: 'system-status-icon',
        }));
        this.add_child(box);

        this._populating = false;
        this._openId = this.menu.connect('open-state-changed', (_m, open) => {
            if (open && !this._populating)
                this._refreshMenu().catch(e => logError(e, 'quick-user-switch: refresh'));
        });

        this._buildPlaceholder();
    }

    _buildPlaceholder() {
        this.menu.removeAll();
        const item = new PopupMenu.PopupMenuItem(_('Loading…'));
        item.setSensitive(false);
        this.menu.addMenuItem(item);
        this._appendStaticActions();
    }

    _appendStaticActions() {
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const greeter = new PopupMenu.PopupMenuItem(_('Other user… (greeter)'));
        greeter.connect('activate', () => dmSwitchToGreeter());
        this.menu.addMenuItem(greeter);

        const lock = new PopupMenu.PopupMenuItem(_('Lock screen'));
        lock.connect('activate', () => lockScreen());
        this.menu.addMenuItem(lock);
    }

    async _refreshMenu() {
        this._populating = true;
        try {
            const sessions = await listSessions();
            const showInactive = this._settings.get_boolean('show-inactive');

            const seen = new Set();
            const others = [];
            for (const s of sessions) {
                if (s.user === this._currentUser) continue;
                if (seen.has(s.user)) continue;
                if (!showInactive && s.state !== 'active' && s.state !== 'online')
                    continue;
                seen.add(s.user);
                others.push(s);
            }

            this.menu.removeAll();

            if (others.length === 0) {
                const item = new PopupMenu.PopupMenuItem(_('No other users logged in'));
                item.setSensitive(false);
                this.menu.addMenuItem(item);
            } else {
                for (const s of others)
                    this.menu.addMenuItem(this._buildUserItem(s));
            }

            this._appendStaticActions();
        } finally {
            this._populating = false;
        }
    }

    _buildUserItem(session) {
        const item = new PopupMenu.PopupBaseMenuItem();

        const dot = new St.Label({
            text: session.state === 'active' ? '●' : '○',
            style_class: 'qus-state-dot',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const label = new St.Label({
            text: session.user,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const meta = new St.Label({
            text: `${session.state}, ${session.tty}`,
            style_class: 'qus-meta',
            y_align: Clutter.ActorAlign.CENTER,
        });

        item.add_child(dot);
        item.add_child(label);
        item.add_child(meta);

        item.connect('activate', () => {
            // If logind has the session, activate it directly — instant VT switch.
            if (session.id)
                activateSession(session.id);
            else
                dmSwitchToUser(session.user);
        });
        return item;
    }

    destroy() {
        if (this._openId) {
            this.menu.disconnect(this._openId);
            this._openId = 0;
        }
        super.destroy();
    }
});

export default class QuickUserSwitchExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._indicator = new QuickUserSwitchIndicator(this._settings);
        Main.panel.addToStatusArea('quick-user-switch', this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
        this._settings = null;
    }
}
