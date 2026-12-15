#!/usr/bin/env bash
# Ripristino da un backup fatto da backup.sh (database e foto).
#
#   bash ~/booking/deploy/restore.sh                 elenca i backup disponibili
#   bash ~/booking/deploy/restore.sh 2026-11-24_0300 ripristina quel backup
#   bash ~/booking/deploy/restore.sh ultimo          ripristina il più recente
#
# Prima di ripristinare fa SEMPRE un backup dello stato attuale (così si può
# tornare indietro), poi ferma il servizio, sostituisce database e foto e lo
# riavvia. Chiede conferma prima di procedere.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"

leggi_env() { grep -E "^$1=" .env 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '"' || true; }
DEST="$(leggi_env BACKUP_DIR)";       DEST="${DEST:-$HOME/booking-backups}"
UPLOADS="$(leggi_env UPLOAD_DIR)";    UPLOADS="${UPLOADS:-$REPO/uploads}"
DB="$(leggi_env MONGODB_URI | sed -E 's#.*/([^/?]+)(\?.*)?$#\1#')"; DB="${DB:-booking}"
SERVIZIO="${SERVIZIO:-booking}"

if [ $# -eq 0 ]; then
    echo "Backup disponibili in $DEST:"
    ls -1 "$DEST" 2>/dev/null | sed -nE 's/^booking-(.*)\.archive\.gz$/  \1/p' | sort -r
    echo
    echo "Per ripristinarne uno:  bash deploy/restore.sh <data_ora>   (oppure: ultimo)"
    exit 0
fi

STAMP="$1"
if [ "$STAMP" = "ultimo" ]; then
    STAMP="$(ls -1 "$DEST" | sed -nE 's/^booking-(.*)\.archive\.gz$/\1/p' | sort -r | head -n1)"
fi
ARCHIVIO="$DEST/booking-$STAMP.archive.gz"
FOTO="$DEST/uploads-$STAMP.tar.gz"
[ -f "$ARCHIVIO" ] || { echo "Backup non trovato: $ARCHIVIO"; exit 1; }

echo "Ripristino il backup del $STAMP (database \"$DB\"$( [ -f "$FOTO" ] && echo ' e foto')."
echo "Tutto quello che è cambiato dopo quel momento andrà perso (prima salvo comunque lo stato attuale)."
read -r -p "Scrivi SI per continuare: " RISPOSTA
[ "$RISPOSTA" = "SI" ] || { echo "Annullato."; exit 1; }

echo "== Salvo lo stato attuale (per sicurezza)..."
bash "$REPO/deploy/backup.sh" >/dev/null

echo "== Fermo il servizio..."
sudo systemctl stop "$SERVIZIO" || true

echo "== Ripristino il database..."
sudo docker exec -i booking-mongo mongorestore --quiet --archive --gzip --drop --nsInclude "$DB.*" < "$ARCHIVIO"

if [ -f "$FOTO" ]; then
    echo "== Ripristino le foto..."
    rm -rf "$UPLOADS.vecchio" && [ -d "$UPLOADS" ] && mv "$UPLOADS" "$UPLOADS.vecchio"
    tar -xzf "$FOTO" -C "$(dirname "$UPLOADS")"
    rm -rf "$UPLOADS.vecchio"
fi

echo "== Riavvio il servizio..."
sudo systemctl start "$SERVIZIO"
echo "== OK: ripristinato il backup del $STAMP."
