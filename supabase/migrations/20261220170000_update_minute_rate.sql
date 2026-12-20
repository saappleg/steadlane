begin;
update private.pricing_rate_schedule
set per_minute = 0.10, schedule_version = schedule_version + 1, updated_at = clock_timestamp(), changed_by = null
where singleton and per_minute = 0.30;
commit;
