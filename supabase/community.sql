-- Netlyfly community schema (Supabase / Postgres)
-- Safe to run repeatedly: objects are created only when missing and policies
-- are recreated. Run in Supabase → SQL Editor or via the Management API.
--
-- Security model:
--   * the client ships only the publishable (anon) key;
--   * every install signs in anonymously, so auth.uid() identifies the device;
--   * RLS enforces ownership and moderation on the server;
--   * destructive/admin actions are allowed only for admin accounts.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Constants / helpers
-- ---------------------------------------------------------------------------

create sequence if not exists public.community_user_seq start 1;

-- URLs, bare domains and telegram handles are not allowed in public text:
-- such posts are stored but forced into moderation.
create or replace function public.contains_link(txt text)
returns boolean
language sql
immutable
as $$
  select coalesce(txt, '') ~* (
    '(https?://|www\.|t\.me/|tg://|'
    || '[a-z0-9][a-z0-9-]*\.(ru|com|net|org|io|me|tv|gg|app|dev|info|xyz|site|online|pro|link|club|top|su|by|kz|ua|co|cc|ws)([/?#]|\b)|'
    || '@[a-z0-9_]{5,})'
  )
$$;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  number integer not null unique default nextval('public.community_user_seq'),
  device_id text,
  nickname text not null,
  login text,
  avatar text default null,
  avatar_color text not null default 'violet',
  is_guest boolean not null default false,
  role text not null default 'user' check (role in ('user', 'moderator', 'admin')),
  custom_role text,
  custom_role_color text,
  badges text[] not null default '{}',
  granted_version text,
  blocked boolean not null default false,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  last_topic_at timestamptz,
  last_comment_at timestamptz,
  posts integer not null default 0,
  solutions integer not null default 0,
  likes_received integer not null default 0,
  version text,
  os text
);

alter table public.profiles add column if not exists version text;
alter table public.profiles add column if not exists os text;
alter table public.profiles add column if not exists custom_role text;
alter table public.profiles add column if not exists custom_role_color text;

alter table public.profiles drop constraint if exists profiles_custom_role_check;
alter table public.profiles add constraint profiles_custom_role_check
  check (
    custom_role is null
    or (char_length(custom_role) between 2 and 32 and custom_role !~ '[/\\<>]')
  );

alter table public.profiles drop constraint if exists profiles_custom_role_color_check;
alter table public.profiles add constraint profiles_custom_role_color_check
  check (
    custom_role_color is null
    or custom_role_color ~ '^#[0-9a-fA-F]{6}$'
  );

-- The legacy "Новичок" badge is no longer part of the app.
update public.profiles
set badges = array_remove(badges, 'newcomer')
where 'newcomer' = any (badges);
alter table public.profiles add column if not exists is_guest boolean not null default false;
alter table public.profiles add column if not exists login text;
alter table public.profiles alter column avatar drop not null;
alter table public.profiles alter column avatar set default null;

create unique index if not exists profiles_nickname_key on public.profiles (lower(nickname));
create unique index if not exists profiles_login_key
  on public.profiles (lower(login))
  where login is not null;

-- Backfill logins for existing real accounts (admin@… → admin).
update public.profiles p
set login = lower(split_part(u.email, '@', 1))
from auth.users u
where p.id = u.id
  and p.login is null
  and coalesce(p.is_guest, false) = false
  and u.email is not null
  and split_part(u.email, '@', 1) ~ '^[a-z0-9][a-z0-9_.-]{2,23}$';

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

-- Guests are auto-created installs: they exist for online/stat counters and
-- may read, but they cannot publish topics or comments.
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

-- A client-side profile insert may never spoof a real account or a custom
-- number. Server-side inserts (the auth trigger) run as postgres and skip this.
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
    new.custom_role := null;
    new.custom_role_color := null;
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

drop trigger if exists guard_profile_insert on public.profiles;
create trigger guard_profile_insert
  before insert on public.profiles
  for each row execute function public.guard_profile_insert();

