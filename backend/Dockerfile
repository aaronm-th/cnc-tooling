FROM python:3.11-slim

# Systemabhängigkeiten für den PostgreSQL-Treiber
RUN apt-get update && apt-get install -y \
    build-essential \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Gunicorn-Cache-Fehler beheben
ENV HOME=/tmp
ENV XDG_CACHE_HOME=/tmp
ENV PYTHONUNBUFFERED=1

# Dependencies zuerst installieren (Docker-Caching)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN chmod +x /app/entrypoint.sh

# Non-root User + Ordner für Static-Files und Daten (gehören dem User, damit Volumes beschreibbar sind)
RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser \
    && mkdir -p /app/staticfiles /app/data /app/media \
    && chown -R appuser:appgroup /app

# Kein USER hier: entrypoint.sh korrigiert als root die Rechte der Volumes und wechselt dann zu appuser

EXPOSE 8000

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]
