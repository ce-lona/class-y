# Produktions-Deployment auf Hetzner Cloud (class-y)

Dieses Verzeichnis enthält das eigenständige Produktions-Setup für `www.class-y.de` auf einer dedizierten Hetzner-Cloud-VM in Deutschland (Datenbank & Auth bleiben auf Supabase Cloud, Ref `mnltniybwofhxfhakwvb`).

## Enthaltene Dateien

- `docker-compose.prod.yml` – Next.js-App (`ghcr.io/ce-lona/class-y`) + Caddy-Reverse-Proxy mit automatischem HTTPS.
- `Caddyfile` – TLS (Let's Encrypt), `308`-Redirect `class-y.de → www.class-y.de`, Reverse-Proxy-Retry bei Deploys und 7-Tage-Access-Log-Rotation.
- `.env.prod.example` – Vorlage für `/opt/class-y/.env.prod` auf der VM (nur öffentliche `NEXT_PUBLIC_*`-Werte).
- `cloud-init.yaml` – Einmaliges VM-Hardening (SSH-Key-Only, `ufw`, `fail2ban`, `unattended-upgrades`, 7-Tage-`journald`, Docker Engine).

---

## Neuaufsetzen einer VM (Referenz)

> Hinweis: Der Umzug auf `www.class-y.de` (Hetzner-VM `class-y-prod` in Nürnberg, `178.105.169.27`) und Auto-Deploy (`AUTO_DEPLOY_ENABLED=true`) sind seit dem 02.12.2026 abgeschlossen; `preview.class-y.de` wurde am 03.12.2026 aus `deploy/Caddyfile` entfernt. Die Schritte unten dienen als Referenz für einen späteren Server-Wechsel.

### 1. Dedizierten Deploy-SSH-Key erzeugen (lokal auf deinem Mac)

```bash
ssh-keygen -t ed25519 -C "github-actions-class-y-deploy" -f ~/.ssh/class_y_hetzner_deploy -N ""
```

- Öffentlicher Schlüssel (`~/.ssh/class_y_hetzner_deploy.pub`) → kommt in `cloud-init.yaml` unter `<SSH_PUBKEY_GITHUB_DEPLOY>`.
- Privater Schlüssel (`~/.ssh/class_y_hetzner_deploy`) → kommt als GitHub Secret `DEPLOY_SSH_KEY`.
- Dein persönlicher Public Key (z. B. `~/.ssh/id_ed25519.pub`) → kommt in `cloud-init.yaml` unter `<SSH_PUBKEY_JD>`.

### 2. Hetzner Cloud VM & Firewall anlegen

1. In der **Hetzner Cloud Console** (eigenes Projekt z. B. `class-y-prod` anlegen):
   - **Hetzner-AVV** unter *Account / Datenschutz / AVV* abschließen und das PDF ablegen.
2. **Cloud Firewall** `class-y-prod-fw` anlegen (Inbound-Regeln, IPv4 + IPv6):
   - TCP `22` (SSH)
   - TCP `80` (HTTP – für ACME / Redirect auf HTTPS)
   - TCP `443` (HTTPS)
   - Alles andere blockiert (Standard).
3. **Server erstellen:**
   - **Standort:** Nürnberg (`nbg1`) oder Falkenstein (`fsn1`)
   - **Image:** Ubuntu 24.04 LTS
   - **Typ:** `CX22` (x86_64, 2 vCPU, 4 GB RAM, 40 GB SSD; bzw. aktueller kleinster 2-vCPU/4-GB-x86-Tarif)
   - **Networking:** Public IPv4 + IPv6, Firewall `class-y-prod-fw` zuweisen
   - **Cloud-Config:** Inhalt von `deploy/cloud-init.yaml` (mit eingesetzten Public Keys) einfügen
   - **Name:** `class-y-prod`
4. Ca. 2–3 Minuten warten, bis Cloud-Init abgeschlossen ist, dann prüfen:

```bash
ssh jd@<SERVER_IP> "cloud-init status --wait && sudo ufw status && docker --version && docker compose version"
```

5. **Host-Key für GitHub Actions (`DEPLOY_SSH_KNOWN_HOSTS`) auslesen:**

```bash
ssh-keyscan -t ed25519 <SERVER_IP>
```

### 3. `/opt/class-y/.env.prod` auf der VM anlegen

```bash
ssh jd@<SERVER_IP> "sudo -u deploy tee /opt/class-y/.env.prod > /dev/null" <<'EOF'
ACME_EMAIL=info@class-y.de
NEXT_PUBLIC_SUPABASE_URL=https://mnltniybwofhxfhakwvb.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<AUS_SUPABASE>
NEXT_PUBLIC_SENTRY_DSN=<AUS_SENTRY>
NEXT_PUBLIC_SENTRY_ENVIRONMENT=production
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<VAPID_PUBLIC_KEY>
EOF
ssh jd@<SERVER_IP> "sudo chmod 600 /opt/class-y/.env.prod && sudo chown deploy:deploy /opt/class-y/.env.prod"
```

### 4. Test-Subdomain bei IONOS & Supabase freischalten

1. **IONOS DNS:** Für `preview.class-y.de` einen `A`-Record (Hetzner-IPv4) und einen `AAAA`-Record (Hetzner-IPv6) anlegen.
2. **Supabase Dashboard** → *Authentication → URL Configuration → Redirect URLs*:
   - Temporär `https://preview.class-y.de/**` hinzufügen (nach Phase 3 wieder entfernen!).

### 5. GitHub Repository Secrets & Variables setzen

In GitHub unter `ce-lona/class-y` → *Settings → Secrets and variables → Actions*:

**Variables (nicht geheim):**
- `NEXT_PUBLIC_SUPABASE_URL` = `https://mnltniybwofhxfhakwvb.supabase.co`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = `...`
- `NEXT_PUBLIC_SENTRY_DSN` = `...`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` = `...`
- `SENTRY_ORG` = `...`
- `SENTRY_PROJECT` = `...`
- `AUTO_DEPLOY_ENABLED` = `false` *(erst nach dem DNS-Umzug in Phase 3 auf `true` setzen!)*

**Secrets:**
- `SENTRY_AUTH_TOKEN` = `sntrys_...` (für Sourcemap-Upload beim Build)
- `DEPLOY_HOST` = `<SERVER_IP>`
- `DEPLOY_SSH_KEY` = Inhalt von `~/.ssh/class_y_hetzner_deploy`
- `DEPLOY_SSH_KNOWN_HOSTS` = Ausgabe von `ssh-keyscan -t ed25519 <SERVER_IP>`

### 6. Ersten Deploy auslösen & testen

In GitHub → *Actions → Deploy Production → Run workflow* (Feld `image_tag` leer lassen).

Danach auf `https://preview.class-y.de` prüfen:
- `curl -fsS https://preview.class-y.de/api/health` → `200`, `{"status":"ok","supabase":"ok",...}`
- `curl -sI https://preview.class-y.de` → TLS aktiv, `Content-Security-Policy`, `Strict-Transport-Security`, kein `Server: Caddy`
- Browser: Login, Session nach Reload, PDF-Export (Gutschrift/Nachweis), Passwort-Prüfung (`/api/pwned-range`), Push-Schalter im Profil, Sentry-Event in `de.sentry.io`.
- Rollback einmal testen: Workflow erneut per `workflow_dispatch` mit dem konkreten `image_tag` (Short-SHA) ausführen.

---

## Phase 3: DNS-Umzug bei IONOS (ohne Ausfallzeit)

1. **24–48 h vorher:** In IONOS die TTL der bestehenden Records für `class-y.de` und `www.class-y.de` auf das Minimum senken (z. B. `60` oder `300` Sekunden).
2. **Kurz vor der Umschaltung:** In `deploy/Caddyfile` die Produktions-Blöcke (`class-y.de` Redirect `308` und `www.class-y.de`) einkommentieren, pushen und deployen.
3. **DNS umschalten (abends außerhalb der Stoßzeiten):**
   - `class-y.de` (`@`): `A`-Record auf Hetzner-IPv4, `AAAA`-Record auf Hetzner-IPv6.
   - `www.class-y.de`: `A`-Record auf Hetzner-IPv4, `AAAA`-Record auf Hetzner-IPv6 (ggf. alten Vercel-`CNAME` vorher entfernen).
   - **Nicht anfassen:** Alle `MX`-, `TXT`- (`SPF`, `DKIM`, `DMARC`) Records für IONOS-Mail und Resend!
4. **Live prüfen:**
   - `curl -sI https://class-y.de` → `308` auf `https://www.class-y.de/`
   - `curl -fsS https://www.class-y.de/api/health` → `200` (`supabase: "ok"`)
   - Login, PDF-Export, Sentry prüfen.
5. **Nacharbeiten:**
   - TTL bei IONOS wieder auf Standard (`3600` s) setzen.
   - `preview.class-y.de` aus `deploy/Caddyfile`, IONOS-DNS und Supabase *Redirect URLs* entfernen.
   - GitHub Variable `AUTO_DEPLOY_ENABLED` auf `true` setzen (ab jetzt automatischer Deploy nach jedem grünen CI-Lauf auf `main`).
   - Externen Uptime-Check auf `https://www.class-y.de/api/health` (Keyword `"supabase":"ok"`) aktivieren.

---

## Rollback im Notfall

- **Per GitHub Actions (empfohlen, < 15 s):** *Actions → Deploy Production → Run workflow* und unter `image_tag` den letzten guten Git-SHA (z. B. aus `.last-good-tag` oder dem vorherigen Deploy-Log) eintragen.
- **Direkt per SSH auf der VM:**

```bash
ssh deploy@<SERVER_IP> 'cd /opt/class-y && TAG=$(cat .last-good-tag) && IMAGE_TAG="$TAG" docker compose -f docker-compose.prod.yml up -d app'
```
