-- An admin can create an account with a first password (or set a new one). The person then has to choose their own
-- password at their next sign-in, so the admin never keeps knowing it.
alter table users add column if not exists must_change_password boolean not null default false;
