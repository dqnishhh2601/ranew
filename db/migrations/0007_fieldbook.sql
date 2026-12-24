-- 0007: Ranew Fieldbook — a private keepsake card per member and cat, helper requests with independent
-- review, and a shared weekly goal. Forward-only.
--
-- What is stored and what is derived
--   stored   first-sighting stamps (one per member and cat, anchored to the care log that earned it),
--            helper requests, the answers members submit, every review decision, and an append-only event trail
--   derived  the stage of a card, the weekly count and the postcard: always computed from the valid records
--            above at read time, so a void, a reversal, a reopening or a merge changes what people see at once
--
-- What can never earn anything: a claim, time passing, ordinary care logs, repeat sightings, photos, likes,
-- reports, creating a request, or approving your own answer. Nothing here stores a place, a coordinate or
-- anything from a private report.

-- ───────────────────────── switches ─────────────────────────
-- Off until a neighbourhood's moderators turn it on. Turning it off (or a member hiding it) changes nothing
-- about care: the records below keep being kept, so turning it back on shows the same cards again.
alter table public.neighbourhoods add column fieldbook_enabled boolean not null default false;
update public.neighbourhoods set fieldbook_enabled = true where is_demo and slug = 'demo-yishun';

create table public.fieldbook_prefs (
  user_id    uuid primary key references auth.users on delete cascade,
  hidden     boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ───────────────────────── helper requests ─────────────────────────
-- A request is an existing, everyday need written down by a moderator. The person who asks can never be the
-- person who earns from it, and the person who reviews an answer can never be the person who gave it.
create table public.helper_tasks (
  id               uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  cat_id           uuid not null,                 -- canonical cat: re-pointed when profiles merge
  filed_cat_id     uuid not null,                 -- the profile it was filed against, kept for the trail
  kind             text not null check (kind in ('profile_detail', 'care_check', 'duplicate_review')),
  title            text not null check (char_length(title) between 8 and 80),
  detail           text check (char_length(detail) <= 280),
  assigned_to      uuid references auth.users,    -- optional: asked of one named neighbour
  status           text not null default 'open' check (status in ('open', 'claimed', 'submitted', 'done', 'closed')),
  claimed_by       uuid references auth.users,
  claimed_at       timestamptz,
  created_by       uuid not null references auth.users,
  created_at       timestamptz not null default now(),
  closed_at        timestamptz,
  rule_version     smallint not null default 1,
  version          integer not null default 1,
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id) on delete cascade,
  unique (id, neighbourhood_id),
  check (claimed_by is null or claimed_by <> created_by),
  check (assigned_to is null or assigned_to <> created_by),
  check ((status in ('claimed', 'submitted', 'done')) = (claimed_by is not null)),
  check ((claimed_by is null) = (claimed_at is null))
);
create index helper_tasks_nbhd_idx on public.helper_tasks (neighbourhood_id, status, created_at);
create index helper_tasks_cat_idx on public.helper_tasks (cat_id);

create table public.helper_task_submissions (
  id                  uuid primary key default gen_random_uuid(),
  task_id             uuid not null,
  neighbourhood_id    uuid not null,
  member_id           uuid not null references auth.users on delete cascade,
  client_request_id   uuid not null,              -- chosen once by the client: a retry returns the same row
  answer              text not null check (char_length(answer) between 3 and 400),
  occurred_at         timestamptz not null,       -- when the help happened; the card counts this day, not the approval day
  submitted_at        timestamptz not null default now(),
  status              text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'invalidated', 'withdrawn')),
  reviewer_id         uuid references auth.users,
  reviewed_at         timestamptz,
  review_reason       text check (char_length(review_reason) <= 280),
  invalidated_by      uuid references auth.users,
  invalidated_at      timestamptz,
  invalidation_reason text check (char_length(invalidation_reason) <= 280),
  rule_version        smallint not null default 1,
  foreign key (task_id, neighbourhood_id) references public.helper_tasks (id, neighbourhood_id) on delete cascade,
  unique (member_id, client_request_id),
  check (occurred_at <= submitted_at),
  check (reviewer_id is null or reviewer_id <> member_id),            -- no self-approval, even by a bug
  check (status not in ('approved', 'rejected') or (reviewer_id is not null and reviewed_at is not null)),
  check (status <> 'rejected' or char_length(btrim(coalesce(review_reason, ''))) >= 3),
  check ((status = 'invalidated') = (invalidated_at is not null))
);
-- At most one answer per request can be waiting or approved, so a request is never counted twice.
create unique index helper_task_one_live_answer on public.helper_task_submissions (task_id) where status in ('pending', 'approved');
create index helper_task_submissions_member_idx on public.helper_task_submissions (member_id, status);

-- Append-only trail. `to_status` is the request's status after the event, which lets the weekly list be
-- rebuilt exactly as it stood at a past moment.
create table public.helper_task_events (
  id               bigint generated always as identity primary key,
  task_id          uuid not null references public.helper_tasks on delete cascade,
  neighbourhood_id uuid not null,
  submission_id    uuid,
  actor_id         uuid not null,
  action           text not null check (action in ('created', 'claimed', 'released', 'submitted', 'approved', 'rejected',
                                                    'reopened', 'invalidated', 'closed')),
  to_status        text not null check (to_status in ('open', 'claimed', 'submitted', 'done', 'closed')),
  reason           text check (char_length(reason) <= 280),
  at               timestamptz not null default now()
);
create index helper_task_events_idx on public.helper_task_events (task_id, at, id);

-- ───────────────────────── first-sighting stamps ─────────────────────────
create table public.fieldbook_stamps (
  id               uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  member_id        uuid not null references auth.users on delete cascade,
  cat_id           uuid not null,                 -- canonical cat: re-pointed when profiles merge
  filed_cat_id     uuid not null,
  origin_log_id    uuid not null references public.care_logs on delete cascade,
  met_at           timestamptz not null,          -- occurred_at of the origin log
  -- valid          the origin log is a real, direct, un-voided sighting
  -- origin_voided  every qualifying sighting was voided or corrected away (comes back if one is restored)
  -- removed        the member said "that wasn't me"; only a sighting saved afterwards can earn it again
  -- invalidated    a moderator's decision; stays until a moderator restores it
  -- merged         folded into the member's card for the surviving profile; kept only for the trail
  status           text not null default 'valid' check (status in ('valid', 'origin_voided', 'removed', 'invalidated', 'merged')),
  status_reason    text check (char_length(status_reason) <= 200),
  status_by        uuid references auth.users,
  status_at        timestamptz not null default now(),
  rule_version     smallint not null default 1,
  created_at       timestamptz not null default now(),
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id) on delete cascade
);
create unique index fieldbook_stamps_one_card on public.fieldbook_stamps (member_id, cat_id) where status <> 'merged';
create unique index fieldbook_stamps_origin on public.fieldbook_stamps (origin_log_id) where status <> 'merged';
create index fieldbook_stamps_recent_idx on public.fieldbook_stamps (neighbourhood_id, created_at desc);

