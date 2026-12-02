<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Rechtstexte, Kundenverträge & Storage-Datenschutz

- **Repo vs. Kundendokumente:** In `docs/legal/` liegen ausschließlich allgemeine Rechtstexte (`/impressum`, `/datenschutz`, `/agb`) und neutrale Vorlagen (`avv-vorlage.md`). Kundenspezifische Verträge, Preise und unterschriebene PDFs gehören **nicht** ins Git-Repo.
- **Unterschriebene Kundenverträge (PDFs) in class-y:** **Niemals** in einen öffentlichen Bucket (`public = true`, wie `company-logos`) legen, sondern in einen eigenen **privaten Storage-Bucket (`public = false`)** mit strikter RLS-Policy (Zugriff nur für Plattform-Admin und Company-Admin der jeweiligen Firma) sowie Abruf über kurzlebige signierte URLs oder authentifizierten `download()`.
- **Vertragsprozess mit Firmen:** Erstverträge (Hauptvertrag + Anlage 1 + AVV) laufen als PDF per E-Mail + Unterschrift und werden danach zur Ansicht im privaten Bucket in class-y abgelegt. Spätere Zusätze, Nachträge sowie AVV-/AGB-Updates werden direkt in class-y bereitgestellt und dort per Button durch einen Firmen-Admin angenommen (mit Protokollierung von Dokument-Version/Snapshot, User-ID, Name, E-Mail und Zeitstempel; Ankündigungsfristen von 4 bzw. 6 Wochen beachten).
- **Private Ablage (jd):** Mac mit FileVault verschlüsseln und 2FA bei IONOS/HiDrive aktivieren.
