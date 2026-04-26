uuid := "quick-user-switch@cwbudde.github.io"
install_dir := env_var("HOME") + "/.local/share/gnome-shell/extensions/" + uuid
sources := "metadata.json extension.js prefs.js stylesheet.css"

default: schemas

schemas:
	glib-compile-schemas schemas/

install: schemas
	mkdir -p "{{install_dir}}/schemas"
	cp {{sources}} "{{install_dir}}/"
	cp schemas/*.xml schemas/gschemas.compiled "{{install_dir}}/schemas/"

uninstall:
	rm -rf "{{install_dir}}"

enable:
	gnome-extensions enable {{uuid}}

disable:
	gnome-extensions disable {{uuid}}

reload: install
	@echo "On Wayland, log out and back in (or restart the shell on X11) to reload."

pack: schemas
	gnome-extensions pack \
		--force \
		--extra-source=stylesheet.css \
		--extra-source=LICENSE \
		--extra-source=README.md \
		--podir=. \
		.

clean:
	rm -f schemas/gschemas.compiled schemas/gschemas.compiled.* *.shell-extension.zip