-- ───────────────────────── the weekly list ─────────────────────────
-- Frozen once per neighbourhood and local week: the requests that were open at Monday 00:00 local time.
create table public.fieldbook_weeks (
  neighbourhood_id     uuid not null references public.neighbourhoods on delete cascade,
  week_start           date not null,             -- the local Monday
  cutoff_at            timestamptz not null,      -- that Monday 00:00 in the neighbourhood's time zone
  frozen_at            timestamptz not null default now(),
  postcard_unlocked_at timestamptz,               -- first moment every request on the list was done and reviewed
  rule_version         smallint not null default 1,
  primary key (neighbourhood_id, week_start)
);
create table public.fieldbook_week_tasks (
  neighbourhood_id uuid not null,
  week_start       date not null,
  task_id          uuid not null references public.helper_tasks on delete cascade,
  primary key (neighbourhood_id, week_start, task_id),
  foreign key (neighbourhood_id, week_start) references public.fieldbook_weeks on delete cascade
);

-- ───────────────────────── shared-text guard ─────────────────────────
-- Same check as every other shared field: no contact details, addresses, coordinates, links or accusations.
create trigger guard_text before insert or update on public.helper_tasks
  for each row execute function app.guard_shared_text('title', 'detail');
create trigger guard_text before insert or update on public.helper_task_submissions
  for each row execute function app.guard_shared_text('answer', 'review_reason', 'invalidation_reason');
create trigger guard_text before insert or update on public.helper_task_events
  for each row execute function app.guard_shared_text('reason');
create trigger guard_text before insert or update on public.fieldbook_stamps
  for each row execute function app.guard_shared_text('status_reason');

-- ───────────────────────── access ─────────────────────────
-- The runtime role can read through the policies below and write nothing: every change goes through a
-- self-validating api.* function, or through the care-log trigger, which no client can call.
alter table public.fieldbook_prefs enable row level security;
alter table public.helper_tasks enable row level security;
alter table public.helper_task_submissions enable row level security;
alter table public.helper_task_events enable row level security;
alter table public.fieldbook_stamps enable row level security;
alter table public.fieldbook_weeks enable row level security;
alter table public.fieldbook_week_tasks enable row level security;

create policy read_own on public.fieldbook_prefs for select using (user_id = (select app.uid()));
create policy member_read on public.helper_tasks for select
  using (neighbourhood_id = (select app.nid()) and not (select app.is_guest()));
create policy own_or_moderated on public.helper_task_submissions for select
  using (not (select app.is_guest())
         and (member_id = (select app.uid())
              or (neighbourhood_id = (select app.nid()) and (select app.is_mod()))));
create policy moderators_read on public.helper_task_events for select
  using (neighbourhood_id = (select app.nid()) and (select app.is_mod()));
-- A stamp is private to its member. Moderators can see stamps only so that they can invalidate a made-up one.
create policy own_or_moderated on public.fieldbook_stamps for select
  using (not (select app.is_guest()) and neighbourhood_id = (select app.nid())
         and (member_id = (select app.uid()) or (select app.is_mod())));
create policy member_read on public.fieldbook_weeks for select
  using (neighbourhood_id = (select app.nid()) and not (select app.is_guest()));
create policy member_read on public.fieldbook_week_tasks for select
  using (neighbourhood_id = (select app.nid()) and not (select app.is_guest()));

grant select on public.fieldbook_prefs, public.helper_tasks, public.helper_task_submissions, public.helper_task_events,
  public.fieldbook_stamps, public.fieldbook_weeks, public.fieldbook_week_tasks to ranew_app;

-- ───────────────────────── helpers (not callable by the runtime role) ─────────────────────────
-- True when the caller is a member (never a guest) of a neighbourhood with Fieldbook on, and has not hidden it.
create function app.fb_active() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select app.uid() is not null
     and not app.is_guest()
     and coalesce((select n.fieldbook_enabled
                     from public.memberships m join public.neighbourhoods n on n.id = m.neighbourhood_id
                    where m.user_id = app.uid() and m.status = 'active'), false)
     and not coalesce((select p.hidden from public.fieldbook_prefs p where p.user_id = app.uid()), false)
$$;

-- Follow a chain of merges to the surviving profile inside one neighbourhood.
create function app.fb_canonical(p_cat uuid, p_nid uuid) returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  cur uuid := p_cat;
  nxt uuid;
  hops integer := 0;
begin
  loop
    select merged_into_id into nxt from public.cats where id = cur and neighbourhood_id = p_nid;
    if not found then return null; end if;
    exit when nxt is null or hops > 10;
    cur := nxt; hops := hops + 1;
  end loop;
  return cur;
end $$;

create function app.fb_check_text(p_text text, p_field text) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare why text := app.unsafe_text_reason(p_text);
begin
  if why is not null then
    raise exception using errcode = 'RN422', message = 'unsafe_text:' || why || ':' || p_field;
  end if;
end $$;