-- Create a profile automatically for every new auth user (anonymous installs
-- included). The device id travels in the signup metadata.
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep privileged columns out of reach for regular users.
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
    new.custom_role := old.custom_role;
    new.custom_role_color := old.custom_role_color;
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
  new.custom_role := nullif(trim(new.custom_role), '');
  if new.custom_role is not null then
    if length(new.custom_role) < 2 or length(new.custom_role) > 32 then
      raise exception 'Роль должна быть от 2 до 32 символов';
    end if;
    if new.custom_role ~ '[/\\<>]' then
      raise exception 'Роль содержит недопустимые символы';
    end if;
  end if;
  new.custom_role_color := nullif(trim(new.custom_role_color), '');
  if new.custom_role_color is not null then
    new.custom_role_color := lower(new.custom_role_color);
    if new.custom_role_color !~ '^#[0-9a-f]{6}$' then
      raise exception 'Цвет роли должен быть в формате #RRGGBB';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- A real account can delete the guest it replaced on the same device. The
-- function runs as the owner because auth.users is not exposed to clients.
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

  delete from auth.users
  where id = p_guest
    and coalesce(is_anonymous, false);
end;
$$;

revoke all on function public.delete_guest_account(uuid) from public, anon;
grant execute on function public.delete_guest_account(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Configs (provider presets, split-tunnel exclusions, telegram proxies)
-- ---------------------------------------------------------------------------

create table if not exists public.community_configs (
  id bigint generated always as identity primary key,
  author uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('provider', 'exclusions', 'proxy')),
  title text not null check (char_length(title) between 3 and 90),
  description text not null default '',
  provider text,
  payload jsonb not null default '{}'::jsonb,
  likes integer not null default 0,
  dislikes integer not null default 0,
  applies integer not null default 0,
  is_approved boolean not null default false,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists community_configs_kind_idx on public.community_configs (kind, is_approved);

create table if not exists public.config_votes (
  config_id bigint not null references public.community_configs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (config_id, user_id)
);

create or replace function public.apply_config_vote()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.value = 1 then
      update public.community_configs set likes = likes + 1 where id = new.config_id;
    else
      update public.community_configs set dislikes = dislikes + 1 where id = new.config_id;
    end if;
  elsif tg_op = 'DELETE' then
    if old.value = 1 then
      update public.community_configs set likes = greatest(0, likes - 1) where id = old.config_id;
    else
      update public.community_configs set dislikes = greatest(0, dislikes - 1) where id = old.config_id;
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists config_vote_counts on public.config_votes;
create trigger config_vote_counts
  after insert or delete on public.config_votes
  for each row execute function public.apply_config_vote();

-- ---------------------------------------------------------------------------
-- Discussions
-- ---------------------------------------------------------------------------

create table if not exists public.discussions (
  id bigint generated always as identity primary key,
  author uuid not null references public.profiles (id) on delete cascade,
  category text not null check (category in ('help', 'providers', 'ideas', 'general')),
  title text not null check (char_length(title) between 5 and 120),
  body text not null check (char_length(body) between 5 and 8000),
  image text,
  tags text[] not null default '{}',
  is_approved boolean not null default true,
  is_solved boolean not null default false,
  solved_comment_id bigint,
  likes integer not null default 0,
  views integer not null default 0,
  is_pinned boolean not null default false,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists discussions_feed_idx on public.discussions (is_approved, is_hidden, is_pinned desc, created_at desc);

alter table public.discussions add column if not exists image text;

alter table public.discussions drop constraint if exists discussions_image_check;
alter table public.discussions add constraint discussions_image_check
  check (
    image is null
    or (
      char_length(image) between 1 and 900000
      and image ~ '^data:image/(png|jpeg|jpg|webp);base64,'
    )
  );

create table if not exists public.discussion_likes (
  topic_id bigint not null references public.discussions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (topic_id, user_id)
);

create or replace function public.apply_topic_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.discussions set likes = likes + 1 where id = new.topic_id;
    update public.discussions set is_pinned = true
      where id = new.topic_id and likes >= 10;
    update public.profiles p set likes_received = likes_received + 1
      where p.id = (select author from public.discussions where id = new.topic_id);
  elsif tg_op = 'DELETE' then
    update public.discussions set likes = greatest(0, likes - 1) where id = old.topic_id;
    update public.profiles p set likes_received = greatest(0, likes_received - 1)
      where p.id = (select author from public.discussions where id = old.topic_id);
  end if;
  return null;
end;
$$;

drop trigger if exists topic_like_counts on public.discussion_likes;
create trigger topic_like_counts
  after insert or delete on public.discussion_likes
  for each row execute function public.apply_topic_like();

create table if not exists public.comments (
  id bigint generated always as identity primary key,
  topic_id bigint not null references public.discussions (id) on delete cascade,
  author uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  is_approved boolean not null default true,
  is_answer boolean not null default false,
  likes integer not null default 0,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists comments_topic_idx on public.comments (topic_id, created_at);

create table if not exists public.comment_likes (
  comment_id bigint not null references public.comments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create or replace function public.apply_comment_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.comments set likes = likes + 1 where id = new.comment_id;
  elsif tg_op = 'DELETE' then
    update public.comments set likes = greatest(0, likes - 1) where id = old.comment_id;
  end if;
  return null;
end;
$$;

drop trigger if exists comment_like_counts on public.comment_likes;
create trigger comment_like_counts
  after insert or delete on public.comment_likes
  for each row execute function public.apply_comment_like();

-- Deleting content must decrement the derived counters that were incremented
-- on insert. Otherwise profiles show "phantom" posts after moderation.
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

-- Anti-flood: one topic per 10 minutes, one comment per 15 seconds.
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

drop trigger if exists discussions_rate on public.discussions;
create trigger discussions_rate
  before insert on public.discussions
  for each row execute function public.enforce_post_rate();

drop trigger if exists comments_rate on public.comments;
create trigger comments_rate
  before insert on public.comments
  for each row execute function public.enforce_post_rate();

-- Links (and photos) force moderation instead of blocking the user outright.
-- IMPORTANT: moderation only runs for inserts and for content edits made by a
-- regular user. A moderator approving a post (PATCH is_approved = true) must
-- not have the flag reset by this trigger.
create or replace function public.moderate_links()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  content_changed boolean;
  needs_review boolean;
begin
  if tg_op = 'INSERT' then
    content_changed := true;
  else
    content_changed := false;
  end if;

  if tg_table_name = 'discussions' then
    if tg_op = 'INSERT' then
      needs_review := new.image is not null
        or public.contains_link(new.title)
        or public.contains_link(new.body);
    else
      content_changed := new.title is distinct from old.title
        or new.body is distinct from old.body
        or new.image is distinct from old.image;
      needs_review := new.image is not null
        or public.contains_link(new.title)
        or public.contains_link(new.body);
    end if;

    -- Any topic that carries a photo always waits for a moderator, even when
    -- a staff member publishes it. Content edits by regular users re-arm the
    -- review flag, while staff edits and approvals are left intact.
    if (tg_op = 'INSERT' or (content_changed and not public.is_moderator())) and needs_review then
      new.is_approved := false;
      new.tags := array(select distinct unnest(new.tags || array['needs-review']));
    end if;
    new.updated_at := now();
  elsif tg_table_name = 'comments' then
    if tg_op = 'INSERT' then
      needs_review := public.contains_link(new.body);
      content_changed := true;
      if needs_review then
        new.is_approved := false;
      end if;
    else
      content_changed := new.body is distinct from old.body;
      needs_review := public.contains_link(new.body);
      if content_changed and not public.is_moderator() and needs_review then
        new.is_approved := false;
      end if;
    end if;
  elsif tg_table_name = 'community_configs' then
    if tg_op = 'INSERT' then
      needs_review := public.contains_link(new.title) or public.contains_link(new.description);
      content_changed := true;
      if needs_review then
        new.is_approved := false;
      end if;
    else
      content_changed := new.title is distinct from old.title
        or new.description is distinct from old.description;
      needs_review := public.contains_link(new.title) or public.contains_link(new.description);
      if content_changed and not public.is_moderator() and needs_review then
        new.is_approved := false;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists discussions_links on public.discussions;
create trigger discussions_links
  before insert or update on public.discussions
  for each row execute function public.moderate_links();

drop trigger if exists comments_links on public.comments;
create trigger comments_links
  before insert or update on public.comments
  for each row execute function public.moderate_links();

drop trigger if exists configs_links on public.community_configs;
create trigger configs_links
  before insert or update on public.community_configs
  for each row execute function public.moderate_links();

-- Regular users cannot self-approve/pin/hide content.
create or replace function public.guard_topic_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if not public.is_moderator() then
    new.is_approved := old.is_approved and new.is_approved;
    new.is_pinned := old.is_pinned;
    new.is_hidden := old.is_hidden;
    new.is_solved := old.is_solved;
    new.solved_comment_id := old.solved_comment_id;
    new.likes := old.likes;
    new.views := old.views;
    new.author := old.author;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_topic_update on public.discussions;
create trigger guard_topic_update
  before update on public.discussions
  for each row execute function public.guard_topic_update();

create or replace function public.guard_comment_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if not public.is_moderator() then
    new.is_approved := old.is_approved and new.is_approved;
    new.is_answer := old.is_answer;
    new.is_hidden := old.is_hidden;
    new.likes := old.likes;
    new.author := old.author;
    new.topic_id := old.topic_id;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_comment_update on public.comments;
create trigger guard_comment_update
  before update on public.comments
  for each row execute function public.guard_comment_update();

create or replace function public.guard_config_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if not public.is_moderator() then
    new.is_approved := old.is_approved and new.is_approved;
    new.is_hidden := old.is_hidden;
    new.likes := old.likes;
    new.dislikes := old.dislikes;
    new.applies := old.applies;
    new.author := old.author;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_config_update on public.community_configs;
create trigger guard_config_update
  before update on public.community_configs
  for each row execute function public.guard_config_update();

-- ---------------------------------------------------------------------------
-- Reports / bug reports
-- ---------------------------------------------------------------------------

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('topic', 'comment', 'config')),
  target_id bigint not null,
  reporter uuid not null references public.profiles (id) on delete cascade,
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (target_type, target_id, reporter)
);

create or replace function public.apply_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  total integer;
begin
  select count(*) into total
  from public.reports
  where target_type = new.target_type and target_id = new.target_id;

  if total >= 3 then
    if new.target_type = 'topic' then
      update public.discussions set is_hidden = true where id = new.target_id;
    elsif new.target_type = 'comment' then
      update public.comments set is_hidden = true where id = new.target_id;
    else
      update public.community_configs set is_hidden = true where id = new.target_id;
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists report_threshold on public.reports;
create trigger report_threshold
  after insert on public.reports
  for each row execute function public.apply_report();

create table if not exists public.bug_reports (
  id bigint generated always as identity primary key,
  author uuid references public.profiles (id) on delete set null,
  message text not null check (char_length(message) between 5 and 4000),
  version text,
  os text,
  module text,
  log_tail text,
  contact text,
  status text not null default 'new' check (status in ('new', 'in_progress', 'fixed', 'rejected')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Roadmap
-- ---------------------------------------------------------------------------

create table if not exists public.feature_requests (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 3 and 120),
  description text not null default '',
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'done', 'rejected')),
  votes integer not null default 0,
  is_approved boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.feature_votes (
  request_id bigint not null references public.feature_requests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (request_id, user_id)
);

create or replace function public.apply_feature_vote()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.feature_requests set votes = votes + 1 where id = new.request_id;
  elsif tg_op = 'DELETE' then
    update public.feature_requests set votes = greatest(0, votes - 1) where id = old.request_id;
  end if;
  return null;
end;
$$;

drop trigger if exists feature_vote_counts on public.feature_votes;
create trigger feature_vote_counts
  after insert or delete on public.feature_votes
  for each row execute function public.apply_feature_vote();

-- ---------------------------------------------------------------------------
-- Announcements / global settings
-- ---------------------------------------------------------------------------

create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('announcement', 'ad')),
  body text not null check (char_length(body) between 1 and 1000),
  image text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.announcements add column if not exists image text;

alter table public.announcements drop constraint if exists announcements_image_check;
alter table public.announcements add constraint announcements_image_check
  check (
    image is null
    or (
      char_length(image) between 1 and 1200000
      and image ~ '^data:image/(png|jpeg|jpg|webp);base64,'
    )
  );

create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  grant_all_version text,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

create or replace function public.community_stats()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'total', (select count(*) from public.profiles),
    'online', (select count(*) from public.profiles where last_seen > now() - interval '5 minutes'),
    'configs', (select count(*) from public.community_configs where is_approved and not is_hidden),
    'topics', (select count(*) from public.discussions where is_approved and not is_hidden),
    'solved', (select count(*) from public.discussions where is_approved and not is_hidden and is_solved)
  )
