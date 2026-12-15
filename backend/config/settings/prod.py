import os
from .base import *

SECRET_KEY = os.environ['SECRET_KEY']

DEBUG = os.getenv('DEBUG', 'False').lower() in ('true', '1')

ALLOWED_HOSTS = os.environ['ALLOWED_HOSTS'].split(',')

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': os.environ['POSTGRES_DB'],
        'USER': os.environ['POSTGRES_USER'],
        'PASSWORD': os.environ['POSTGRES_PASSWORD'],
        'HOST': os.environ['POSTGRES_HOST'],  # Im Docker-Netzwerk "db"
        'PORT': os.getenv('POSTGRES_PORT', '5432'),
    }
}

CORS_ALLOWED_ORIGINS = [o.strip() for o in os.environ.get('CORS_ALLOWED_ORIGINS', '').split(',') if o.strip()]
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.environ.get('CSRF_ALLOWED_ORIGINS', '').split(',') if o.strip()]

# Anhänge liegen im Volume /app/media; nginx liefert sie aus (internal location /protected-media/)
MEDIA_ROOT = Path(os.getenv('MEDIA_ROOT', '/app/media'))
SERVE_MEDIA_VIA_NGINX = os.getenv('SERVE_MEDIA_VIA_NGINX', 'True').lower() in ('true', '1')
