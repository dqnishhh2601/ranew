-- Ranew release: Yishun demo identity, approximate-area map, per-purpose photo crops, guest sandbox.
-- Forward-only and safe to run on a database that already holds real neighbourhoods: every data change
-- below is limited to rows flagged is_demo and keyed on stable identifiers.

-- ───────────────────────── stable identifiers and map configuration ─────────────────────────
alter table public.neighbourhoods
  add column slug text unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  -- A missing feed record is only a prompt after this local hour (demo default: noon). Before it, it is information.
  add column feed_check_hour smallint not null default 12 check (feed_check_hour between 0 and 23);

alter table public.zones
  add column slug text check (slug ~ '^[a-z0-9-]{2,40}$'),
  -- A predetermined centre for the whole broad zone, chosen once from public geography. It is never derived
  -- from where a cat was seen, so nothing plotted on the map can reveal an exact spot.
  add column map_lon double precision check (map_lon between -180 and 180),
  add column map_lat double precision check (map_lat between -90 and 90),
  add column map_hidden boolean not null default false,
  add constraint zones_centre_pair check ((map_lon is null) = (map_lat is null));
create unique index zones_slug_key on public.zones (neighbourhood_id, slug) where slug is not null;

alter table public.cats
  add column demo_key text check (demo_key ~ '^[a-z0-9-]{2,40}$'),
  add column map_hidden boolean not null default false;      -- a moderator can keep a vulnerable cat off the map
create unique index cats_demo_key on public.cats (neighbourhood_id, demo_key) where demo_key is not null;

-- The broad area a direct sighting was made in. Only this, the event time and the zone's fixed centre feed the map.
alter table public.care_logs
  add column zone_id uuid,
  add constraint care_logs_zone_fk foreign key (zone_id, neighbourhood_id) references public.zones (id, neighbourhood_id);
create index care_logs_sighting_idx on public.care_logs (cat_id, occurred_at desc) where voided_at is null and zone_id is not null;

grant insert (zone_id) on public.care_logs to ranew_app;
grant update (zone_id) on public.care_logs to ranew_app;

-- ───────────────────────── photo crops and derivatives ─────────────────────────
alter table public.photos
  add column medium_key text unique,
  -- Editable focal points per purpose: {"avatar":{"x":0..1,"y":0..1,"size":0.1..1},"card":{"x":0..1,"y":0..1}}
  add column focal jsonb check (focal is null or jsonb_typeof(focal) = 'object');
grant insert (medium_key, focal) on public.photos to ranew_app;

