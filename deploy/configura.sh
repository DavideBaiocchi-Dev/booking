#!/usr/bin/env bash
# CONFIGURAZIONE UNA TANTUM della VM. Da lanciare una sola volta:
#
#   bash ~/booking/deploy/configura.sh
#
# Fa tre cose, chiedendo conferma passo per passo:
#  1. permette alla VM di scaricare il codice dal repository privato su GitHub
#     (una "deploy key" di sola lettura: tu la incolli una volta su GitHub);
#  2. riattiva l'aggiornamento automatico (ogni 2 minuti controlla GitHub e,
#     se c'è codice nuovo, aggiorna e riavvia da solo);
#  3. (facoltativo) imposta l'invio email con Brevo.
# Si può rilanciare senza problemi: quello che è già a posto viene saltato.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
SERVIZIO=booking
GH_REPO="Dxveblud/booking"
CHIAVE="$HOME/.ssh/booking_deploy"

titolo() { printf '\n\033[1m== %s\033[0m\n' "$1"; }
ok() { printf '   \033[32m✓ %s\033[0m\n' "$1"; }

# ------------------------------------------------- 1. Accesso a GitHub
titolo "1/3  Accesso al codice su GitHub"
if GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main 2>/dev/null; then
    ok "La VM scarica già il codice da GitHub ($(git remote get-url origin))"
else
    echo "   La VM non riesce a scaricare il codice (il repository è privato)."
    mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
    [ -f "$CHIAVE" ] || ssh-keygen -q -t ed25519 -N "" -C "booking-vm" -f "$CHIAVE"
    if ! grep -q "booking_deploy" "$HOME/.ssh/config" 2>/dev/null; then
        printf 'Host github.com\n  IdentityFile %s\n  IdentitiesOnly yes\n' "$CHIAVE" >> "$HOME/.ssh/config"
        chmod 600 "$HOME/.ssh/config"
    fi
    ssh-keyscan -q github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null || true
    git remote set-url origin "git@github.com:${GH_REPO}.git"
    echo
    echo "   Ora, una volta sola (anche dal telefono):"
    echo "   1) apri  https://github.com/${GH_REPO}/settings/keys/new"
    echo "   2) Title: booking-vm   — lascia SPENTO \"Allow write access\""
    echo "   3) incolla in \"Key\" questa riga e premi \"Add key\":"
    echo
    cat "$CHIAVE.pub"
    echo
    read -r -p "   Fatto? Premi Invio per controllare... " _
    until GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main 2>/dev/null; do
        read -r -p "   Ancora non funziona: controlla di aver salvato la chiave e premi Invio... " _
    done
    ok "Accesso a GitHub funzionante"
fi

# ------------------------------------------- 2. Aggiornamento automatico
titolo "2/3  Aggiornamento automatico"
chmod +x deploy/*.sh
if [ ! -f /etc/systemd/system/$SERVIZIO-autoupdate.timer ]; then
    UTENTE="$(id -un)"
    sudo tee /etc/systemd/system/$SERVIZIO-autoupdate.service >/dev/null <<UNIT
[Unit]
Description=Aggiorna booking dall'ultimo codice su GitHub
After=network-online.target

[Service]
Type=oneshot
User=$UTENTE
WorkingDirectory=$REPO
ExecStart=/usr/bin/bash $REPO/deploy/autoupdate.sh
UNIT
    sudo tee /etc/systemd/system/$SERVIZIO-autoupdate.timer >/dev/null <<UNIT
[Unit]
Description=Controlla GitHub ogni 2 minuti per aggiornare booking

[Timer]
OnBootSec=2min
OnUnitActiveSec=2min
Unit=$SERVIZIO-autoupdate.service

[Install]
WantedBy=timers.target
UNIT
    echo "$UTENTE ALL=(ALL) NOPASSWD: /bin/systemctl restart $SERVIZIO, /usr/bin/systemctl restart $SERVIZIO" \
        | sudo tee /etc/sudoers.d/$SERVIZIO-restart >/dev/null
    sudo chmod 440 /etc/sudoers.d/$SERVIZIO-restart
    sudo systemctl daemon-reload
fi
sudo systemctl enable --now $SERVIZIO-autoupdate.timer >/dev/null 2>&1
ok "Controllo automatico attivo (ogni 2 minuti)"
echo "   Aggiorno subito alla versione più recente..."
# Prima volta: dipendenze sempre installate (deploy.sh le aggiorna solo se cambiano)
git reset --quiet --hard origin/main
npm ci --omit=dev --no-audit --no-fund >/dev/null
bash deploy/deploy.sh

# ---------------------------------------------------------- 3. Email
titolo "3/3  Email (Brevo) — facoltativo"
leggi_env() { grep -E "^$1=" .env 2>/dev/null | tail -n1 | cut -d= -f2- || true; }
scrivi_env() {
    local k="$1" v="$2"
    if grep -qE "^$k=" .env; then
        local tmp; tmp="$(mktemp)"
        awk -v k="$k" -v v="$v" -F= 'BEGIN{OFS="="} $1==k {print k "=" v; next} {print}' .env > "$tmp" && cat "$tmp" > .env && rm -f "$tmp"
    else
        printf '%s=%s\n' "$k" "$v" >> .env
    fi
}
if [ -n "$(leggi_env SMTP_HOST)" ]; then
    ok "Email già configurate ($(leggi_env SMTP_HOST)). Per cambiarle modifica .env"
else
    read -r -p "   Vuoi configurare adesso le email con Brevo? (s/n) " RISP
    if [ "$RISP" = "s" ]; then
        echo "   Su brevo.com: Impostazioni → SMTP e API → scheda SMTP."
        read -r -p "   Login SMTP (es. 9a1b2c001@smtp-brevo.com): " SMTP_USER
        read -r -s -p "   Chiave SMTP (non si vede mentre scrivi): " SMTP_PASS; echo
        read -r -p "   Email mittente verificata su Brevo (es. prenotazioni@tuodominio.it): " MITTENTE
        scrivi_env SMTP_HOST smtp-relay.brevo.com
        scrivi_env SMTP_PORT 587
        scrivi_env SMTP_USER "$SMTP_USER"
        scrivi_env SMTP_PASS "$SMTP_PASS"
        scrivi_env MAIL_FROM "\"Prenotazioni <$MITTENTE>\""
        [ -n "$(leggi_env PUBLIC_URL)" ] || scrivi_env PUBLIC_URL https://booking.dxveblud.dev
        chmod 600 .env
        sudo -n systemctl restart $SERVIZIO
        ok "Email configurate e servizio riavviato"
    else
        echo "   Saltato: puoi rilanciare questo script quando vuoi."
    fi
fi

titolo "Finito"
echo "   Da ora ogni aggiornamento pubblicato su GitHub arriva qui da solo entro 2 minuti."
PORTA="$(leggi_env PORT | tr -d '"')"
echo "   Stato: $(curl -fsS "http://127.0.0.1:${PORTA:-3100}/health" 2>/dev/null || echo 'non risponde')"
