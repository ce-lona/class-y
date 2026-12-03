#!/usr/bin/env bash
# „E-Mail ändern“ im Profil (Prod): deutsche Vorlage für den Bestätigungslink an die NEUE Adresse
# (supabase/templates/email_change.html) und Hinweis-Mail an die BISHERIGE Adresse
# (email_changed_notification.html). „Secure email change“ aus: Zwei Mails im selben Postfach
# (Gmail mit/ohne Punkt, Plus-Adressen) fasst Gmail zusammen, dann wird nur ein Link geklickt.
# Entspricht Dashboard → Authentication → Emails / Sign In → Email.
# Aufruf aus der Repo-Wurzel:  bash scripts/ops/20261203_auth_mail_email_change.sh
# Token: SUPABASE_ACCESS_TOKEN, sonst der Token der Supabase-CLI aus dem macOS-Schlüsselbund.
set -euo pipefail
REF=mnltniybwofhxfhakwvb

TOKEN="${SUPABASE_ACCESS_TOKEN:-}"
if [ -z "$TOKEN" ]; then
  TOKEN=$(security find-generic-password -s "Supabase CLI" -w)
  case "$TOKEN" in go-keyring-base64:*) TOKEN=$(printf %s "${TOKEN#go-keyring-base64:}" | base64 -d);; esac
fi

BODY=$(python3 - <<'PY'
import json
print(json.dumps({
  "mailer_subjects_email_change": "E-Mail-Adresse bestätigen – class-y",
  "mailer_templates_email_change_content": open("supabase/templates/email_change.html").read(),
  "mailer_secure_email_change_enabled": False,
  "mailer_notifications_email_changed_enabled": True,
  "mailer_subjects_email_changed_notification": "Deine Anmelde-Adresse wurde geändert – class-y",
  "mailer_templates_email_changed_notification_content": open("supabase/templates/email_changed_notification.html").read(),
}))
PY
)

curl -sS --fail-with-body -X PATCH "https://api.supabase.com/v1/projects/$REF/config/auth" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" --data "$BODY" \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print('OK – Secure email change:', d.get('mailer_secure_email_change_enabled'), '; Hinweis an alte Adresse:', d.get('mailer_notifications_email_changed_enabled'), '; Betreff:', d.get('mailer_subjects_email_change'))"
