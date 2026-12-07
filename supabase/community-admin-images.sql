-- Migration: custom display roles, topic/announcement photos, "Новичок"
-- removal and the moderation fix that lets staff approvals stick.
--
-- Idempotent: safe to run on the live project more than once.

alter table public.profiles add column if not exists custom_role text;

alter table public.profiles drop constraint if exists profiles_custom_role_check;
alter table public.profiles add constraint profiles_custom_role_check
  check (
    custom_role is null
    or (char_length(custom_role) between 2 and 32 and custom_role !~ '[/\\<>]')
  );

update public.profiles
set badges = array_remove(badges, 'newcomer')
where 'newcomer' = any (badges);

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

-- Regular signups can never pick their own display role or an official role.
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
  return new;
end;
$$;

-- Links (and photos) force moderation instead of blocking the user outright.
-- Only inserts and content edits by regular users are auto-moderated, so a
-- moderator's approval PATCH is never reverted by this trigger.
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

notify pgrst, 'reload schema';
