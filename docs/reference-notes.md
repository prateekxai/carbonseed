# Reference notes — what was reused from carbonseed-testing

The v1 prototype (`prateekxai/carbonseed-testing`: FastAPI + Next.js + PostgreSQL + ESP32) was cloned read-only to `../_reference/carbonseed-testing` with its push URL disabled. Nothing was pushed there, and no Python, ESP32, device or sensor code or IoT copy was reused.

## Reused (ideas only)

| From v1 | Used in v2 |
|---|---|
| `frontend/tailwind.config.js` palette: surfaces `#FAFAFA / #FFFFFF / #F5F5F5`, ink `#0f0f0f / #525252`, accents slate `#64748b`, green `#059669`, amber `#d97706`, border `#e5e5e5` | `apps/web/src/index.css` `@theme` tokens. `ink-faint` darkened from `#a3a3a3` to `#737373` for text contrast; amber text uses `#b45309` for contrast, with `#d97706` kept for icons. |
| Fonts: Inter (body) + Space Grotesk (labels/headings) | Same pair, self-hosted via `@fontsource`, plus Noto Sans Devanagari for Hindi. |
| `.grid-pattern` background, `label-sm` mono uppercase labels, `container-wide`, `heading-*` classes | Same idea as `.grid-pattern`, `.label-mono`, `.container-wide` and `.heading-xl/lg/md`. |
| Fixed translucent header with blur | Public header (sticky, `backdrop-blur`). |
| Dashboard layout: dark `bg-ink` sidebar, white main area, sticky top bar | App and admin shells (`layouts/AppLayout.tsx`). |
| Roles `admin / factory_owner / operator / viewer` | Became platform `super_admin / staff` and company `owner / compliance_officer / operator / viewer`, plus read-only guests `verifier / energy_auditor` (spec §7). |

## Not reused

The sensor ingestion, device and machine models, simulator, alerts and "predictive" signals, the Gemini integration, JWT auth, the Python backend, and every IoT, hardware and predictive-maintenance claim in the v1 copy. Spec §5 forbids these claims, and the v2 landing page has a "What Carbonseed is not" section saying so.
