# OROOD project status

## Latest commit
- 978309d fixes admin store IDs, merchant store updates, Storage ownership checks, responsive admin tables, and draft persistence.

## Completed in this round
- Admin store creation now supplies an explicit unique text ID before insert; cover upload happens after the row exists.
- Offers, banners, and notifications generated through the app now receive explicit text IDs.
- Added supabase-repair-v2.sql with update_merchant_store security definer RPC restricted to the authenticated merchant approved store.
- Corrected Storage RLS path matching to use storage.foldername(name)[2]; anonymous uploads remain disallowed.
- Added per-form local drafts for admin store, offer, and banner forms; drafts restore after modal recreation and clear after save or cancel.
- Improved mobile table overflow and action wrapping, and made admin toast errors red and successes green.

## Actual validation
- node --check passed for admin-95.js, auth-enhancements.js, and supabase.js.
- pnpm run build passed and generated dist/404.html.
- git diff --check passed.
- Supabase v2 migration returned Success. No rows returned.
- Live schema confirmed all IDs are text with no defaults; application code now supplies IDs.

## Not fully verified
- A real merchant browser session uploading a file through Storage API was not available in this session.
- Google OAuth and Android gallery return flow were not replayed here.

- Supabase RPC was updated to allow the owning merchant to update an approved or pending store, so a cover can be uploaded immediately after application creation without changing ownership or approval status.
- Latest commit: 33ca4d8.
