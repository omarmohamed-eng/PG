-- The company works every day of the week, Friday and Saturday included (owner, 7 Dec 2026). Set once; afterwards the
-- working days are whatever is saved under Settings → Schedule.
update settings set value = jsonb_set(value, '{workdays}', '[0,1,2,3,4,5,6]'::jsonb), updated_at = now() where key = 'schedule';
