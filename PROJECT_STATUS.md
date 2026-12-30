# OROOD project status

## Completed in this revision
- Admin offer, banner, and notification inserts now generate text IDs and preserve existing IDs during edits.
- Notification audience handling hides and clears the store selector for global/customer messages and requires a store for merchant messages.
- Google OAuth uses `prompt: select_account` in the admin and merchant flows.
- Merchant signup drafts persist per user and restore text fields without touching image inputs.
- Explicit `?view=customer` and `?view=merchant` routes are honored after session bootstrap and cleaned from the URL; merchant sessions remain active while browsing as a customer.
- Removed the hard-coded merchant `+2 this week` statistic.
- Added `build-src/supabase-repair-v3.sql` with repeatable text ID defaults, tolerant admin identity checking, the exact store application RPC signature, and schema reload.
- Applied the concise equivalent SQL in Supabase SQL Editor and independently verified `is_admin`, `is_orood_admin`, `submit_store_application`, and ID defaults.
- Re-ran the Realtime publication refresh in Supabase; the editor returned `Success. No rows returned`.
- Follow-up commit `30fd532` scopes notification drafts to their own draft key.

## Verification
- `node --check build-src/public/admin-95.js` passed.
- `node --check build-src/auth-enhancements.js` passed.
- `node --check build-src/app.js` passed.
- `pnpm run build` passed, including `create-pages-404.mjs`.
- `git diff --check` passed.

## Not proven in this session
- A live Google OAuth round trip and authenticated admin UI session.
- Android native GPS permission and Storage upload on a physical device.
- A full production merchant approval and customer propagation scenario with new test data.

## Notification repair v4
- Fixed trg_notify_new_offer schema mismatch and unified notification audience filtering.
## Storage repair v5
- Root cause: storage.objects policies evaluated storage.foldername(s.name) instead of storage.objects.name, so merchant uploads failed RLS. Corrected policies to evaluate the object path and constrain stores/{storeId}/{offers|cover|banners}.
