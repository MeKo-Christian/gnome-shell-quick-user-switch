UUID := quick-user-switch@cwbudde.github.io
INSTALL_DIR := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)

SOURCES := metadata.json extension.js prefs.js stylesheet.css
SCHEMA_SRC := schemas/org.gnome.shell.extensions.quick-user-switch.gschema.xml

.PHONY: all schemas install uninstall pack clean enable disable reload

all: schemas

schemas: schemas/gschemas.compiled

schemas/gschemas.compiled: $(SCHEMA_SRC)
	glib-compile-schemas schemas/

install: schemas
	mkdir -p "$(INSTALL_DIR)/schemas"
	cp $(SOURCES) "$(INSTALL_DIR)/"
	cp schemas/*.xml schemas/gschemas.compiled "$(INSTALL_DIR)/schemas/"

uninstall:
	rm -rf "$(INSTALL_DIR)"

enable:
	gnome-extensions enable $(UUID)

disable:
	gnome-extensions disable $(UUID)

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
	rm -f schemas/gschemas.compiled *.shell-extension.zip
