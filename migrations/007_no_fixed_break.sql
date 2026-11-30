-- The fixed 13:00 break is removed from the timeline and from the figures (owner's decision): time with nothing
-- recorded is shown as "no data" and never assumed to be a break. Scheduled time is now the whole shift.
update settings set value = jsonb_set(value, '{breaks}', '[]'::jsonb), updated_at = now() where key = 'schedule' and value ? 'breaks';
