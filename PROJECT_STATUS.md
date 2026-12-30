# OROOD project status

Updated locally after schema review and Supabase repair.

## Completed
- Aligned Supabase repair SQL with the live schema: text identifiers, actual store fields, notification body, app_settings.key, admin identity checks, merchant application and review RPCs, RLS policies, grants, and Realtime publication.
- Fixed frontend data mapping for offers, banners, notifications, OAuth redirect cleanup, Google account selection, and Realtime refresh behavior.
- Preserved drafts during startup and prevented Realtime redraw while a form or modal is focused.
- Applied the repair migration in Supabase SQL Editor and verified the resulting policies and four RPC signatures.
- `node --check` passed for modified JavaScript files.
- `pnpm run build` passed, including GitHub Pages 404 generation.

## Remaining
- Full Google OAuth merchant/admin and live production end-to-end flows require an interactive account session.
- `git push` was not attempted from this managed shell.

## Validation
- Build output generated in `dist/`; `git diff --check` passed.
