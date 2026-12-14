import os
from .base import *

SECRET_KEY = os.getenv('SECRET_KEY', 'django-insecure-dev-key-cnc')

DEBUG = True

ALLOWED_HOSTS = os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1,0.0.0.0,backend').split(',')

# Lokale SQLite-Datenbank für unkompliziertes Entwickeln
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'data' / 'db.sqlite3',
    }
}
(BASE_DIR / 'data').mkdir(exist_ok=True)

# Ports nach dem Schema in 00_documentation/PORTS.md (CNC-Werkstatt = 8140)
CORS_ALLOWED_ORIGINS = [
    "http://localhost:8141",
    "http://127.0.0.1:8141",
]
