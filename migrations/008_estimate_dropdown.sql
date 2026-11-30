-- "Estimated time (Drop down)" is read only when "Estimated time (Text)" is empty, so the actual time can be compared
-- with an estimate on as many tasks as possible. It is never shown as a column.
update projects set field_map = field_map || '{"estimated_dropdown": "1208071392530753"}'::jsonb where not (field_map ? 'estimated_dropdown');
