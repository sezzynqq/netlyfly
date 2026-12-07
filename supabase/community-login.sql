-- Login-based community accounts.
--
-- Supabase Auth still expects an email address, so the client registers with
-- a synthetic address: <login>@netlyfly.com. The human-facing login lives in
-- public.profiles so it can be shown and searched without exposing auth data.
--
-- Safe to run more than once.

alter table public.profiles add column if not exists login text;

-- One login per account, case-insensitive. Guests have no login.
create unique index if not exists profiles_login_key
  on public.profiles (lower(login))
  where login is not null;

-- Backfill existing real accounts from their auth email prefix (admin@… → admin).
update public.profiles p
set login = lower(split_part(u.email, '@', 1))
from auth.users u
where p.id = u.id
  and p.login is null
  and coalesce(p.is_guest, false) = false
  and u.email is not null
  and split_part(u.email, '@', 1) ~ '^[a-z0-9][a-z0-9_.-]{2,23}$';

-- Admin checks rely on the role column only. No hard-coded account ids.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
  )
$$;

create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('admin', 'moderator')
  )
$$;

create or replace function public.guard_profile_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user not in ('postgres', 'service_role', 'supabase_admin') then
    new.is_guest := coalesce(
      (select u.is_anonymous from auth.users u where u.id = new.id),
      true
    );
    new.number := nextval('public.community_user_seq');
    new.role := 'user';
    new.badges := '{}';
    new.blocked := false;
    new.posts := 0;
    new.solutions := 0;
    new.likes_received := 0;
  end if;

  new.login := nullif(lower(trim(new.login)), '');
  if coalesce(new.is_guest, false) then
    new.login := null;
  end if;
  if new.login is not null and new.login !~ '^[a-z0-9][a-z0-9_.-]{2,23}$' then
    raise exception 'Логин должен быть от 3 до 24 символов: латиница, цифры, точка, дефис или подчёркивание';
  end if;

  if new.avatar is not null and btrim(new.avatar) = '' then
    new.avatar := null;
  end if;
  if new.avatar is not null then
    if length(new.avatar) > 220000 or new.avatar !~ '^data:image/(png|jpeg|jpg|webp);base64,' then
      raise exception 'Аватар должен быть изображением PNG, JPEG или WebP';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
  nick text;
  raw_device text;
  raw_login text;
begin
  n := nextval('public.community_user_seq');
  nick := coalesce(nullif(trim(new.raw_user_meta_data ->> 'nickname'), ''), 'Гость-' || lpad(n::text, 4, '0'));
  if length(nick) < 2 or length(nick) > 24 or nick ~ '[/\\<>]' then
    nick := 'Гость-' || lpad(n::text, 4, '0');
  end if;

  raw_device := nullif(trim(new.raw_user_meta_data ->> 'device_id'), '');
  raw_login := nullif(lower(trim(new.raw_user_meta_data ->> 'login')), '');
  if coalesce(new.is_anonymous, false) then
    raw_login := null;
  elsif raw_login is null and new.email is not null then
    raw_login := lower(split_part(new.email, '@', 1));
  end if;
  if raw_login is not null and raw_login !~ '^[a-z0-9][a-z0-9_.-]{2,23}$' then
    raw_login := null;
  end if;

  insert into public.profiles (id, number, device_id, nickname, is_guest, login)
  values (
    new.id,
    n,
    case when raw_device is null then null else encode(extensions.digest(raw_device, 'sha256'), 'hex') end,
    nick,
    coalesce(new.is_anonymous, false),
    raw_login
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Counter/maintenance functions run as the table owner; they must be able
  -- to touch derived columns that regular users cannot.
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if not public.is_admin() then
    new.id := old.id;
    new.number := old.number;
    new.device_id := old.device_id;
    new.role := old.role;
    new.badges := old.badges;
    new.blocked := old.blocked;
    new.granted_version := old.granted_version;
    new.posts := old.posts;
    new.solutions := old.solutions;
    new.likes_received := old.likes_received;
    new.created_at := old.created_at;
  end if;
  new.is_guest := old.is_guest;
  new.login := old.login;

  new.nickname := trim(new.nickname);
  if length(new.nickname) < 2 or length(new.nickname) > 24 then
    raise exception 'Никнейм должен быть от 2 до 24 символов';
  end if;
  if new.nickname ~ '[/\\<>]' then
    raise exception 'Никнейм содержит недопустимые символы';
  end if;

  if new.number is null or new.number < 1 or new.number > 999999 then
    raise exception 'ID должен быть числом от 1 до 999999';
  end if;

  if new.avatar is not null and btrim(new.avatar) = '' then
    new.avatar := null;
  end if;
  if new.avatar is not null then
    if length(new.avatar) > 220000 or new.avatar !~ '^data:image/(png|jpeg|jpg|webp);base64,' then
      raise exception 'Аватар должен быть изображением PNG, JPEG или WebP';
    end if;
  end if;
  return new;
end;
$$;
