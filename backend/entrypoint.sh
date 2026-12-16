#!/bin/sh
set -e

# Der Container startet als root, repariert die Rechte der Volumes und läuft dann als appuser weiter.
# (Ein Volume, das zuerst von einem anderen Container eingehängt wurde, gehört sonst root –
#  dann scheitert jedes Hochladen mit „Permission denied“.)
if [ "$(id -u)" = "0" ]; then
    for dir in /app/media /app/staticfiles /app/data; do
        if [ -d "$dir" ] && [ "$(stat -c %U "$dir")" != "appuser" ]; then
            echo "Rechte für $dir korrigieren"
            chown -R appuser:appgroup "$dir"
        fi
    done
    exec setpriv --reuid=appuser --regid=appgroup --init-groups "$0" "$@"
fi

echo "Apply database migrations"
python manage.py migrate --noinput

# In Produktion die Static-Files (Django-Admin) für nginx einsammeln
if [ "$DJANGO_SETTINGS_MODULE" = "config.settings.prod" ]; then
    echo "Collect static files"
    python manage.py collectstatic --noinput
fi

exec "$@"
