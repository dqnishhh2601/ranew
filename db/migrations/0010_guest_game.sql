-- 0010: the guest game. A visitor with no account meets the fictional demo cats, collects private cards,
-- answers interactive demo tasks and watches a card evolve, all inside their own sandbox. Forward-only.
--
-- What is stored
--   guest_cards    one per guest and demo cat, created only by the care-log trigger below from that guest's own
--                  un-voided sandbox sighting, and anchored to the log that earned it
--   guest_credits  at most three per card: one row per task, counting wrong attempts until it is answered
--   guest_story    the guest's simulated "story day" (1 to 30). It is a counter in a labelled story, not a date
-- What is derived   the stage of a card, at read time, from the rows above (same thresholds as the member game)
--
-- Isolation
--   None of these tables has a policy or a grant for the runtime role. They are reachable only through the
--   api.guest_* functions, each of which begins by requiring a live guest. No member function reads or writes
--   them, and nothing here writes fieldbook_stamps, helper_task_*, the weekly lists, metric_events or the
--   revision counter. Everything goes when the guest row goes (cascade), and a guest goes when it expires.
--
-- What can never earn anything: a photo, a scan result, opening a profile, a feed without a direct sighting,
-- a repeat save, or anything the browser says about a stage or an answer being right.

-- ───────────────────────── guests may live for up to seven days ─────────────────────────
-- Same function as 0006 with the cap raised from 48 hours to 168. The cap on live guests is unchanged.
create or replace function auth.create_guest(p_token_hash bytea, p_ttl_hours integer, p_max_live integer) returns timestamptz
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid;
  u uuid := gen_random_uuid();
  exp timestamptz := now() + make_interval(hours => least(greatest(p_ttl_hours, 1), 168));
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

-- ───────────────────────── tables ─────────────────────────
create table public.guest_story (
  guest_id   uuid primary key references auth.users on delete cascade,
  day        smallint not null default 1 check (day between 1 and 30),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guest_cards (
  guest_id         uuid not null references auth.users on delete cascade,
  cat_id           uuid not null,
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  origin_log_id    uuid not null references public.care_logs on delete cascade,
  met_at           timestamptz not null,          -- occurred_at of the origin log
  created_at       timestamptz not null default now(),
  primary key (guest_id, cat_id),                 -- two tabs at once: one card
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id) on delete cascade
);
create index guest_cards_origin_idx on public.guest_cards (origin_log_id);
create index guest_cards_cat_idx on public.guest_cards (cat_id, neighbourhood_id);

-- A row may exist with completed_at null: it only counts wrong attempts. Credits belong to a card, so they go
-- when the card goes. One completed credit per cat per story day follows from the unique constraint together
-- with the checks in api.guest_task_attempt.
create table public.guest_credits (
  guest_id     uuid not null,
  cat_id       uuid not null,
  seq          smallint not null check (seq between 1 and 3),
  task_key     text not null check (char_length(task_key) between 3 and 60),
  story_day    smallint not null check (story_day between 1 and 30),
  attempts     smallint not null default 0 check (attempts >= 0),
  completed_at timestamptz,
  primary key (guest_id, cat_id, seq),
  unique (guest_id, cat_id, story_day),
  foreign key (guest_id, cat_id) references public.guest_cards (guest_id, cat_id) on delete cascade
);

-- Row level security on, no policies and no grants: the runtime role cannot touch these tables directly.
alter table public.guest_story enable row level security;
alter table public.guest_cards enable row level security;
alter table public.guest_credits enable row level security;
revoke all on public.guest_story, public.guest_cards, public.guest_credits from public, ranew_app, ranew_auth;

-- Counting recent guest scans across all guests (the shared capacity check below) reads by action and time.
create index rate_events_action_idx on app.rate_events (action, at desc);

-- ───────────────────────── helpers (not callable by the runtime role) ─────────────────────────
-- Every api.guest_* function starts here. A member, a moderator, an expired guest or nobody at all is refused.
create function app.gg_require() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_uid uuid := app.uid();
begin
  if v_uid is null then perform app.fail('RN401', 'Sign in to continue'); end if;
  if not app.is_guest() or app.nid() is null then
    perform app.fail('RN403', 'This is part of the guest demo. Continue as a guest to use it.');
  end if;
  return v_uid;
