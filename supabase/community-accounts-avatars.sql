-- Accounts, avatars and counter cleanup for the Netlyfly community.
-- Safe to run repeatedly. Apply in Supabase → SQL Editor or via the
-- Management API before shipping a build that uses it.

-- ---------------------------------------------------------------------------
-- 1. Guest flag + nullable image avatar
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_guest boolean not null default false;

alter table public.profiles
  alter column avatar drop not null;

alter table public.profiles
  alter column avatar set default null;

-- The old emoji/classic avatars are retired. Only uploaded image data URLs
-- remain; everything else falls back to the built-in silhouette in the UI.
update public.profiles
set avatar = null
where avatar is not null
  and avatar <> ''
  and avatar not like 'data:image/%';

update public.profiles p
set is_guest = coalesce(u.is_anonymous, false)
from auth.users u
where u.id = p.id;

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

-- True when the caller is an anonymous (auto-created) install. Used by RLS
-- and the posting trigger so guests can read but cannot publish.
create or replace function public.is_guest()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_guest from public.profiles p where p.id = auth.uid()),
    true
  )
$$;

-- Anonymous profiles may only be created as guests, no matter what the client
-- sends. The number is always allocated on the server.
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

drop trigger if exists guard_profile_insert on public.profiles;
create trigger guard_profile_insert
  before insert on public.profiles
  for each row execute function public.guard_profile_insert();

-- ---------------------------------------------------------------------------
-- 3. New auth users: remember whether they are guests, accept a nickname
-- ---------------------------------------------------------------------------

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
begin
  n := nextval('public.community_user_seq');
  nick := coalesce(nullif(trim(new.raw_user_meta_data ->> 'nickname'), ''), 'Гость-' || lpad(n::text, 4, '0'));
  if length(nick) < 2 or length(nick) > 24 or nick ~ '[/\\<>]' then
    nick := 'Гость-' || lpad(n::text, 4, '0');
  end if;
  raw_device := nullif(trim(new.raw_user_meta_data ->> 'device_id'), '');
  insert into public.profiles (id, number, device_id, nickname, is_guest)
  values (
    new.id,
    n,
    case when raw_device is null then null else encode(extensions.digest(raw_device, 'sha256'), 'hex') end,
    nick,
    coalesce(new.is_anonymous, false)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Profile update guard: protect guest flag and validate avatar/number
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- 5. Delete the guest profile after the real account signs in
-- ---------------------------------------------------------------------------

create or replace function public.delete_guest_account(p_guest uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.profiles;
  guest public.profiles;
begin
  if auth.uid() is null or p_guest is null or p_guest = auth.uid() then
    return;
  end if;

  select * into me from public.profiles where id = auth.uid();
  select * into guest from public.profiles where id = p_guest;

  if me.id is null or me.is_guest then
    raise exception 'Гостевой профиль может удалить только зарегистрированный аккаунт';
  end if;
  if guest.id is null or not guest.is_guest then
    return;
  end if;
  if me.device_id is null or guest.device_id is null or me.device_id <> guest.device_id then
    raise exception 'Гостевой профиль принадлежит другому устройству';
  end if;

  -- Cascades remove the guest profile and anything it owned.
  delete from auth.users
  where id = p_guest
    and coalesce(is_anonymous, false);
end;
$$;

revoke all on function public.delete_guest_account(uuid) from public, anon;
grant execute on function public.delete_guest_account(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Posting requires a real account (server-side, not only UI)
-- ---------------------------------------------------------------------------

create or replace function public.enforce_post_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  prof public.profiles;
begin
  select * into prof from public.profiles where id = new.author for update;
  if prof.id is null then
    raise exception 'Профиль не найден';
  end if;
  if prof.is_guest then
    raise exception 'Войдите в аккаунт, чтобы публиковать темы и комментарии';
  end if;
  if prof.blocked then
    raise exception 'Аккаунт заблокирован администратором';
  end if;

  if tg_table_name = 'discussions' then
    if prof.last_topic_at is not null and prof.last_topic_at > now() - interval '10 minutes' then
      raise exception 'Слишком часто: новую тему можно создавать раз в 10 минут';
    end if;
    update public.profiles set last_topic_at = now(), posts = posts + 1 where id = new.author;
  else
    if prof.last_comment_at is not null and prof.last_comment_at > now() - interval '15 seconds' then
      raise exception 'Слишком часто: комментарий можно писать раз в 15 секунд';
    end if;
    update public.profiles set last_comment_at = now(), posts = posts + 1 where id = new.author;
  end if;
  return new;
end;
$$;

drop policy if exists discussions_insert on public.discussions;
create policy discussions_insert on public.discussions for insert
  with check (author = auth.uid() and not public.is_guest());

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert
  with check (author = auth.uid() and not public.is_guest());

-- ---------------------------------------------------------------------------
-- 7. Deleting content keeps profile counters honest
-- ---------------------------------------------------------------------------

create or replace function public.sync_profile_counters_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'discussions' then
    update public.profiles
    set posts = greatest(0, posts - 1),
        likes_received = greatest(0, likes_received - coalesce(old.likes, 0))
    where id = old.author;
  elsif tg_table_name = 'comments' then
    update public.profiles
    set posts = greatest(0, posts - 1)
    where id = old.author;
  end if;
  return null;
end;
$$;

drop trigger if exists discussions_delete_counters on public.discussions;
create trigger discussions_delete_counters
  after delete on public.discussions
  for each row execute function public.sync_profile_counters_on_delete();

drop trigger if exists comments_delete_counters on public.comments;
create trigger comments_delete_counters
  after delete on public.comments
  for each row execute function public.sync_profile_counters_on_delete();

-- One-time recount, removes the "phantom" counters from older builds.
with actual as (
  select
    p.id,
    (select count(*) from public.discussions d where d.author = p.id) +
      (select count(*) from public.comments c where c.author = p.id) as posts,
    (select count(*)
       from public.discussion_likes l
       join public.discussions d on d.id = l.topic_id
      where d.author = p.id) as likes_received,
    (select count(*)
       from public.discussions d
       join public.comments c on c.id = d.solved_comment_id
      where d.is_solved and c.author = p.id) as solutions
  from public.profiles p
)
update public.profiles p
set posts = actual.posts,
    likes_received = actual.likes_received,
    solutions = actual.solutions
from actual
where p.id = actual.id;

-- The canonical schema (community.sql) owns seeding. This migration deliberately
-- creates no profile rows and references no specific account.