-- Bring one member's stamp for one cat in line with their care logs. Idempotent; called by triggers only.
-- A qualifying sighting is a log the member wrote themselves that is real (not a guest's practice row, not
-- seeded), not voided, and direct (a Seen log, or any log marked "I saw the cat").
create function app.fb_sync_stamp(p_member uuid, p_cat uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  c public.cats;
  s public.fieldbook_stamps;
  has_stamp boolean;
  l_id uuid;
  l_at timestamptz;
begin
  select * into c from public.cats where id = p_cat;
  if not found or c.state <> 'active' then return; end if;

  select * into s from public.fieldbook_stamps
   where member_id = p_member and cat_id = p_cat and status <> 'merged' for update;
  has_stamp := found;
  if has_stamp and s.status = 'invalidated' then return; end if;       -- a moderator's decision stands

  select cl.id, cl.occurred_at into l_id, l_at
    from public.care_logs cl
   where cl.cat_id = p_cat and cl.author_id = p_member
     and cl.voided_at is null and cl.sandbox_owner is null and cl.source <> 'seed'
     and (cl.event_type = 'seen' or cl.directly_seen)
     and (not has_stamp or s.status <> 'removed' or cl.recorded_at > s.status_at)
   order by cl.occurred_at, cl.recorded_at, cl.id
   limit 1;

  if not has_stamp then
    if l_id is null then return; end if;
    if c.map_hidden then return; end if;                               -- nothing is earned by finding a cat kept off the map
    if not exists (select 1 from public.memberships m
                    where m.user_id = p_member and m.neighbourhood_id = c.neighbourhood_id and m.status = 'active') then
      return;
    end if;
    -- A cap on new first sightings per day. Over the cap the care log still saves; the stamp simply waits
    -- for the member's next sighting of this cat.
    if app.uid() = p_member and not api.rate_check('fieldbook_stamp', 8, 86400) then return; end if;
    insert into public.fieldbook_stamps (neighbourhood_id, member_id, cat_id, filed_cat_id, origin_log_id, met_at)
    values (c.neighbourhood_id, p_member, p_cat, p_cat, l_id, l_at)
    on conflict (member_id, cat_id) where status <> 'merged' do nothing;   -- two tabs at once: one stamp
  elsif l_id is null then
    if s.status = 'valid' then
      update public.fieldbook_stamps
         set status = 'origin_voided', status_at = now(), status_by = null, status_reason = null
       where id = s.id;
    end if;
  elsif s.status <> 'valid' or s.origin_log_id <> l_id or s.met_at <> l_at then
    update public.fieldbook_stamps
       set origin_log_id = l_id, met_at = l_at,
           status = 'valid',
           status_at = case when s.status = 'valid' then s.status_at else now() end,
           status_by = case when s.status = 'valid' then s.status_by else null end,
           status_reason = case when s.status = 'valid' then s.status_reason else null end
     where id = s.id;
  end if;
end $$;

-- Runs after every care log insert or change. It can only ever add or adjust a stamp; a failure in here is
-- swallowed so that saving care never depends on the Fieldbook.
create function app.fb_care_log_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if new.sandbox_owner is not null or new.source = 'seed' then return null; end if;
  if tg_op = 'UPDATE' then
    if new.cat_id <> old.cat_id then return null; end if;              -- a merge: handled once, by fb_cat_merged
    if (old.voided_at is null) = (new.voided_at is null)
       and (old.event_type = 'seen' or old.directly_seen) = (new.event_type = 'seen' or new.directly_seen)
       and old.occurred_at = new.occurred_at then
      return null;
    end if;
  else
    if new.voided_at is not null or not (new.event_type = 'seen' or new.directly_seen) then return null; end if;
    -- a repeat sighting: the stamp already exists and is anchored to an earlier one
    if exists (select 1 from public.fieldbook_stamps st
                where st.member_id = new.author_id and st.cat_id = new.cat_id
                  and st.status in ('valid', 'invalidated') and st.met_at <= new.occurred_at) then
      return null;
    end if;
  end if;
  begin
    perform app.fb_sync_stamp(new.author_id, new.cat_id);
  exception when others then
    raise warning 'fieldbook: stamp sync skipped (%)', sqlstate;
  end;
  return null;
end $$;
create trigger fieldbook after insert or update on public.care_logs
  for each row execute function app.fb_care_log_changed();

-- When two profiles are merged the member keeps one card: requests and stamps move to the surviving cat,
-- and a member who had met both ends with a single stamp (the earlier sighting).
create function app.fb_cat_merged() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  r public.fieldbook_stamps;
  t public.fieldbook_stamps;
  m uuid;
begin
  begin
    update public.helper_tasks set cat_id = new.merged_into_id, version = version + 1 where cat_id = new.id;
    for r in select * from public.fieldbook_stamps where cat_id = new.id and status <> 'merged' loop
      select * into t from public.fieldbook_stamps
       where member_id = r.member_id and cat_id = new.merged_into_id and status <> 'merged' for update;
      if not found then
        update public.fieldbook_stamps set cat_id = new.merged_into_id where id = r.id;
      else
        update public.fieldbook_stamps
           set status = 'merged', status_at = now(), status_by = null, status_reason = 'Profiles merged'
         where id = r.id;
        if r.status = 'invalidated' and t.status <> 'invalidated' then
          -- a merge must not launder a stamp a moderator has already thrown out
          update public.fieldbook_stamps
             set status = 'invalidated', status_at = now(), status_by = r.status_by, status_reason = r.status_reason
           where id = t.id;
        elsif r.status = 'valid' and t.status in ('removed', 'origin_voided') then
          update public.fieldbook_stamps
             set status = 'origin_voided', status_at = now(), status_by = null, status_reason = null
           where id = t.id;
        end if;
      end if;
    end loop;
    -- the care logs have already moved to the surviving cat, so re-anchor every stamp on it
    for m in select member_id from public.fieldbook_stamps where cat_id = new.merged_into_id and status <> 'merged' loop
      perform app.fb_sync_stamp(m, new.merged_into_id);
    end loop;
  exception when others then
    raise warning 'fieldbook: merge bookkeeping skipped (%)', sqlstate;
  end;
  return null;
end $$;
create trigger fieldbook_merged after update on public.cats
  for each row when (old.state = 'active' and new.state = 'merged')
  execute function app.fb_cat_merged();

-- ── weekly list ──
-- Freeze the list for the local week containing p_at, if it is not frozen yet. The list is rebuilt from the
-- event trail as it stood at the cutoff, so it does not matter how long after Monday the first visit happens.
create function app.fb_week_ensure(p_nid uuid, p_at timestamptz) returns date
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  tz text;
  ws date;
  cutoff timestamptz;
  n integer;
begin
  select time_zone into tz from public.neighbourhoods where id = p_nid;
  if tz is null then return null; end if;
  ws := date_trunc('week', p_at at time zone tz)::date;                -- ISO week: Monday
  if exists (select 1 from public.fieldbook_weeks where neighbourhood_id = p_nid and week_start = ws) then
    return ws;
  end if;
  cutoff := ws::timestamp at time zone tz;
  insert into public.fieldbook_weeks (neighbourhood_id, week_start, cutoff_at)
  values (p_nid, ws, cutoff) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.fieldbook_week_tasks (neighbourhood_id, week_start, task_id)
    select p_nid, ws, t.id
      from public.helper_tasks t
     where t.neighbourhood_id = p_nid and t.created_at < cutoff
       and (select e.to_status from public.helper_task_events e
             where e.task_id = t.id and e.at < cutoff order by e.at desc, e.id desc limit 1)
           in ('open', 'claimed', 'submitted');
  end if;
  return ws;
end $$;

-- Counts for one frozen week. A request that was withdrawn leaves the count; nothing counts as done
-- unless its answer was approved by someone other than the person who gave it.
create function app.fb_week_status(p_nid uuid, p_week date) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object(
           'week_start', w.week_start,
           'total', (select count(*) from public.fieldbook_week_tasks wt join public.helper_tasks t on t.id = wt.task_id
                      where wt.neighbourhood_id = w.neighbourhood_id and wt.week_start = w.week_start and t.status <> 'closed'),
           'done', (select count(*) from public.fieldbook_week_tasks wt join public.helper_tasks t on t.id = wt.task_id
                     where wt.neighbourhood_id = w.neighbourhood_id and wt.week_start = w.week_start and t.status = 'done'
                       and exists (select 1 from public.helper_task_submissions s
                                    where s.task_id = t.id and s.status = 'approved' and s.reviewer_id <> s.member_id)),
           'new_this_week', (select count(*) from public.helper_tasks t
                              where t.neighbourhood_id = w.neighbourhood_id and t.created_at >= w.cutoff_at
                                and t.created_at < w.cutoff_at + interval '7 days'
                                and t.status in ('open', 'claimed', 'submitted')),
           'postcard_unlocked_at', w.postcard_unlocked_at)
    from public.fieldbook_weeks w
   where w.neighbourhood_id = p_nid and w.week_start = p_week
$$;

-- Freeze the current week if needed, note the first moment the list was completed, and return the counts.
create function app.fb_week_refresh(p_nid uuid, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  ws date := app.fb_week_ensure(p_nid, p_at);
  st jsonb;
  complete boolean;
begin
  if ws is null then return null; end if;
  st := app.fb_week_status(p_nid, ws);
  complete := (st ->> 'total')::int > 0 and (st ->> 'done')::int = (st ->> 'total')::int;
  if complete and st ->> 'postcard_unlocked_at' is null then
    update public.fieldbook_weeks set postcard_unlocked_at = now()
     where neighbourhood_id = p_nid and week_start = ws and postcard_unlocked_at is null;
    st := app.fb_week_status(p_nid, ws);
  end if;
  return st || jsonb_build_object('postcard', complete);
end $$;

-- ───────────────────────── api: switches ─────────────────────────
create function api.fieldbook_state() returns table (enabled boolean, hidden boolean, active boolean, is_guest boolean)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((select n.fieldbook_enabled from public.neighbourhoods n where n.id = app.nid()), false),
         coalesce((select p.hidden from public.fieldbook_prefs p where p.user_id = app.uid()), false),
         app.fb_active(),
         app.is_guest()
$$;

create function api.fieldbook_set_enabled(p_enabled boolean, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  why text := btrim(coalesce(p_reason, ''));
begin
  if p_enabled is null then perform app.fail('RN422', 'Choose on or off'); end if;
  if char_length(why) < 3 then perform app.fail('RN422', 'Give a short reason'); end if;
  perform app.fb_check_text(why, 'reason');
  update public.neighbourhoods set fieldbook_enabled = p_enabled where id = n;
  perform api.audit(n, case when p_enabled then 'fieldbook.enabled' else 'fieldbook.disabled' end, 'neighbourhood', n,
                    jsonb_build_object('reason', left(why, 200)));
end $$;

create function api.fieldbook_set_hidden(p_hidden boolean) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform api.require_member();
  insert into public.fieldbook_prefs (user_id, hidden) values (app.uid(), coalesce(p_hidden, false))
  on conflict (user_id) do update set hidden = excluded.hidden, updated_at = now();
end $$;

-- ───────────────────────── api: cards (read) ─────────────────────────
-- The caller's own cards. With p_cat: that one cat (following merges), even when there is no card yet.
-- Without: every cat the caller has a stamp, an approved contribution or a waiting answer for.
-- Stage rules (rule version 1):
--   friend   approved contributions on three or more different local dates
--   helping  approved contributions on one or two different local dates
--   met      a valid first-sighting stamp and no contributions
-- Several approved contributions on the same local date count as one. The date is when the help happened.
-- The portrait is looked up now, every time: a photo that was removed or held is never returned.
create function api.fieldbook_cards(p_cat uuid default null)
returns table (cat_id uuid, name text, cat_state text, map_hidden boolean, portrait_photo_id uuid, portrait_focal jsonb,
               coat text, markings text, fact text, story text, met boolean, met_on date, stamp_id uuid,
               contributions integer, first_helped_on date, last_helped_on date, pending integer, stage text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  with me as (
    select app.uid() as uid, app.nid() as nid,
           (select nb.time_zone from public.neighbourhoods nb where nb.id = app.nid()) as tz,
           case when p_cat is null then null else app.fb_canonical(p_cat, app.nid()) end as target
     where app.fb_active()
  ),
  contrib as (
    select t.cat_id as cid,
           count(distinct (s.occurred_at at time zone me.tz)::date)::int as days,
           min((s.occurred_at at time zone me.tz)::date) as first_on,
           max((s.occurred_at at time zone me.tz)::date) as last_on
      from me
      join public.helper_task_submissions s on s.member_id = me.uid and s.status = 'approved' and s.reviewer_id <> s.member_id
      join public.helper_tasks t on t.id = s.task_id and t.neighbourhood_id = me.nid
     group by t.cat_id
  ),
  pend as (
    select t.cat_id as cid, count(*)::int as n
      from me
      join public.helper_task_submissions s on s.member_id = me.uid and s.status = 'pending'
      join public.helper_tasks t on t.id = s.task_id and t.neighbourhood_id = me.nid
     group by t.cat_id
  ),
  st as (
    select s.cat_id as cid, s.id as sid, s.met_at
      from me
      join public.fieldbook_stamps s on s.member_id = me.uid and s.neighbourhood_id = me.nid and s.status = 'valid'
  )
  select c.id, c.name, c.state, c.map_hidden, ph.id, ph.focal, c.coat, c.markings, c.personality_facts[1],
         case when c.bio_approved_at is not null then c.bio end,
         st.sid is not null, (st.met_at at time zone me.tz)::date, st.sid,
         coalesce(contrib.days, 0), contrib.first_on, contrib.last_on, coalesce(pend.n, 0),
         case when coalesce(contrib.days, 0) >= 3 then 'friend'
              when coalesce(contrib.days, 0) >= 1 then 'helping'
              when st.sid is not null then 'met'
              else 'browse' end
    from me
    join public.cats c on c.neighbourhood_id = me.nid
    left join contrib on contrib.cid = c.id
    left join pend on pend.cid = c.id
    left join st on st.cid = c.id
    left join lateral (
      select p.id, p.focal from public.photos p
       where p.cat_id = c.id and p.visibility = 'neighbourhood'
       order by (p.id = c.portrait_photo_id) desc nulls last, p.created_at desc
       limit 1
    ) ph on true
   where case when p_cat is null
              then c.state = 'active' and (st.sid is not null or contrib.days is not null or pend.n is not null)
              else c.id = me.target end
   order by lower(c.name), c.id
$$;

-- Why a card looks the way it does: the stamp and every answer the caller gave for this cat, newest first.
-- kind is 'stamp_<status>' or 'task_<status>'. `counted` marks the records the stage is built from.
create function api.fieldbook_card_history(p_cat uuid)
returns table (kind text, at timestamptz, local_date date, task_kind text, task_title text, reason text, counted boolean)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  with me as (
    select app.uid() as uid, app.nid() as nid,
           (select nb.time_zone from public.neighbourhoods nb where nb.id = app.nid()) as tz,
           app.fb_canonical(p_cat, app.nid()) as target
     where app.fb_active()
  ),
  subs as (
    select s.id, s.status, s.occurred_at, (s.occurred_at at time zone me.tz)::date as d, t.kind, t.title,
           coalesce(s.invalidation_reason, s.review_reason) as why, s.reviewed_at
      from me
      join public.helper_tasks t on t.cat_id = me.target and t.neighbourhood_id = me.nid
      join public.helper_task_submissions s on s.task_id = t.id and s.member_id = me.uid
  ),
  rows as (
    select 'stamp_' || s.status as kind,
           case when s.status = 'valid' then s.met_at else s.status_at end as at,
           ((case when s.status = 'valid' then s.met_at else s.status_at end) at time zone me.tz)::date as local_date,
           null::text as task_kind, null::text as task_title,
           case when s.status = 'invalidated' then s.status_reason end as reason,
           s.status = 'valid' as counted
      from me
      join public.fieldbook_stamps s on s.member_id = me.uid and s.cat_id = me.target and s.status <> 'merged'
    union all
    select 'task_' || subs.status, subs.occurred_at, subs.d, subs.kind, subs.title,
           case when subs.status in ('rejected', 'invalidated', 'withdrawn') then subs.why end,
           subs.status = 'approved'
             and row_number() over (partition by subs.status, subs.d order by subs.reviewed_at, subs.id) = 1
      from subs
  )
  select r.kind, r.at, r.local_date, r.task_kind, r.task_title, r.reason, r.counted from rows r order by r.at desc
$$;

-- After a care save: which of these freshly saved logs earned the caller a first-sighting stamp.
-- Nothing is returned when Fieldbook is off or hidden, for a cat kept off the map, or when the same save
-- opened a follow-up (a concern is not a moment to celebrate).
create function api.fieldbook_new_stamps(p_logs uuid[]) returns table (cat_id uuid, name text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select c.id, c.name
    from public.fieldbook_stamps s
    join public.cats c on c.id = s.cat_id
   where app.fb_active()
     and s.member_id = app.uid() and s.neighbourhood_id = app.nid() and s.status = 'valid'
     and s.origin_log_id = any (coalesce(p_logs, '{}'))
     and c.state = 'active' and not c.map_hidden
     and not exists (select 1 from public.follow_ups f where f.origin_log_id = any (coalesce(p_logs, '{}')))
$$;

-- ───────────────────────── api: stamps (correction) ─────────────────────────
-- "That wasn't me": the member takes their own stamp off. Their care log is untouched.
create function api.fieldbook_remove_stamp(p_cat uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  u uuid := app.uid();
  sid uuid;
begin
  update public.fieldbook_stamps
     set status = 'removed', status_at = now(), status_by = u, status_reason = null
   where member_id = u and neighbourhood_id = n and cat_id = app.fb_canonical(p_cat, n)
     and status in ('valid', 'origin_voided')
  returning id into sid;
  if sid is null then perform app.fail('RN404', 'You have no stamp for this cat'); end if;
  perform api.audit(n, 'fieldbook.stamp_removed', 'fieldbook_stamp', sid, '{}');
end $$;

create function api.fieldbook_invalidate_stamp(p_stamp uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  why text := btrim(coalesce(p_reason, ''));
  s public.fieldbook_stamps;
begin
  if char_length(why) < 3 then perform app.fail('RN422', 'Give a short reason'); end if;
  perform app.fb_check_text(why, 'reason');
  select * into s from public.fieldbook_stamps where id = p_stamp and neighbourhood_id = n and status <> 'merged' for update;
  if not found then perform app.fail('RN404', 'Stamp not found'); end if;
  if s.status = 'invalidated' then perform app.fail('RN409', 'This stamp was already invalidated'); end if;
  update public.fieldbook_stamps
     set status = 'invalidated', status_at = now(), status_by = app.uid(), status_reason = left(why, 200)
   where id = s.id;
  perform api.audit(n, 'fieldbook.stamp_invalidated', 'fieldbook_stamp', s.id, jsonb_build_object('reason', left(why, 200)));
end $$;

create function api.fieldbook_restore_stamp(p_stamp uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  why text := btrim(coalesce(p_reason, ''));
  s public.fieldbook_stamps;
begin
  if char_length(why) < 3 then perform app.fail('RN422', 'Give a short reason'); end if;
  perform app.fb_check_text(why, 'reason');
  select * into s from public.fieldbook_stamps where id = p_stamp and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Stamp not found'); end if;
  if s.status <> 'invalidated' then perform app.fail('RN409', 'This stamp is not invalidated'); end if;
  update public.fieldbook_stamps
     set status = 'origin_voided', status_at = now(), status_by = app.uid(), status_reason = null
   where id = s.id;
  perform app.fb_sync_stamp(s.member_id, s.cat_id);                   -- valid again only if a real sighting still stands
  perform api.audit(n, 'fieldbook.stamp_restored', 'fieldbook_stamp', s.id, jsonb_build_object('reason', left(why, 200)));
end $$;

-- ───────────────────────── api: helper requests ─────────────────────────
create function app.fb_task_event(p_task uuid, p_nid uuid, p_submission uuid, p_action text, p_to text, p_reason text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into public.helper_task_events (task_id, neighbourhood_id, submission_id, actor_id, action, to_status, reason)
  values (p_task, p_nid, p_submission, app.uid(), p_action, p_to, nullif(left(btrim(coalesce(p_reason, '')), 280), ''))
$$;

-- Only a moderator can write down a need, and must confirm it is an everyday one. Anything about a welfare
-- worry or a person belongs in a private report and can never become a request.
create function api.helper_task_create(p_cat uuid, p_kind text, p_title text, p_detail text, p_assignee uuid,
                                       p_confirm_everyday boolean) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  u uuid := app.uid();
  c public.cats;
  ttl text := btrim(coalesce(p_title, ''));
  dtl text := nullif(btrim(coalesce(p_detail, '')), '');
  tid uuid;
begin
  if not coalesce(p_confirm_everyday, false) then
    perform app.fail('RN422', 'Confirm this is an everyday request. A welfare concern, or anything about a person, goes in a private report instead.');
  end if;
  if p_kind is null or p_kind not in ('profile_detail', 'care_check', 'duplicate_review') then
    perform app.fail('RN422', 'Choose what kind of help is needed');
  end if;
  if char_length(ttl) < 8 or char_length(ttl) > 80 then perform app.fail('RN422', 'Describe the request in 8 to 80 characters'); end if;
  if char_length(coalesce(dtl, '')) > 280 then perform app.fail('RN422', 'Keep the detail under 280 characters'); end if;
  perform app.fb_check_text(ttl, 'title');
  perform app.fb_check_text(dtl, 'detail');
  select * into c from public.cats where id = p_cat and neighbourhood_id = n;
  if not found or c.state <> 'active' then perform app.fail('RN404', 'Choose an active cat in your neighbourhood'); end if;
  if p_kind = 'care_check' and c.map_hidden then
    perform app.fail('RN422', 'This cat is kept off the map. An in-person check for it is arranged privately, not as a shared request.');
  end if;
  if p_assignee is not null then
    if p_assignee = u then perform app.fail('RN403', 'You cannot ask this of yourself'); end if;
    if not exists (select 1 from public.memberships m where m.user_id = p_assignee and m.neighbourhood_id = n and m.status = 'active') then
      perform app.fail('RN404', 'That neighbour is not a member here');
    end if;
  end if;
  if not api.rate_check('helper_task_create', 30, 3600) then
    perform app.fail('RN429', 'That is a lot of requests in an hour. Try again later.');
  end if;
  insert into public.helper_tasks (neighbourhood_id, cat_id, filed_cat_id, kind, title, detail, assigned_to, created_by)
  values (n, c.id, c.id, p_kind, ttl, dtl, p_assignee, u) returning id into tid;
  perform app.fb_task_event(tid, n, null, 'created', 'open', null);
  perform api.audit(n, 'helper_task.created', 'helper_task', tid, jsonb_build_object('kind', p_kind, 'everyday_confirmed', true));
  return tid;
end $$;

-- Picking a request up earns nothing. One request per cat at a time and three in all, so nobody can sit on the list.
create function api.helper_task_claim(p_task uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  u uuid := app.uid();
  t public.helper_tasks;
begin
  perform pg_advisory_xact_lock(hashtextextended('helper_task_claim:' || u::text, 0));   -- one claim at a time per person
  select * into t from public.helper_tasks where id = p_task and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Request not found'); end if;
  if t.status = 'claimed' and t.claimed_by = u then return; end if;                      -- double tap
  if t.status <> 'open' then perform app.fail('RN409', 'Someone else has already picked this up.'); end if;
  if t.created_by = u then perform app.fail('RN403', 'You asked for this, so a different neighbour needs to do it.'); end if;
  if t.assigned_to is not null and t.assigned_to <> u then perform app.fail('RN403', 'This was asked of one particular neighbour.'); end if;
  if exists (select 1 from public.cats c where c.id = t.cat_id and c.state <> 'active') then
    perform app.fail('RN409', 'This cat''s profile is no longer active.');
  end if;
  if exists (select 1 from public.helper_tasks o
              where o.neighbourhood_id = n and o.claimed_by = u and o.status = 'claimed' and o.cat_id = t.cat_id) then
    perform app.fail('RN409', 'You already have a request in hand for this cat. Finish or release that one first.');
  end if;
  if (select count(*) from public.helper_tasks o where o.neighbourhood_id = n and o.claimed_by = u and o.status = 'claimed') >= 3 then
    perform app.fail('RN409', 'You have three requests in hand. Finish or release one first.');
  end if;
  if not api.rate_check('helper_task_claim', 12, 3600) then
    perform app.fail('RN429', 'That is a lot of requests in an hour. Try again later.');
  end if;
  update public.helper_tasks set status = 'claimed', claimed_by = u, claimed_at = now(), version = version + 1 where id = t.id;
  perform app.fb_task_event(t.id, n, null, 'claimed', 'claimed', null);
end $$;

create function api.helper_task_release(p_task uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  u uuid := app.uid();
  t public.helper_tasks;
begin
  select * into t from public.helper_tasks where id = p_task and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Request not found'); end if;
  if t.status <> 'claimed' then perform app.fail('RN409', 'This request is not in anyone''s hands right now.'); end if;
  if t.claimed_by <> u and not app.is_mod() then perform app.fail('RN403', 'Only the person who picked this up, or a moderator, can release it.'); end if;
  update public.helper_tasks set status = 'open', claimed_by = null, claimed_at = null, version = version + 1 where id = t.id;
  perform app.fb_task_event(t.id, n, null, 'released', 'open', null);
end $$;

-- The answer waits for someone else's review; submitting earns nothing by itself.
-- The time it happened must fall between picking the request up and now, so a day cannot be claimed after the fact.
create function api.helper_task_submit(p_task uuid, p_request uuid, p_answer text, p_occurred_at timestamptz) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  u uuid := app.uid();
  t public.helper_tasks;
  ans text := btrim(coalesce(p_answer, ''));
  occ timestamptz := coalesce(p_occurred_at, now());
  prior public.helper_task_submissions;
  sid uuid;
begin
  if p_request is null then perform app.fail('RN422', 'Missing request id'); end if;
  select * into t from public.helper_tasks where id = p_task and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Request not found'); end if;
  -- a retry, a double tap or a second tab with the same submission: hand back the row that already exists
  select * into prior from public.helper_task_submissions where member_id = u and client_request_id = p_request;
  if found then
    if prior.task_id <> t.id then perform app.fail('RN409', 'That answer was already sent for a different request.'); end if;
    return prior.id;
  end if;
  if t.status = 'submitted' and t.claimed_by = u then perform app.fail('RN409', 'Your answer is already waiting for review.'); end if;
  if t.status <> 'claimed' or t.claimed_by <> u then perform app.fail('RN409', 'Pick this request up before answering it.'); end if;
  if char_length(ans) < 3 or char_length(ans) > 400 then perform app.fail('RN422', 'Say what you found in 3 to 400 characters'); end if;
  perform app.fb_check_text(ans, 'answer');
  if occ > now() + interval '2 minutes' then perform app.fail('RN422', 'The time can''t be in the future.'); end if;
  if occ > now() then occ := now(); end if;
  if occ < t.claimed_at then
    perform app.fail('RN422', 'The time can''t be before you picked this request up.');
  end if;
  if not api.rate_check('helper_task_submit', 12, 3600) then
    perform app.fail('RN429', 'That is a lot of answers in an hour. Try again later.');
  end if;
  insert into public.helper_task_submissions (task_id, neighbourhood_id, member_id, client_request_id, answer, occurred_at)
  values (t.id, n, u, p_request, ans, occ) returning id into sid;
  update public.helper_tasks set status = 'submitted', version = version + 1 where id = t.id;
  perform app.fb_task_event(t.id, n, sid, 'submitted', 'submitted', null);
  return sid;
end $$;

-- Approve, or send back with a reason. The reviewer is always the signed-in moderator and never the person
-- who answered. The request row is locked first, so two moderators deciding at once produce one decision.
create function api.helper_task_review(p_submission uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  u uuid := app.uid();
  why text := btrim(coalesce(p_reason, ''));
  tid uuid;
  t public.helper_tasks;
  s public.helper_task_submissions;
begin
  if p_approve is null then perform app.fail('RN422', 'Choose approve or send back'); end if;
  select task_id into tid from public.helper_task_submissions where id = p_submission and neighbourhood_id = n;
  if tid is null then perform app.fail('RN404', 'Answer not found'); end if;
  select * into t from public.helper_tasks where id = tid for update;
  select * into s from public.helper_task_submissions where id = p_submission for update;
  if s.member_id = u then perform app.fail('RN403', 'You cannot review your own answer. Another moderator needs to look at it.'); end if;
  if s.status = 'approved' and p_approve and s.reviewer_id = u then return; end if;      -- double tap
  if s.status <> 'pending' then perform app.fail('RN409', 'Another moderator has already reviewed this answer.'); end if;
  if not p_approve and char_length(why) < 3 then perform app.fail('RN422', 'Say briefly what needs changing'); end if;
  if char_length(why) > 280 then perform app.fail('RN422', 'Keep the reason under 280 characters'); end if;
  perform app.fb_check_text(why, 'reason');
  if p_approve then
    update public.helper_task_submissions
       set status = 'approved', reviewer_id = u, reviewed_at = now(), review_reason = nullif(why, '')
     where id = s.id;
    update public.helper_tasks set status = 'done', closed_at = now(), version = version + 1 where id = t.id;
    perform app.fb_task_event(t.id, n, s.id, 'approved', 'done', why);
  else
    update public.helper_task_submissions
       set status = 'rejected', reviewer_id = u, reviewed_at = now(), review_reason = why
     where id = s.id;
    update public.helper_tasks set status = 'claimed', version = version + 1 where id = t.id;   -- back with the same neighbour to fix
    perform app.fb_task_event(t.id, n, s.id, 'rejected', 'claimed', why);
  end if;
  perform api.audit(n, case when p_approve then 'helper_task.approved' else 'helper_task.rejected' end, 'helper_task', t.id,
                    jsonb_build_object('submission', s.id));
  perform app.fb_week_refresh(n, now());
end $$;

-- The need turned out not to be met: the request opens again and the earlier approval stops counting.
create function api.helper_task_reopen(p_task uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  u uuid := app.uid();
  why text := btrim(coalesce(p_reason, ''));
  t public.helper_tasks;
begin
  if char_length(why) < 3 or char_length(why) > 200 then perform app.fail('RN422', 'Give a short reason'); end if;
  perform app.fb_check_text(why, 'reason');
  select * into t from public.helper_tasks where id = p_task and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Request not found'); end if;
  if t.status not in ('done', 'closed') then perform app.fail('RN409', 'This request is already open.'); end if;
  if exists (select 1 from public.cats c where c.id = t.cat_id and c.state <> 'active') then
    perform app.fail('RN409', 'This cat''s profile is no longer active.');
  end if;
  update public.helper_task_submissions
     set status = 'invalidated', invalidated_by = u, invalidated_at = now(), invalidation_reason = 'Reopened: ' || why
   where task_id = t.id and status = 'approved';
  update public.helper_tasks
     set status = 'open', claimed_by = null, claimed_at = null, closed_at = null, version = version + 1
   where id = t.id;
  perform app.fb_task_event(t.id, n, null, 'reopened', 'open', why);
  perform api.audit(n, 'helper_task.reopened', 'helper_task', t.id, jsonb_build_object('reason', why));
  perform app.fb_week_refresh(n, now());
end $$;

-- The approval itself was wrong: it stops counting and the need stands open again (a moderator can close it
-- with a reason if it is no longer needed). It is never left looking finished.
create function api.helper_task_invalidate(p_submission uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  u uuid := app.uid();
  why text := btrim(coalesce(p_reason, ''));
  tid uuid;
  t public.helper_tasks;
  s public.helper_task_submissions;
begin
  if char_length(why) < 3 or char_length(why) > 200 then perform app.fail('RN422', 'Give a short reason'); end if;
  perform app.fb_check_text(why, 'reason');
  select task_id into tid from public.helper_task_submissions where id = p_submission and neighbourhood_id = n;
  if tid is null then perform app.fail('RN404', 'Answer not found'); end if;
  select * into t from public.helper_tasks where id = tid for update;
  select * into s from public.helper_task_submissions where id = p_submission for update;
  if s.status <> 'approved' then perform app.fail('RN409', 'This answer is not approved, so there is nothing to withdraw.'); end if;
  update public.helper_task_submissions
     set status = 'invalidated', invalidated_by = u, invalidated_at = now(), invalidation_reason = why
   where id = s.id;
  update public.helper_tasks
     set status = 'open', claimed_by = null, claimed_at = null, closed_at = null, version = version + 1
   where id = t.id;
  perform app.fb_task_event(t.id, n, s.id, 'invalidated', 'open', why);
  perform api.audit(n, 'helper_task.approval_invalidated', 'helper_task', t.id, jsonb_build_object('submission', s.id, 'reason', why));
  perform app.fb_week_refresh(n, now());
end $$;

-- No longer needed: closed without credit for anyone. A waiting answer is marked withdrawn.
create function api.helper_task_close(p_task uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  why text := btrim(coalesce(p_reason, ''));
  t public.helper_tasks;
begin
  if char_length(why) < 3 or char_length(why) > 200 then perform app.fail('RN422', 'Give a short reason'); end if;
  perform app.fb_check_text(why, 'reason');
  select * into t from public.helper_tasks where id = p_task and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Request not found'); end if;
  if t.status not in ('open', 'claimed', 'submitted') then perform app.fail('RN409', 'This request is already finished.'); end if;
  update public.helper_task_submissions
     set status = 'withdrawn', review_reason = 'Request closed: ' || why
   where task_id = t.id and status = 'pending';
  update public.helper_tasks
     set status = 'closed', claimed_by = null, claimed_at = null, closed_at = now(), version = version + 1
   where id = t.id;
  perform app.fb_task_event(t.id, n, null, 'closed', 'closed', why);
  perform api.audit(n, 'helper_task.closed', 'helper_task', t.id, jsonb_build_object('reason', why));
  perform app.fb_week_refresh(n, now());
end $$;

-- ───────────────────────── api: Yishun together ─────────────────────────
-- One call for the Home sheet. Returns null when there is nothing to show (guest, off, or hidden), so it can
-- sit inside another read without ever raising. Counts only: no names, no places, no request text.
create function api.fieldbook_together() returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not app.fb_active() then return null; end if;
  return app.fb_week_refresh(app.nid(), now());
exception when others then
  -- Home must never fail because of Fieldbook: say nothing this time and leave a line in the server log.
  raise warning 'fieldbook: weekly list skipped (%)', sqlerrm;
  return null;
end $$;

-- Weeks whose whole list is done and reviewed: one shared postcard each, the same for every member.
create function api.fieldbook_postcards(p_limit integer default 8) returns table (week_start date, unlocked_at timestamptz, total integer)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select w.week_start, w.postcard_unlocked_at, (st.j ->> 'total')::int
    from public.fieldbook_weeks w
    cross join lateral (select app.fb_week_status(w.neighbourhood_id, w.week_start) as j) st
   where app.fb_active() and w.neighbourhood_id = app.nid()
     and w.postcard_unlocked_at is not null
     and (st.j ->> 'total')::int > 0 and (st.j ->> 'done')::int = (st.j ->> 'total')::int
   order by w.week_start desc
   limit least(greatest(coalesce(p_limit, 8), 1), 26)
$$;

-- Aggregate counts for the opt-in pilot (moderators only). Numbers only: no names, text, places or reports.
create function api.helper_task_metrics(p_days integer default 28) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 28), 1), 365));
begin
  return jsonb_build_object(
    'days', least(greatest(coalesce(p_days, 28), 1), 365),
    'requests_eligible', (select count(*) from public.helper_tasks t
                           where t.neighbourhood_id = n and t.created_at >= since and t.status <> 'closed'),
    'requests_done_reviewed', (select count(*) from public.helper_tasks t
                                where t.neighbourhood_id = n and t.created_at >= since and t.status = 'done'),
    'answers_sent_back', (select count(*) from public.helper_task_submissions s
                           where s.neighbourhood_id = n and s.submitted_at >= since and s.status = 'rejected'),
    'approvals_withdrawn', (select count(*) from public.helper_task_submissions s
                             where s.neighbourhood_id = n and s.submitted_at >= since and s.status = 'invalidated'),
    'review_decisions', (select count(*) from public.helper_task_events e
                          where e.neighbourhood_id = n and e.at >= since and e.action in ('approved', 'rejected')),
    'median_hours_to_done', (select round((percentile_cont(0.5) within group (order by extract(epoch from (s.reviewed_at - t.created_at)) / 3600.0))::numeric, 1)
                               from public.helper_tasks t join public.helper_task_submissions s on s.task_id = t.id and s.status = 'approved'
                              where t.neighbourhood_id = n and t.created_at >= since),
    'people_helping', (select count(distinct s.member_id) from public.helper_task_submissions s
                        where s.neighbourhood_id = n and s.submitted_at >= since and s.status = 'approved'),
    'first_sighting_stamps', (select count(*) from public.fieldbook_stamps f
                               where f.neighbourhood_id = n and f.created_at >= since and f.status <> 'merged'),
    'stamps_removed_by_member', (select count(*) from public.fieldbook_stamps f
                                  where f.neighbourhood_id = n and f.status = 'removed' and f.status_at >= since),
    'stamps_invalidated', (select count(*) from public.fieldbook_stamps f
                            where f.neighbourhood_id = n and f.status = 'invalidated' and f.status_at >= since));
end $$;

grant execute on function
  api.fieldbook_state(), api.fieldbook_set_enabled(boolean, text), api.fieldbook_set_hidden(boolean),
  api.fieldbook_cards(uuid), api.fieldbook_card_history(uuid), api.fieldbook_new_stamps(uuid[]),
  api.fieldbook_remove_stamp(uuid), api.fieldbook_invalidate_stamp(uuid, text), api.fieldbook_restore_stamp(uuid, text),
  api.helper_task_create(uuid, text, text, text, uuid, boolean), api.helper_task_claim(uuid), api.helper_task_release(uuid),
  api.helper_task_submit(uuid, uuid, text, timestamptz), api.helper_task_review(uuid, boolean, text),
  api.helper_task_reopen(uuid, text), api.helper_task_invalidate(uuid, text), api.helper_task_close(uuid, text),
  api.fieldbook_together(), api.fieldbook_postcards(integer), api.helper_task_metrics(integer)
  to ranew_app;