create or replace function auth.known_object_keys() returns table (object_key text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select p.object_key from public.photos p
  union all select p.thumb_key from public.photos p
  union all select p.medium_key from public.photos p where p.medium_key is not null
  union all select e.object_key from public.report_evidence e
$$;

create function app.valid_focal(f jsonb) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select f is null or (
    jsonb_typeof(f -> 'avatar') = 'object'
    and (f #>> '{avatar,x}')::numeric between 0 and 1 and (f #>> '{avatar,y}')::numeric between 0 and 1
    and (f #>> '{avatar,size}')::numeric between 0.1 and 1
    and (f -> 'card' is null or ((f #>> '{card,x}')::numeric between 0 and 1 and (f #>> '{card,y}')::numeric between 0 and 1))
  )
$$;

-- The photo's owner, a moderator, or whoever added the cat it portrays may adjust the crop. Returns the storage
-- keys so the server can rebuild the small derivative; the caller never chooses a key.
create function api.set_photo_focal(p_photo uuid, p_focal jsonb)
returns table (object_key text, thumb_key text)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  ph public.photos;
begin
  if not app.valid_focal(p_focal) then perform app.fail('RN422', 'That crop is not valid'); end if;
  select * into ph from public.photos where id = p_photo and neighbourhood_id = n and visibility <> 'removed' for update;
  if not found then perform app.fail('RN404', 'That photo is not available'); end if;
  if not (ph.owner_id = app.uid() or app.is_mod()
          or exists (select 1 from public.cats c where c.id = ph.cat_id and c.created_by = app.uid())) then
    perform app.fail('RN403', 'Only the photo''s owner, the person who added this cat, or a moderator can change the crop');
  end if;
  update public.photos set focal = p_focal where id = p_photo;
  return query select ph.object_key, ph.thumb_key;
end $$;

create function api.set_cat_map_hidden(p_cat uuid, p_hidden boolean, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_moderator();
begin
  update public.cats set map_hidden = p_hidden where id = p_cat and neighbourhood_id = n;
  if not found then perform app.fail('RN404', 'That cat is not in your neighbourhood'); end if;
  perform api.audit(n, case when p_hidden then 'cat.map_hidden' else 'cat.map_shown' end, 'cat', p_cat,
                    jsonb_build_object('reason', left(coalesce(p_reason, ''), 200)));
end $$;

-- ───────────────────────── guest demo identity ─────────────────────────
-- A guest is a server-issued, expiring account that can read one fictional demo neighbourhood and write
-- only into its own private sandbox of care logs. It holds no membership, so it never appears in member
-- lists and can never be verified or made a moderator.
alter table auth.users add column is_guest boolean not null default false;

create table auth.guests (
  user_id          uuid primary key references auth.users on delete cascade,
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null
);
alter table auth.guests enable row level security;      -- no policies: reachable only through the functions below
create index guests_expiry_idx on auth.guests (expires_at);

create function app.is_guest() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((select u.is_guest from auth.users u where u.id = app.uid()), false)
$$;

-- A guest's neighbourhood can only ever be one flagged is_demo.
create or replace function app.nid() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(
    (select m.neighbourhood_id from public.memberships m where m.user_id = app.uid() and m.status = 'active'),
    (select g.neighbourhood_id
       from auth.guests g join public.neighbourhoods n on n.id = g.neighbourhood_id and n.is_demo
      where g.user_id = app.uid() and g.expires_at > now()))
$$;
grant execute on function app.is_guest() to ranew_app;

-- Sandbox rows: visible to, and editable by, the guest who wrote them and nobody else.
alter table public.care_logs add column sandbox_owner uuid references auth.users on delete cascade;
create index care_logs_sandbox_idx on public.care_logs (sandbox_owner) where sandbox_owner is not null;

create function app.sandbox_stamp() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    new.sandbox_owner := old.sandbox_owner;
  elsif app.uid() is not null then
    new.sandbox_owner := case when app.is_guest() then app.uid() else null end;
  end if;
  return new;
end $$;
create trigger sandbox_stamp before insert or update on public.care_logs for each row execute function app.sandbox_stamp();

create policy sandbox_read on public.care_logs as restrictive for select
  using (sandbox_owner is null or sandbox_owner = (select app.uid()));
create policy sandbox_add on public.care_logs as restrictive for insert
  with check ((sandbox_owner is null and not (select app.is_guest()))
              or (sandbox_owner = (select app.uid()) and (select app.is_guest())));
create policy sandbox_edit on public.care_logs as restrictive for update
  using (sandbox_owner is null or sandbox_owner = (select app.uid()))
  with check ((sandbox_owner is null and not (select app.is_guest()))
              or (sandbox_owner = (select app.uid()) and (select app.is_guest())));
-- A correction history row is only visible when its log is.
create policy follows_log on public.care_log_revisions as restrictive for select
  using (exists (select 1 from public.care_logs l where l.id = log_id));

-- Everything else a signed-in person can write is closed to guests by the database itself.
do $$
declare t text; cmd text;
begin
  for t, cmd in
    select * from (values
      ('profiles', 'update'), ('cats', 'insert'), ('cats', 'update'), ('cat_locations', 'insert'), ('cat_locations', 'update'),
      ('follow_ups', 'insert'), ('photos', 'insert'), ('photos', 'update'), ('photo_likes', 'insert'), ('photo_likes', 'delete'),
      ('reports', 'insert'), ('report_locations', 'insert'), ('report_evidence', 'insert'), ('report_evidence', 'update'),
      ('report_evidence', 'delete')) v(t, cmd)
  loop
    if cmd = 'insert' then
      execute format('create policy no_guest_insert on public.%I as restrictive for insert with check (not (select app.is_guest()))', t);
    else
      execute format('create policy no_guest_%s on public.%I as restrictive for %s using (not (select app.is_guest()))', cmd, t, cmd);
    end if;
  end loop;
end $$;
-- Exact spots stay closed to guests even if a verification flag were ever set by mistake.
create policy no_guest_read on public.cat_locations as restrictive for select using (not (select app.is_guest()));

-- Sandbox writes are private, so they do not wake other people's screens.
create or replace function app.bump_revision() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid;
  rec jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if tg_table_name = 'photo_likes' then
    select p.neighbourhood_id into n from public.photos p where p.id = (rec ->> 'photo_id')::uuid;
  else
    n := (rec ->> 'neighbourhood_id')::uuid;
  end if;
  if tg_table_name = 'photos' and tg_op <> 'DELETE' then
    if to_jsonb(new) ->> 'purpose' = 'identify' then
      return null;                                 -- private matching uploads are not shared activity
    end if;
  end if;
  if tg_table_name = 'care_logs' and rec ->> 'sandbox_owner' is not null then
    return null;                                   -- a guest's sandbox is not shared activity
  end if;
  update public.neighbourhood_revisions set revision = revision + 1, updated_at = now() where neighbourhood_id = n;
  return null;
end $$;

-- Readers (members and guests) versus members. Every privileged api.* function already calls
-- api.require_member(), so tightening it here closes all of them to guests at once.
create function api.require_reader() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid;
begin
  if app.uid() is null then perform app.fail('RN401', 'Sign in to continue'); end if;
  n := app.nid();
  if n is null then perform app.fail('RN403', 'Join a neighbourhood first'); end if;
  return n;
end $$;

create or replace function api.require_member() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_reader();
begin
  if app.is_guest() then perform app.fail('RN403', 'Guests can look around and try a practice log. Log in as a caretaker to do this.'); end if;
  return n;
end $$;
grant execute on function api.require_reader(), api.set_photo_focal(uuid, jsonb), api.set_cat_map_hidden(uuid, boolean, text) to ranew_app;

-- Old profile links keep working for guests too (read-only).
create or replace function api.resolve_cat(p_cat uuid) returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_reader();
  cur uuid := p_cat;
  nxt uuid;
  hops integer := 0;
begin
  loop
    select merged_into_id into nxt from public.cats where id = cur and neighbourhood_id = n;
    if not found then return null; end if;
    exit when nxt is null or hops > 10;
    cur := nxt; hops := hops + 1;
  end loop;
  return cur;
end $$;

-- Guests are not counted in neighbourhood metrics.
create or replace function api.track(p_name text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid;
begin
  if app.is_guest() then return; end if;
  n := api.require_member();
  insert into public.metric_events (neighbourhood_id, user_id, name) values (n, app.uid(), p_name);
exception when check_violation then
  null; -- unknown metric names are ignored rather than failing a user action
end $$;

create or replace function api.join_with_invite(p_code text) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  u uuid := app.uid();
  inv public.invites;
  m uuid;
begin
  if u is null then perform app.fail('RN401', 'Sign in to continue'); end if;
  if app.is_guest() then perform app.fail('RN403', 'Guest sessions cannot join a neighbourhood. Create an account first.'); end if;
  if exists (select 1 from public.memberships where user_id = u and status = 'active') then
    perform app.fail('RN409', 'You already belong to a neighbourhood');
  end if;
  select * into inv from public.invites
  where code_hash = sha256(convert_to(upper(btrim(p_code)), 'UTF8')) for update;
  if not found or inv.expires_at < now() or inv.uses >= inv.max_uses then
    perform app.fail('RN404', 'That invite code is not valid');
  end if;
  update public.invites set uses = uses + 1 where code_hash = inv.code_hash;
  -- Role and verification are never taken from the caller.
  insert into public.memberships (user_id, neighbourhood_id, role, status, verification)
  values (u, inv.neighbourhood_id, 'member', 'active', 'unverified') returning id into m;
  perform api.audit(inv.neighbourhood_id, 'membership.joined', 'membership', m, '{}');
  return inv.neighbourhood_id;
end $$;

-- Issue a guest identity and its session in one step. Returns null when no demo dataset is loaded or the
-- cap on live guests is reached, so a flood of requests cannot grow the tables without bound.
create function auth.create_guest(p_token_hash bytea, p_ttl_hours integer, p_max_live integer) returns timestamptz
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid;
  u uuid := gen_random_uuid();
  exp timestamptz := now() + make_interval(hours => least(greatest(p_ttl_hours, 1), 48));
begin
  select id into n from public.neighbourhoods where is_demo and slug = 'demo-yishun';
  if n is null then return null; end if;
  if (select count(*) from auth.guests where expires_at > now()) >= greatest(p_max_live, 1) then return null; end if;
  insert into auth.users (id, email, password_hash, is_demo, is_guest)
  values (u, 'guest-' || u || '@guest.ranew.invalid', '!', true, true);
  insert into public.profiles (user_id, display_name) values (u, 'Guest');
  insert into auth.guests (user_id, neighbourhood_id, expires_at) values (u, n, exp);
  insert into auth.sessions (user_id, token_hash, expires_at) values (u, p_token_hash, exp);
  return exp;
end $$;
grant execute on function auth.create_guest(bytea, integer, integer) to ranew_auth;

-- Expired guests go, and their sandbox with them (sessions and profiles cascade from the user row).
create or replace function auth.purge_expired() returns table (object_key text)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  return query
    with gone as (
      delete from public.photos p
      where (p.expires_at is not null and p.expires_at < now())
         or (p.visibility = 'removed' and p.removed_at < now() - interval '5 minutes')
      returning p.object_key, p.thumb_key, p.medium_key
    )
    select g.object_key from gone g union all select g.thumb_key from gone g
    union all select g.medium_key from gone g where g.medium_key is not null;
  return query
    delete from public.report_evidence e
    where e.report_id is null and e.created_at < now() - interval '2 hours'
    returning e.object_key;
  delete from app.rate_events where at < now() - interval '1 day';
  -- Sandbox rows first: PostgreSQL checks the author link before the sandbox_owner cascade would have removed them.
  delete from public.care_logs l using auth.guests g where l.sandbox_owner = g.user_id and g.expires_at < now();
  delete from auth.users u using auth.guests g where g.user_id = u.id and g.expires_at < now();
end $$;

-- ───────────────────────── fictional demo data: Willow Court becomes Yishun ─────────────────────────
-- Idempotent: keyed on is_demo plus the old fictional names the first time, and on the slug ever after.
do $$
declare n uuid; r record;
begin
  update public.neighbourhoods set name = 'Yishun', slug = 'demo-yishun', time_zone = 'Asia/Singapore'
   where is_demo and slug is null and name = 'Willow Court (demo)';
  update public.neighbourhoods set name = 'Riverside Row', slug = 'demo-riverside'
   where is_demo and slug is null and name = 'Riverside Row (demo)';

  select id into n from public.neighbourhoods where is_demo and slug = 'demo-yishun';
  if n is null then return; end if;

  for r in
    select * from (values
      ('Garden benches', 'Yishun Park',    'park',       103.8430, 1.4245),
      ('North blocks',   'Chong Pang',     'chong-pang', 103.8285, 1.4345),
      ('Hawker side',    'Yishun Central', 'central',    103.8350, 1.4294),
      ('Car park edge',  'Khatib',         'khatib',     103.8330, 1.4174),
      ('Playground',     'Yishun East',    'east',       103.8466, 1.4300)
    ) v(old_name, new_name, slug, lon, lat)
  loop
    update public.zones z set name = r.new_name, slug = r.slug, map_lon = r.lon, map_lat = r.lat
     where z.neighbourhood_id = n and z.slug is null and z.name = r.old_name
       and not exists (select 1 from public.zones o where o.neighbourhood_id = n and o.name = r.new_name);
  end loop;

  -- demo cats get stable keys from their fictional names
  update public.cats c set demo_key = lower(c.name)
   where c.neighbourhood_id = n and c.demo_key is null and c.state = 'active'
     and lower(c.name) in ('mochi', 'oreo', 'kopi', 'ginger', 'pepper', 'kaya')
     and not exists (select 1 from public.cats o where o.neighbourhood_id = n and o.demo_key = lower(c.name));

  -- the demo invite follows the new name; real invites are untouched
  delete from public.invites where code_hash = sha256(convert_to('WILLOW-DEMO', 'UTF8')) and neighbourhood_id = n;
  insert into public.invites (code_hash, neighbourhood_id, label, max_uses, expires_at)
  values (sha256(convert_to('YISHUN-DEMO', 'UTF8')), n, 'demo invite', 100000, now() + interval '10 years')
  on conflict (code_hash) do nothing;
end $$;