end $$;

-- Bring one guest's card for one demo cat in line with that guest's sandbox logs. Idempotent; triggers only.
-- A qualifying sighting is the guest's own sandbox log, not voided, and direct (a Seen log, or "I saw the cat").
-- The card keeps its origin while that log still qualifies, so a later or back-dated save never looks like a
-- new card. When the origin stops qualifying the card moves to the earliest other qualifying log, or goes.
create function app.gg_sync_card(p_guest uuid, p_cat uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_nid uuid;
  v_card public.guest_cards;
  v_has boolean;
  v_log uuid;
  v_at timestamptz;
begin
  select g.neighbourhood_id into v_nid
    from auth.guests g join public.neighbourhoods nb on nb.id = g.neighbourhood_id and nb.is_demo
   where g.user_id = p_guest;
  if v_nid is null then return; end if;

  select * into v_card from public.guest_cards k where k.guest_id = p_guest and k.cat_id = p_cat for update;
  v_has := found;

  if v_has then
    select cl.id, cl.occurred_at into v_log, v_at
      from public.care_logs cl
     where cl.id = v_card.origin_log_id and cl.cat_id = p_cat and cl.neighbourhood_id = v_nid
       and cl.sandbox_owner = p_guest and cl.author_id = p_guest and cl.voided_at is null
       and (cl.event_type = 'seen' or cl.directly_seen);
  end if;
  if v_log is null then
    select cl.id, cl.occurred_at into v_log, v_at
      from public.care_logs cl
     where cl.cat_id = p_cat and cl.neighbourhood_id = v_nid
       and cl.sandbox_owner = p_guest and cl.author_id = p_guest and cl.voided_at is null
       and (cl.event_type = 'seen' or cl.directly_seen)
     order by cl.occurred_at, cl.recorded_at, cl.id
     limit 1;
  end if;

  if not v_has then
    if v_log is null then return; end if;
    -- only active demo cats that are on the map: nothing is earned by finding a cat kept off it
    if not exists (select 1 from public.cats c
                    where c.id = p_cat and c.neighbourhood_id = v_nid and c.state = 'active' and not c.map_hidden) then
      return;
    end if;
    insert into public.guest_cards (guest_id, cat_id, neighbourhood_id, origin_log_id, met_at)
    values (p_guest, p_cat, v_nid, v_log, v_at)
    on conflict (guest_id, cat_id) do nothing;
  elsif v_log is null then
    delete from public.guest_cards k where k.guest_id = p_guest and k.cat_id = p_cat;   -- its credits cascade
  elsif v_card.origin_log_id <> v_log or v_card.met_at <> v_at then
    update public.guest_cards k set origin_log_id = v_log, met_at = v_at
     where k.guest_id = p_guest and k.cat_id = p_cat;
  end if;
end $$;

-- Runs after every care log insert or change, and does nothing unless the row is a guest's sandbox row.
-- A failure in here is swallowed, so saving a practice log never depends on the game.
create function app.gg_care_log_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if new.sandbox_owner is null then return null; end if;
  if tg_op = 'UPDATE' then
    if new.cat_id = old.cat_id
       and (old.voided_at is null) = (new.voided_at is null)
       and (old.event_type = 'seen' or old.directly_seen) = (new.event_type = 'seen' or new.directly_seen)
       and old.occurred_at = new.occurred_at then
      return null;
    end if;
  elsif new.voided_at is not null or not (new.event_type = 'seen' or new.directly_seen) then
    return null;
  end if;
  begin
    perform app.gg_sync_card(new.sandbox_owner, new.cat_id);
    if tg_op = 'UPDATE' and new.cat_id <> old.cat_id then
      perform app.gg_sync_card(new.sandbox_owner, old.cat_id);         -- the log now belongs to a different cat
    end if;
  exception when others then
    raise warning 'guest game: card sync skipped (%)', sqlstate;
  end;
  return null;
end $$;
create trigger guest_game after insert or update on public.care_logs
  for each row execute function app.gg_care_log_changed();

create function app.gg_day(p_guest uuid) returns integer
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((select s.day::int from public.guest_story s where s.guest_id = p_guest), 1)
$$;

create function app.gg_done(p_guest uuid, p_cat uuid) returns integer
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select count(*)::int from public.guest_credits gc
   where gc.guest_id = p_guest and gc.cat_id = p_cat and gc.completed_at is not null
$$;

-- Same thresholds as the member game: three completed tasks friend, one or two helping, a card met.
create function app.gg_stage(p_guest uuid, p_cat uuid) returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select case when app.gg_done(p_guest, p_cat) >= 3 then 'friend'
              when app.gg_done(p_guest, p_cat) >= 1 then 'helping'
              when exists (select 1 from public.guest_cards k where k.guest_id = p_guest and k.cat_id = p_cat) then 'met'
              else 'browse' end
$$;

-- The next task for one cat, and whether it can be answered now. The key names the task so that a stale tab
-- cannot answer a different one: 'gt:<cat>:<seq>'.
create function app.gg_open(p_guest uuid, p_cat uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_day integer := app.gg_day(p_guest);
  v_done integer;
  v_seq integer;
  v_reason text;
begin
  if p_cat is null or not exists (select 1 from public.guest_cards k where k.guest_id = p_guest and k.cat_id = p_cat) then
    return jsonb_build_object('seq', 1, 'story_day', v_day, 'available', false, 'reason', 'no_card', 'key', null);
  end if;
  v_done := app.gg_done(p_guest, p_cat);
  v_seq := least(v_done + 1, 3);
  if v_done >= 3 then
    v_reason := 'complete';
  elsif exists (select 1 from public.guest_credits gc
                 where gc.guest_id = p_guest and gc.cat_id = p_cat and gc.completed_at is not null and gc.story_day = v_day) then
    v_reason := 'done_today';
  end if;
  return jsonb_build_object('seq', v_seq, 'story_day', v_day, 'available', v_reason is null, 'reason', v_reason,
                            'key', case when v_reason is null then 'gt:' || p_cat::text || ':' || v_seq::text end);
end $$;

-- ───────────────────────── api: cards (read) ─────────────────────────
-- Exactly the columns of api.fieldbook_cards, so one mapper serves both. With p_cat: that demo cat (following
-- merges) even with no card, as stage 'browse'. Without: only cats this guest has a card for.
-- contributions = completed tasks; each is on a different story day by construction. The two dates are the
-- real local dates the tasks were answered on. stamp_id is always null and pending is always 0 for a guest.
create function api.guest_cards(p_cat uuid default null)
returns table (cat_id uuid, name text, cat_state text, map_hidden boolean, portrait_photo_id uuid, portrait_focal jsonb,
               coat text, markings text, fact text, story text, met boolean, met_on date, stamp_id uuid,
               contributions integer, first_helped_on date, last_helped_on date, pending integer, stage text)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
#variable_conflict use_column
declare
  v_uid uuid := app.gg_require();
  v_nid uuid := app.nid();
  v_tz text;
  v_target uuid;
begin
  select nb.time_zone into v_tz from public.neighbourhoods nb where nb.id = v_nid;
  if p_cat is not null then v_target := app.fb_canonical(p_cat, v_nid); end if;
  return query
    select c.id, c.name, c.state, c.map_hidden, ph.id, ph.focal, c.coat, c.markings, c.personality_facts[1],
           case when c.bio_approved_at is not null then c.bio end,
           k.guest_id is not null, (k.met_at at time zone v_tz)::date, null::uuid,
           coalesce(cr.done, 0), cr.first_on, cr.last_on, 0,
           case when coalesce(cr.done, 0) >= 3 then 'friend'
                when coalesce(cr.done, 0) >= 1 then 'helping'
                when k.guest_id is not null then 'met'
                else 'browse' end
      from public.cats c
      left join public.guest_cards k on k.guest_id = v_uid and k.cat_id = c.id
      left join lateral (
        select count(*)::int as done,
               min((gc.completed_at at time zone v_tz)::date) as first_on,
               max((gc.completed_at at time zone v_tz)::date) as last_on
          from public.guest_credits gc
         where gc.guest_id = v_uid and gc.cat_id = c.id and gc.completed_at is not null
      ) cr on true
      left join lateral (
        select p.id, p.focal from public.photos p
         where p.cat_id = c.id and p.visibility = 'neighbourhood'
         order by (p.id = c.portrait_photo_id) desc nulls last, p.created_at desc
         limit 1
      ) ph on true
     where c.neighbourhood_id = v_nid and c.state = 'active'
       and case when p_cat is null then k.guest_id is not null else c.id = v_target end
     order by lower(c.name), c.id;
end $$;

-- Where the guest is in the story. credits_today are tasks answered on the current story day.
create function api.guest_story() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_uid uuid := app.gg_require();
  v_day integer := app.gg_day(v_uid);
  v_today integer;
begin
  select count(*)::int into v_today from public.guest_credits gc
   where gc.guest_id = v_uid and gc.completed_at is not null and gc.story_day = v_day;
  return jsonb_build_object(
    'day', v_day,
    'cards', (select count(*)::int from public.guest_cards k where k.guest_id = v_uid),
    'credits_today', v_today,
    'credits', (select count(*)::int from public.guest_credits gc where gc.guest_id = v_uid and gc.completed_at is not null),
    'can_advance', v_today >= 1 and v_day < 30,
    'max_day', 30,
    'expires_at', (select g.expires_at from auth.guests g where g.user_id = v_uid));
end $$;

-- After a practice save: which of these freshly saved rows is the origin of one of the guest's cards.
-- A retry with the same rows returns the same answer.
create function api.guest_new_cards(p_logs uuid[]) returns table (cat_id uuid, name text)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
#variable_conflict use_column
declare v_uid uuid := app.gg_require();
begin
  return query
    select c.id, c.name
      from public.guest_cards k
      join public.cats c on c.id = k.cat_id
     where k.guest_id = v_uid and k.origin_log_id = any (coalesce(p_logs, '{}'))
       and c.state = 'active' and not c.map_hidden
     order by lower(c.name), c.id;
end $$;

-- ───────────────────────── api: tasks ─────────────────────────
create function api.guest_task_open(p_cat uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_uid uuid := app.gg_require();
begin
  return app.gg_open(v_uid, p_cat);
end $$;

-- Record one answer. Whether it was right is decided by the server action from its own answer key and passed
-- in; this function decides everything else. A wrong answer counts an attempt and earns nothing. A right one
-- completes the task once. Sending the same right answer again returns credited false with the current stage.
create function api.guest_task_attempt(p_cat uuid, p_task_key text, p_correct boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_uid uuid := app.gg_require();
  v_prior public.guest_credits;
  v_open jsonb;
  v_seq integer;
  v_attempts integer;
begin
  if p_cat is null or p_task_key is null or p_correct is null then perform app.fail('RN422', 'That answer is not valid'); end if;
  perform pg_advisory_xact_lock(hashtextextended('guest_game:' || v_uid::text, 0));    -- one answer at a time per guest

  select * into v_prior from public.guest_credits gc
   where gc.guest_id = v_uid and gc.cat_id = p_cat and gc.task_key = p_task_key and gc.completed_at is not null;
  if found then                                                                        -- double tap, retry or second tab
    return jsonb_build_object('credited', false, 'seq', v_prior.seq, 'stage', app.gg_stage(v_uid, p_cat),
                              'attempts', v_prior.attempts, 'already', true);
  end if;

  v_open := app.gg_open(v_uid, p_cat);
  if not (v_open ->> 'available')::boolean then
    perform app.fail('RN409', case v_open ->> 'reason'
      when 'no_card' then 'Meet this cat first. Its card appears when you save a sighting of it.'
      when 'complete' then 'This card is complete. There are no more tasks for this cat.'
      else 'You have already helped this cat on this story day. Move to the next story day to carry on.' end);
  end if;
  if p_task_key <> v_open ->> 'key' then
    perform app.fail('RN409', 'That task has moved on. Open it again to see the current one.');
  end if;
  if not api.rate_check('guest_task_attempt', 120, 3600) then
    perform app.fail('RN429', 'That is a lot of answers in an hour. Take a break and try again later.');
  end if;

  v_seq := (v_open ->> 'seq')::int;
  insert into public.guest_story (guest_id) values (v_uid) on conflict (guest_id) do nothing;
  insert into public.guest_credits as gc (guest_id, cat_id, seq, task_key, story_day, attempts, completed_at)
  values (v_uid, p_cat, v_seq, p_task_key, (v_open ->> 'story_day')::int, 1, case when p_correct then now() end)
  on conflict (guest_id, cat_id, seq) do update
     set attempts = least(gc.attempts + 1, 30000),
         story_day = excluded.story_day,
         task_key = excluded.task_key,
         completed_at = excluded.completed_at
  returning gc.attempts into v_attempts;

  return jsonb_build_object('credited', p_correct, 'seq', v_seq, 'stage', app.gg_stage(v_uid, p_cat),
                            'attempts', v_attempts, 'already', false);
end $$;

-- Move the story on by one simulated day, only when a task was answered on the current one. Returns the day
-- the guest is on afterwards (unchanged when nothing moved), so a double tap is harmless.
create function api.guest_next_day() returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_uid uuid := app.gg_require();
  v_day integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('guest_game:' || v_uid::text, 0));
  v_day := app.gg_day(v_uid);
  if v_day < 30 and exists (select 1 from public.guest_credits gc
                             where gc.guest_id = v_uid and gc.completed_at is not null and gc.story_day = v_day) then
    v_day := v_day + 1;
    insert into public.guest_story as s (guest_id, day) values (v_uid, v_day)
    on conflict (guest_id) do update set day = excluded.day, updated_at = now();
  end if;
  return v_day;
end $$;

-- Start again: this guest's tasks, cards, story and practice logs, and nobody else's.
create function api.guest_reset() returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_uid uuid := app.gg_require();
begin
  if not api.rate_check('guest_reset', 20, 3600) then
    perform app.fail('RN429', 'That is a lot of resets in an hour. Try again later.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('guest_game:' || v_uid::text, 0));
  delete from public.guest_credits gc where gc.guest_id = v_uid;
  delete from public.guest_cards k where k.guest_id = v_uid;
  delete from public.guest_story s where s.guest_id = v_uid;
  delete from public.care_logs cl where cl.sandbox_owner = v_uid;
end $$;

-- ───────────────────────── api: guest scan capacity ─────────────────────────
-- Called before a guest's own photo is even read. 'rate' = this guest has used its allowance; 'busy' = guests
-- together have used the share of the matcher set aside for them (members are never counted here, so they
-- always have room); 'ok' = admitted, and counted. Only a time and the guest's id are recorded.
create function api.guest_scan_admit(p_per_window integer, p_window_seconds integer, p_per_day integer,
                                     p_shared integer, p_shared_seconds integer) returns text
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_uid uuid := app.gg_require();
  v_recent integer;
  v_day integer;
  v_shared integer;
begin
  select count(*) filter (where e.at > now() - make_interval(secs => greatest(coalesce(p_window_seconds, 600), 1))), count(*)
    into v_recent, v_day
    from app.rate_events e
   where e.user_id = v_uid and e.action = 'guest_scan' and e.at > now() - interval '1 day';
  if v_recent >= greatest(coalesce(p_per_window, 6), 0) or v_day >= greatest(coalesce(p_per_day, 30), 0) then
    return 'rate';
  end if;
  select count(*) into v_shared from app.rate_events e
   where e.action = 'guest_scan' and e.at > now() - make_interval(secs => greatest(coalesce(p_shared_seconds, 60), 1));
  if v_shared >= greatest(coalesce(p_shared, 20), 0) then return 'busy'; end if;
  insert into app.rate_events (user_id, action) values (v_uid, 'guest_scan');
  return 'ok';
end $$;

grant execute on function
  api.guest_cards(uuid), api.guest_story(), api.guest_new_cards(uuid[]), api.guest_task_open(uuid),
  api.guest_task_attempt(uuid, text, boolean), api.guest_next_day(), api.guest_reset(),
  api.guest_scan_admit(integer, integer, integer, integer, integer)
  to ranew_app;
