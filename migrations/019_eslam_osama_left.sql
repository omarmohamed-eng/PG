-- Eslam Osama (marketing) left the company (owner's instruction, 2 Dec 2026): off the roster, so he is in no team's
-- figures or lists, and any account linked to him can no longer sign in. His past records stay in the database.
update users set active = false where person_id in (select id from people where display_name = 'Eslam Osama' and team_slug = 'marketing');
delete from sessions where user_id in (select id from users where not active);
update people set active = false where display_name = 'Eslam Osama' and team_slug = 'marketing';
