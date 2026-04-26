import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {ExtensionPreferences, gettext as _}
    from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class QuickUserSwitchPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('Display'),
            description: _('What to show in the user switcher menu'),
        });

        const row = new Adw.SwitchRow({
            title: _('Show inactive logged-in users'),
            subtitle: _(
                'Include users whose session exists but is not currently online. ' +
                'Disable to show only users who are actively logged in on a TTY.'
            ),
        });
        settings.bind('show-inactive', row, 'active', Gio.SettingsBindFlags.DEFAULT);

        group.add(row);
        page.add(group);
        window.add(page);
    }
}
