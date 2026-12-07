-- ---------------------------------------------------------------------------
-- Netlyfly — monochrome role colours
--
-- Adds an optional #RRGGBB colour for the admin-granted custom role. The
-- column is privileged: regular clients can never set it themselves, exactly
-- like custom_role, role and badges.
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists custom_role_color text;

alter table public.profiles drop constraint if exists profiles_custom_role_color_check;
alter table public.profiles add constraint profiles_custom_role_color_check
  check (
    custom_role_color is null
    or custom_role_color ~ '^#[0-9a-fA-F]{6}$'
  );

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

create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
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
