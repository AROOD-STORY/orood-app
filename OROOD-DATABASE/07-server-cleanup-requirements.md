# OROOD cleanup server function requirements

The browser app must never receive a Supabase service role key. PostgreSQL can mark expired offers inactive safely; deleting Storage objects requires a trusted server function because storage rows alone do not remove object bytes.

## Scheduled function

Deploy a Supabase Edge Function named `orood-cleanup` and invoke it every 15 minutes with Supabase Cron or an external scheduler. Keep the function URL and service role secret in server-side secrets. Require a private bearer secret for the scheduler.

For each expired active offer, in bounded batches:

1. Read candidate offer IDs and image URLs. Handle UUID IDs and the actual image column confirmed by preflight.
2. Mark the offer inactive using a privileged server client and a conditional update. Keep the offer row for merchant history.
3. Parse only URLs belonging to the configured `orood-media` bucket; reject malformed or foreign paths.
4. Before removing a key, query every offer, store logo/cover and banner reference that uses it. Preserve shared images and permanent products. Remove only keys with zero remaining references.
5. Log counts and errors without tokens, credentials, user data or signed URLs. Make retries idempotent and cap each invocation.

## Dry run

Support a dry-run request that reports expired row count and candidate unreferenced object keys without updating rows or calling Storage remove. The SQL query in `06-orood-fix-uuid-install.sql` is read-only and only estimates expired offers; it does not inspect Storage object references.

## Rollback

Unschedule the cron job and disable the Edge Function. Offer rows remain intact; cleanup only changes `is_active`. Restore prior active flags from a database backup if needed. Deleted unreferenced objects can only be restored from Storage backup/versioning.
