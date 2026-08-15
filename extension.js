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

const LOGIN1_BUS     = 'org.freedesktop.login1';
const LOGIN1_PATH    = '/org/freedesktop/login1';
const LOGIN1_MANAGER = 'org.freedesktop.login1.Manager';
const LOGIN1_SESSION = 'org.freedesktop.login1.Session';

// GDM's own factory. CreateTransientDisplay is what GNOME's "Switch User" uses.
const GDM_BUS          = 'org.gnome.DisplayManager';
const GDM_FACTORY_PATH = '/org/gnome/DisplayManager/LocalDisplayFactory';
const GDM_FACTORY      = 'org.gnome.DisplayManager.LocalDisplayFactory';

// The freedesktop display-manager spec, implemented by LightDM and SDDM but
// *not* by GDM — used only as a fallback.
const FDM_BUS      = 'org.freedesktop.DisplayManager';
const FDM_SEAT     = 'org.freedesktop.DisplayManager.Seat';
const FDM_SEAT_DEF = '/org/freedesktop/DisplayManager/Seat0';

const PROPS_IFACE = 'org.freedesktop.DBus.Properties';

// Promise wrapper around Gio.DBusConnection.call. Deliberately local rather
// than Gio._promisify, which mutates a prototype shared with every other
// extension in the process.
function busCall(bus, name, path, iface, method, params, replyType) {
    return new Promise((resolve, reject) => {
        bus.call(
            name, path, iface, method, params, replyType,
            Gio.DBusCallFlags.NONE, -1, null,
            (conn, res) => {
                try {
                    resolve(conn.call_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
    });
}

// Fire-and-forget: we don't need the reply, but failures should be visible.
function busCallAsync(bus, name, path, iface, method, params) {
    busCall(bus, name, path, iface, method, params, null)
        .catch(err => logError(err, `quick-user-switch: ${iface}.${method}`));
}

// Every logind session on this seat, with the properties we care about.
//
// This talks to logind directly instead of parsing `loginctl`: the CLI's JSON
// output is not stable across systemd releases (systemd 255 spells it
// `-o json` and includes a "state" field; 259 spells it `--json=short` and
// dropped "state" entirely), whereas the D-Bus interface is unchanged.
async function listSessions() {
    const bus = Gio.DBus.system;

    const reply = await busCall(
        bus, LOGIN1_BUS, LOGIN1_PATH, LOGIN1_MANAGER, 'ListSessions',
        null, new GLib.VariantType('(a(susso))'));

    const [entries] = reply.deepUnpack();
    const sessions = [];

    for (const entry of entries) {
        const [id, uid, user, seat, objectPath] = entry;
        if (!user || !seat)
            continue;

        let props;
        try {
            const propReply = await busCall(
                bus, LOGIN1_BUS, objectPath, PROPS_IFACE, 'GetAll',
                new GLib.Variant('(s)', [LOGIN1_SESSION]),
                new GLib.VariantType('(a{sv})'));
            [props] = propReply.deepUnpack();
        } catch (e) {
            // Session vanished between listing and querying it.
            continue;
        }

        const read = (key, fallback) =>
            props[key] !== undefined ? props[key].deepUnpack() : fallback;

        sessions.push({
            id:      String(id),
            uid,
            user,
            seat,
            objectPath,
            state:   read('State', ''),
            klass:   read('Class', ''),
            active:  read('Active', false),
            tty:     read('TTY', ''),
            type:    read('Type', ''),
        });
    }

    return sessions;
}

// Activate an existing session — an instant VT switch, no re-login.
function activateSession(objectPath) {
    busCallAsync(Gio.DBus.system, LOGIN1_BUS, objectPath,
        LOGIN1_SESSION, 'Activate', null);
}

// Bring up a greeter so another user can log in. Tries GDM first, then the
// freedesktop spec for LightDM/SDDM.
async function switchToGreeter() {
    const bus = Gio.DBus.system;
    try {
        await busCall(bus, GDM_BUS, GDM_FACTORY_PATH, GDM_FACTORY,
            'CreateTransientDisplay', null, new GLib.VariantType('(o)'));
        return;
    } catch (gdmError) {
        const seatPath = GLib.getenv('XDG_SEAT_PATH') || FDM_SEAT_DEF;
        try {
            await busCall(bus, FDM_BUS, seatPath, FDM_SEAT,
                'SwitchToGreeter', null, null);
        } catch (fdmError) {
            logError(gdmError, 'quick-user-switch: GDM greeter failed');
            logError(fdmError, 'quick-user-switch: DM greeter fallback failed');
        }
    }
}

function lockScreen() {
    busCallAsync(Gio.DBus.session, 'org.gnome.ScreenSaver',
        '/org/gnome/ScreenSaver', 'org.gnome.ScreenSaver', 'Lock', null);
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
        greeter.connect('activate', () => {
            switchToGreeter().catch(e => logError(e, 'quick-user-switch: greeter'));
        });
        this.menu.addMenuItem(greeter);

        const lock = new PopupMenu.PopupMenuItem(_('Lock screen'));
        lock.connect('activate', () => lockScreen());
        this.menu.addMenuItem(lock);
    }

    async _refreshMenu() {
        this._populating = true;
        try {
            const sessions = await listSessions();
            if (this._destroyed)
                return;

            const showInactive = this._settings.get_boolean('show-inactive');

            const seen = new Set();
            const others = [];
            for (const s of sessions) {
                // "manager" is the per-user systemd instance, "greeter" the
                // login screen — neither is a session you can switch into.
                if (s.klass !== 'user') continue;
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
            text: session.active ? '●' : '○',
            style_class: 'qus-state-dot',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const label = new St.Label({
            text: session.user,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const detail = [session.state, session.tty].filter(x => x).join(', ');
        const meta = new St.Label({
            text: detail,
            style_class: 'qus-meta',
            y_align: Clutter.ActorAlign.CENTER,
        });

        item.add_child(dot);
        item.add_child(label);
        item.add_child(meta);

        item.connect('activate', () => activateSession(session.objectPath));
        return item;
    }

    destroy() {
        this._destroyed = true;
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
