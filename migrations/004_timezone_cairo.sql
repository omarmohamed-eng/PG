-- The team works on Cairo time (confirmed by the owner, and by Asana data: an "End time" of 6:02 PM
-- was entered at 16:03 UTC = 18:03 Cairo). Only replaces the original Riyadh default; an admin's own choice is kept.
insert into settings (key, value) values ('schedule', '{"timezone":"Africa/Cairo","workdays":[0,1,2,3,4],"shiftStart":"09:00","shiftEnd":"18:00","breaks":[{"start":"13:00","minutes":60}]}')
on conflict (key) do update set value = jsonb_set(settings.value, '{timezone}', '"Africa/Cairo"'), updated_at = now()
  where settings.value->>'timezone' = 'Asia/Riyadh';