$$;

create or replace function public.touch_presence(p_version text default null, p_os text default null)
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
  set last_seen = now(),
      version = coalesce(p_version, version),
      os = coalesce(p_os, os)
  where id = auth.uid()
$$;

create or replace function public.increment_views(p_topic bigint)
returns void
language sql
security definer
set search_path = public
as $$
  update public.discussions set views = views + 1 where id = p_topic
$$;

create or replace function public.mark_solution(p_topic bigint, p_comment bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.discussions;
  c public.comments;
begin
  select * into t from public.discussions where id = p_topic;
  select * into c from public.comments where id = p_comment and topic_id = p_topic;
  if t.id is null or c.id is null then
    raise exception 'Тема или комментарий не найдены';
  end if;
  if auth.uid() <> t.author and not public.is_moderator() then
    raise exception 'Только автор темы или модератор может отметить решение';
  end if;
  update public.comments set is_answer = false where topic_id = p_topic;
  update public.comments set is_answer = true where id = p_comment;
  update public.discussions
    set is_solved = true, solved_comment_id = p_comment
    where id = p_topic;
end;
$$;

create or replace function public.increment_config_applies(p_config bigint)
returns void
language sql
security definer
set search_path = public
as $$
  update public.community_configs set applies = applies + 1 where id = p_config
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.community_configs enable row level security;
alter table public.config_votes enable row level security;
alter table public.discussions enable row level security;
alter table public.discussion_likes enable row level security;
alter table public.comments enable row level security;
alter table public.comment_likes enable row level security;
alter table public.reports enable row level security;
alter table public.bug_reports enable row level security;
alter table public.feature_requests enable row level security;
alter table public.feature_votes enable row level security;
alter table public.announcements enable row level security;
alter table public.app_settings enable row level security;

-- profiles
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (true);
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert with check (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles for delete using (public.is_admin());

-- configs
drop policy if exists configs_read on public.community_configs;
create policy configs_read on public.community_configs for select
  using ((is_approved and not is_hidden) or author = auth.uid() or public.is_moderator());
drop policy if exists configs_insert on public.community_configs;
create policy configs_insert on public.community_configs for insert
  with check (author = auth.uid());
drop policy if exists configs_update on public.community_configs;
create policy configs_update on public.community_configs for update
  using (author = auth.uid() or public.is_moderator())
  with check (author = auth.uid() or public.is_moderator());
drop policy if exists configs_delete on public.community_configs;
create policy configs_delete on public.community_configs for delete
  using (author = auth.uid() or public.is_admin());

-- config votes
drop policy if exists config_votes_read on public.config_votes;
create policy config_votes_read on public.config_votes for select using (true);
drop policy if exists config_votes_insert on public.config_votes;
create policy config_votes_insert on public.config_votes for insert with check (user_id = auth.uid());
drop policy if exists config_votes_delete on public.config_votes;
create policy config_votes_delete on public.config_votes for delete using (user_id = auth.uid());

-- discussions
drop policy if exists discussions_read on public.discussions;
create policy discussions_read on public.discussions for select
  using ((is_approved and not is_hidden) or author = auth.uid() or public.is_moderator());
drop policy if exists discussions_insert on public.discussions;
create policy discussions_insert on public.discussions for insert
  with check (author = auth.uid() and not public.is_guest());
drop policy if exists discussions_update on public.discussions;
create policy discussions_update on public.discussions for update
  using (author = auth.uid() or public.is_moderator())
  with check (author = auth.uid() or public.is_moderator());
drop policy if exists discussions_delete on public.discussions;
create policy discussions_delete on public.discussions for delete
  using (author = auth.uid() or public.is_admin());

-- topic likes
drop policy if exists discussion_likes_read on public.discussion_likes;
create policy discussion_likes_read on public.discussion_likes for select using (true);
drop policy if exists discussion_likes_insert on public.discussion_likes;
create policy discussion_likes_insert on public.discussion_likes for insert with check (user_id = auth.uid());
drop policy if exists discussion_likes_delete on public.discussion_likes;
create policy discussion_likes_delete on public.discussion_likes for delete using (user_id = auth.uid());

-- comments
drop policy if exists comments_read on public.comments;
create policy comments_read on public.comments for select
  using ((is_approved and not is_hidden) or author = auth.uid() or public.is_moderator());
drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert
  with check (author = auth.uid() and not public.is_guest());
drop policy if exists comments_update on public.comments;
create policy comments_update on public.comments for update
  using (author = auth.uid() or public.is_moderator())
  with check (author = auth.uid() or public.is_moderator());
drop policy if exists comments_delete on public.comments;
create policy comments_delete on public.comments for delete
  using (author = auth.uid() or public.is_admin());

-- comment likes
drop policy if exists comment_likes_read on public.comment_likes;
create policy comment_likes_read on public.comment_likes for select using (true);
drop policy if exists comment_likes_insert on public.comment_likes;
create policy comment_likes_insert on public.comment_likes for insert with check (user_id = auth.uid());
drop policy if exists comment_likes_delete on public.comment_likes;
create policy comment_likes_delete on public.comment_likes for delete using (user_id = auth.uid());

-- reports
drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports for insert with check (reporter = auth.uid());
drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports for select using (public.is_moderator());
drop policy if exists reports_delete on public.reports;
create policy reports_delete on public.reports for delete using (public.is_admin());

-- bug reports
drop policy if exists bug_reports_insert on public.bug_reports;
create policy bug_reports_insert on public.bug_reports for insert with check (author = auth.uid());
drop policy if exists bug_reports_read on public.bug_reports;
create policy bug_reports_read on public.bug_reports for select using (public.is_moderator());
drop policy if exists bug_reports_read_own on public.bug_reports;
create policy bug_reports_read_own on public.bug_reports for select using (author = auth.uid());
drop policy if exists bug_reports_update on public.bug_reports;
create policy bug_reports_update on public.bug_reports for update using (public.is_moderator()) with check (public.is_moderator());

-- roadmap
drop policy if exists feature_requests_read on public.feature_requests;
create policy feature_requests_read on public.feature_requests for select using (is_approved or public.is_moderator());
drop policy if exists feature_requests_write on public.feature_requests;
create policy feature_requests_write on public.feature_requests for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists feature_votes_read on public.feature_votes;
create policy feature_votes_read on public.feature_votes for select using (true);
drop policy if exists feature_votes_insert on public.feature_votes;
create policy feature_votes_insert on public.feature_votes for insert with check (user_id = auth.uid());
drop policy if exists feature_votes_delete on public.feature_votes;
create policy feature_votes_delete on public.feature_votes for delete using (user_id = auth.uid());

-- announcements
drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select using (active or public.is_moderator());
drop policy if exists announcements_write on public.announcements;
create policy announcements_write on public.announcements for all using (public.is_moderator()) with check (public.is_moderator());

-- app settings
drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select using (true);
drop policy if exists app_settings_write on public.app_settings;
create policy app_settings_write on public.app_settings for update using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

grant usage on schema public to authenticated;
-- Only signed-in installs (including anonymous auth) may touch community data.
-- The publishable key alone has no table or function access.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from public, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- One-time cleanup for rows written before device ids were hashed.
update public.profiles
set device_id = encode(extensions.digest(device_id, 'sha256'), 'hex')
where device_id is not null and device_id !~ '^[0-9a-f]{64}$';

-- ---------------------------------------------------------------------------
-- Seed: official presets, roadmap and welcome announcement
-- ---------------------------------------------------------------------------

do $$
declare
  owner uuid;
  tid bigint;
  cid bigint;
begin
  -- Official content belongs to the first admin account, when one exists.
  -- No account ids are hard-coded, so this script is portable across projects.
  select p.id into owner
  from public.profiles p
  where p.role = 'admin'
  order by p.created_at asc
  limit 1;

  if owner is not null then
    if not exists (
      select 1 from public.community_configs where title = 'Zapret: general.bat (универсальный)'
    ) then
    insert into public.community_configs (author, kind, title, description, provider, payload, is_approved)
    values (
      owner, 'provider',
      'Zapret: general.bat (универсальный)',
      'Базовый профиль Flowseal, который работает у большинства провайдеров. Включается в один клик.',
      'Универсальный',
      '{"strategy": "general.bat", "allTraffic": false}'::jsonb,
      true
    );
  end if;

  if not exists (select 1 from public.community_configs where title = 'WARP: быстрые IPv4-эндпоинты') then
    insert into public.community_configs (author, kind, title, description, provider, payload, is_approved)
    values (
      owner, 'provider',
      'WARP: быстрые IPv4-эндпоинты',
      'Подборка стабильных IPv4-эндпоинтов Cloudflare WARP (порт 2408). Применяется к текущему профилю.',
      'Cloudflare',
      '{"hosts": ["162.159.192.1", "162.159.193.1", "188.114.96.1", "188.114.97.1"], "port": 2408}'::jsonb,
      true
    );
  end if;

  if not exists (select 1 from public.community_configs where title = 'Игры: CS2, Valorant, Dota 2') then
    insert into public.community_configs (author, kind, title, description, provider, payload, is_approved)
    values (
      owner, 'exclusions',
      'Игры: CS2, Valorant, Dota 2',
      'Домены игр и лаунчеров, которые ломаются в режиме «Весь трафик». Добавляются в исключения.',
      'Игры',
      '{"domains": ["steampowered.com", "steamcommunity.com", "api.steampowered.com", "valvesoftware.com", "counter-strike.net", "dota2.com", "playvalorant.com", "riotgames.com", "riotcdn.net", "leagueoflegends.com", "epicgames.com", "battle.net", "blizzard.com", "ea.com", "ubisoft.com"], "ips": []}'::jsonb,
      true
    );
  end if;

  if not exists (select 1 from public.community_configs where title = 'Банки и Госуслуги') then
    insert into public.community_configs (author, kind, title, description, provider, payload, is_approved)
    values (
      owner, 'exclusions',
      'Банки и Госуслуги',
      'Исключения для банков, налоговой, Госуслуг и операторов связи — чтобы VPN не блокировал вход.',
      'Банки',
      '{"domains": ["gosuslugi.ru", "esia.gosuslugi.ru", "nalog.gov.ru", "mos.ru", "mosreg.ru", "emias.info", "sberbank.ru", "online.sberbank.ru", "sber.ru", "tbank.ru", "tinkoff.ru", "alfabank.ru", "vtb.ru", "gazprombank.ru", "raiffeisen.ru", "psbank.ru", "mkb.ru", "pochta.ru"], "ips": []}'::jsonb,
      true
    );
    end if;
  end if;

  if not exists (select 1 from public.feature_requests where title = 'Автообновление стратегий Zapret по расписанию') then
    insert into public.feature_requests (title, description, status)
    values ('Автообновление стратегий Zapret по расписанию', 'Раз в неделю проверять новые стратегии Flowseal и предлагать обновление.', 'planned');
  end if;

  if not exists (select 1 from public.feature_requests where title = 'Подписка на конфиги сообщества') then
    insert into public.feature_requests (title, description, status)
    values ('Подписка на конфиги сообщества', 'Автоматически подтягивать топ-конфиги под вашего провайдера.', 'planned');
  end if;

  if not exists (select 1 from public.feature_requests where title = 'Поддержка IPv6 в WARP') then
    insert into public.feature_requests (title, description, status)
    values ('Поддержка IPv6 в WARP', 'Полноценный IPv6 внутри туннеля и в split-tunneling.', 'in_progress');
  end if;

  if not exists (select 1 from public.announcements where body like 'Добро пожаловать%') then
    insert into public.announcements (kind, body, active)
    values ('announcement', 'Добро пожаловать в сообщество Netlyfly! Делитесь конфигами, задавайте вопросы и голосуйте за новые функции.', true);
  end if;

  if owner is not null and not exists (select 1 from public.discussions where title = 'Добро пожаловать в обсуждения') then
    insert into public.discussions (author, category, title, body, tags, is_approved, is_solved)
    values (
      owner,
      'general',
      'Добро пожаловать в обсуждения',
      'Здесь можно задать вопрос, рассказать о своём провайдере, предложить идею или просто поговорить. Ссылки в сообщениях запрещены — такие темы автоматически уходят на модерацию.',
      array['правила'],
      true,
      true
    )
    returning id into tid;

    insert into public.comments (topic_id, author, body, is_approved, is_answer)
    values (
      tid,
      owner,
      'Коротко о правилах: уважайте друг друга, не публикуйте ссылки и вредоносные сборки, отмечайте полезные ответы кнопкой «Это помогло».',
      true,
      true
    )
    returning id into cid;

    update public.discussions set solved_comment_id = cid where id = tid;
  end if;
end;
$$;

notify pgrst, 'reload schema';
