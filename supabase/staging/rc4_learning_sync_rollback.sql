-- Reversible rollback DDL for supabase/staging/rc4_learning_sync.sql.
-- Drops only RC4 additive learning-sync objects. Preserves rc1_backups,
-- public.witlap_rc1_sync, public.lap_backups, auth.users and all older data.
-- Not applied remotely. Execute only with explicit operator approval.

drop function if exists public.witlap_learning_sync(text, text, uuid, jsonb, uuid);
drop table if exists witlap_private.learning_backups;
drop function if exists witlap_private.learning_guard();
drop function if exists witlap_private.learning_validate_think_state(jsonb);
drop function if exists witlap_private.learning_validate_rates_state(uuid, jsonb);
drop function if exists witlap_private.learning_validate_rates_slot(jsonb, text, boolean, text, bigint, bigint);
drop function if exists witlap_private.learning_validate_rates_attempt(jsonb, text, boolean, text, jsonb);
drop function if exists witlap_private.learning_rates_answer(text);
drop function if exists witlap_private.learning_is_id_array(jsonb, int, text);
drop function if exists witlap_private.learning_is_valid_date(text);
drop function if exists witlap_private.learning_ist_day(bigint);
drop function if exists witlap_private.learning_is_safe_ms(jsonb);
drop function if exists witlap_private.learning_is_uint6(jsonb);
