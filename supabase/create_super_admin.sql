-- Dodola Ifa Boru School Portal
-- Create the school's super admin account.
--
-- Run this once in Supabase Dashboard -> SQL Editor, after supabase/super_admin.sql.
--
--   1. Change the password on the line marked  <- CHANGE THIS
--   2. Run the whole script.
--   3. Sign in on the portal with:
--        Full name: Dodola Ifa Boru Special Boarding School
--        Password:  the one you typed below
--      You land on /super-admin.
--
-- Safe to run twice: it reuses the existing account and just resets the password.
--
-- Why writing to auth.users from SQL: the account has to exist in Auth, because
-- that is what actually authenticates. Everything the portal needs is created
-- with it — a confirmed email, an email identity for the password grant, and a
-- profile row with the super_admin role.

do $$
declare
  v_name  text := 'Dodola Ifa Boru Special Boarding School';

  -- v_pass text := 'REPLACE-WITH-YOUR-PASSWORD';   -- <- CHANGE THIS
  -- Use at least 12 characters, with letters, numbers and a symbol.
  v_pass  text := 'CHANGE-THIS-PASSWORD';           -- <- CHANGE THIS

  -- Derived exactly like studentAuthEmail() in the portal, so the login screen
  -- finds this account from the typed full name.
  v_email text := 'dodola.ifa.boru.special.boarding.school@students.dodola.local';

  v_id       uuid := gen_random_uuid();
  v_existing uuid;
  v_role     text;
  v_status   text;
  v_hash     text;
begin
  if length(v_pass) < 8 or v_pass = 'CHANGE-THIS-PASSWORD' then
    raise exception 'Set a real password on the v_pass line before running this (% characters is too short or still the placeholder).', length(v_pass);
  end if;

  select id into v_existing from auth.users where lower(email) = v_email limit 1;

  if v_existing is not null then
    -- Already exists: rotate the password and re-confirm the address.
    v_id := v_existing;
    update auth.users
    set encrypted_password = crypt(v_pass, gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        updated_at = now()
    where id = v_id;
  else
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000',
      v_id,
      'authenticated',
      'authenticated',
      v_email,
      crypt(v_pass, gen_salt('bf')),      -- bcrypt, same format Supabase uses
      now(),                              -- confirmed: no email step
      now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', v_name),
      '', '', '', ''
    );

    -- The password grant reads this identity row; without it sign-in fails with
    -- "invalid credentials" even though the user exists.
    insert into auth.identities (
      id, user_id, provider_id, provider, identity_data,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_id, v_id::text, 'email',
      jsonb_build_object(
        'sub', v_id::text,
        'email', v_email,
        'email_verified', true,
        'phone_verified', false
      ),
      now(), now(), now()
    );
  end if;

  -- The signup trigger normally creates this row. Create or promote it either way.
  update public.profiles
  set full_name = v_name,
      role = 'super_admin',
      account_status = 'active',
      updated_at = now()
  where id = v_id;

  if not found then
    insert into public.profiles (id, full_name, role, account_status)
    values (v_id, v_name, 'super_admin', 'active');
  end if;

  insert into public.admin_audit_log (actor_id, actor_name, action, target_id, target_name, detail)
  values (null, 'sql', 'bootstrap_super_admin', v_id, v_name,
          jsonb_build_object('via', 'sql_editor', 'auth_email', v_email));

  -- Fail loudly rather than leave a half-made account.
  select role::text, account_status::text into v_role, v_status
  from public.profiles where id = v_id;
  if v_role <> 'super_admin' or v_status <> 'active' then
    raise exception 'Profile ended up as % / %, expected super_admin / active', v_role, v_status;
  end if;

  select left(encrypted_password, 7) into v_hash from auth.users where id = v_id;
  if v_hash not like '$2%' then
    raise exception 'The password hash was not written correctly (got %). Is pgcrypto installed?', v_hash;
  end if;

  if (select count(*) from auth.identities where user_id = v_id and provider = 'email') <> 1 then
    raise exception 'The email identity row is missing, sign-in would fail.';
  end if;

  raise notice 'Super admin ready. id=%, role=%, status=%', v_id, v_role, v_status;
end $$;

-- Confirm what was created.
select
  p.full_name,
  p.role,
  p.account_status,
  u.email as auth_email,
  u.email_confirmed_at is not null as ready_to_sign_in,
  (select count(*) from auth.identities i where i.user_id = p.id and i.provider = 'email') as email_identities
from public.profiles p
join auth.users u on u.id = p.id
where p.full_name = 'Dodola Ifa Boru Special Boarding School';

-- Reminder: no recovery email is set for this account yet, so the "Forgot
-- password?" flow has nowhere to send a code. After signing in, add one from
-- Super admin -> Accounts (or set it here):
--
--   update public.profiles
--   set recovery_email = 'your.real@email.com'
--   where full_name = 'Dodola Ifa Boru Special Boarding School';
