from pathlib import Path
import os

# settings/ liegt eine Ebene tiefer -> drei Mal .parent
BASE_DIR = Path(__file__).resolve().parent.parent.parent

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    'corsheaders',
    'profiles',
    'machines',
    'orders',
    'programs',
    'backups',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'de-de'
TIME_ZONE = 'Europe/Berlin'
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Anhänge (Zeichnungen usw.) – in Docker liegt das auf einem eigenen Volume
MEDIA_ROOT = Path(os.getenv('MEDIA_ROOT', str(BASE_DIR / 'data' / 'media')))
MEDIA_URL = '/media/'
MAX_ATTACHMENT_SIZE = 100 * 1024 * 1024
# Dateien in Prod nicht durch Django schicken, sondern nginx ausliefern lassen (X-Accel-Redirect)
SERVE_MEDIA_VIA_NGINX = False

# Große NC-Programme (z. B. aus CAM) sollen sich speichern lassen
DATA_UPLOAD_MAX_MEMORY_SIZE = 20 * 1024 * 1024

# Fehler mit Traceback auf stdout, damit sie in „docker logs cnc_backend“ landen
# (Django schreibt sie ohne DEBUG sonst nirgends hin)
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {'plain': {'format': '%(asctime)s %(levelname)s %(name)s: %(message)s'}},
    'handlers': {'console': {'class': 'logging.StreamHandler', 'formatter': 'plain'}},
    'loggers': {
        'django.request': {'handlers': ['console'], 'level': 'ERROR', 'propagate': False},
        'cnc': {'handlers': ['console'], 'level': 'INFO', 'propagate': False},
    },
}

# Austauschordner mit dem Backup-Dienst (Admin-Seite „Datensicherung“, siehe backups/service.py)
BACKUP_CTL_DIR = Path(os.getenv('BACKUP_CTL_DIR', '/backup-ctl'))
