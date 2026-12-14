#!/bin/sh
set -e

echo "Apply database migrations"
python manage.py migrate --noinput

# In Produktion die Static-Files (Django-Admin) für nginx einsammeln
if [ "$DJANGO_SETTINGS_MODULE" = "config.settings.prod" ]; then
    echo "Collect static files"
    python manage.py collectstatic --noinput
fi

exec "$@"
