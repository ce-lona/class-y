#!/usr/bin/env bash
# Spielt die deutsche Vorlage „E-Mail-Adresse bestätigen“ (supabase/templates/email_change.html) auf
# Prod ein, für „E-Mail ändern“ im Profil. Secure email change bleibt an (Links an alte UND neue
# Adresse). Entspricht Dashboard → Authentication → Emails → Change email address.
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
  "mailer_secure_email_change_enabled": True,
}))
PY
)

curl -sS --fail-with-body -X PATCH "https://api.supabase.com/v1/projects/$REF/config/auth" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" --data "$BODY" \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print('OK – Betreff:', d.get('mailer_subjects_email_change'), '; Secure email change:', d.get('mailer_secure_email_change_enabled'))"
