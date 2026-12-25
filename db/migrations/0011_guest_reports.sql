-- 0011: a guest can send a report, and verified caretakers can answer it. Forward-only.
--
-- Why
--   Telling the people who care for a cat that something is wrong is the reason a passer-by opens the app. Until
--   now only an account holder could do it, and only moderators could read it.
--
-- What changes
--   * A guest (a server-issued, expiring visitor of the fictional demo neighbourhood, see 0006) may insert a row
--     in public.reports. Words only: the exact-place table and the evidence table stay closed to guests.
--   * A guest's report is marked from_guest by the database, never by the browser.
--   * A guest's report other than "possible abuse" can be read by the verified caretakers of that neighbourhood,
--     not only by its moderators. A report from an account holder is exactly as private as before, and so is
--     every "possible abuse" report, whoever sent it.
--   * A verified caretaker can take such a report ("I'll check"), give it back, and record what they found. Each
--     step writes a fixed sentence the reporter can read. Closing a report stays a moderator's decision.
--   * A report outlives the guest who sent it: when the guest expires the reporter link is cleared, not the report.
--
-- What does not change
--   Nothing here touches the map, the feed, the shared revision counter, metrics or the collection game. A report
--   earns nothing for anybody.

-- ───────────────────────── columns ─────────────────────────
alter table public.reports
  alter column reporter_id drop not null,
  add column from_guest     boolean not null default false,
  add column check_by       uuid references auth.users on delete set null,
  add column check_taken_at timestamptz,
  add column check_outcome  text check (check_outcome in ('seen_ok', 'needs_care', 'not_found')),
  add column check_done_at  timestamptz,
  add column check_done_by  uuid references auth.users on delete set null;
alter table public.reports
  add constraint reports_check_done_shape check ((check_outcome is null) = (check_done_at is null)),
  add constraint reports_check_guest_only check (from_guest or (check_by is null and check_outcome is null));
create index reports_guest_open_idx on public.reports (neighbourhood_id, submitted_at) where from_guest and status <> 'closed';

-- ───────────────────────── what a guest may write ─────────────────────────
-- Runs for every insert. For a guest it also holds the text to the shared-text rules for contact details, links,
-- coordinates and addresses (the words reach more people than a member's report does, and the demo is public),
-- and it limits how many reports one guest and all guests together can send.
create function app.report_guest_rules() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  u uuid := app.uid();
  why text;
  n integer;
begin
  if u is null then return new; end if;                 -- migration and seed path (table owner)
  new.from_guest := app.is_guest();
  new.check_by := null; new.check_taken_at := null; new.check_outcome := null; new.check_done_at := null; new.check_done_by := null;
  if not new.from_guest then return new; end if;

  new.description_source := 'original';
  new.reviewed_description := new.original_observation;
  why := app.unsafe_text_reason(new.original_observation);
  if why in ('coordinates', 'link', 'contact', 'address') then
    raise exception using errcode = 'RN422', message = 'unsafe_text:' || why || ':original_observation';
  end if;

  select count(*) into n from public.reports r where r.reporter_id = u and r.submitted_at > now() - interval '1 hour';
  if n >= 3 then perform app.fail('RN429', 'guest_report_limit'); end if;
  select count(*) into n from public.reports r where r.reporter_id = u;
  if n >= 10 then perform app.fail('RN429', 'guest_report_limit'); end if;
  select count(*) into n from public.reports r
   where r.from_guest and r.neighbourhood_id = app.nid() and r.submitted_at > now() - interval '1 day';
  if n >= 60 then perform app.fail('RN429', 'guest_report_busy'); end if;
  return new;
end $$;
create trigger guest_rules before insert on public.reports for each row execute function app.report_guest_rules();

-- The first history row is written by app.report_opened (0002) with the reporter as its actor. A report that
-- arrives with no reporter link (the seeded example of a guest's report) has none to name.
alter table public.report_status_history alter column actor_id drop not null;

-- ───────────────────────── who may write and read ─────────────────────────
drop policy no_guest_insert on public.reports;          -- reporter_add from 0002 still applies: own row, own neighbourhood, status new
-- report_locations and report_evidence keep their no_guest_* policies from 0006.

create policy verified_caretakers_read_guest_reports on public.reports for select
  using (from_guest and type <> 'possible_abuse'
         and neighbourhood_id = (select app.nid())
         and (select app.is_verified()) and not (select app.is_guest()));
-- report_updates follows report access (0002), so the same caretakers can read what the reporter was told.
-- report_notes and report_status_history remain moderators only.

-- ───────────────────────── a caretaker answers ─────────────────────────
create function app.report_check_sentence(p_step text, p_cat text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case p_step
    when 'take'       then 'A caretaker has read your report and is going to check' || coalesce(' on ' || p_cat, '') || '.'
    when 'release'    then 'The caretaker who was going to check could not go after all. Your report is open for another caretaker.'
    when 'seen_ok'    then 'A caretaker checked' || coalesce(' on ' || p_cat, '') || ' and did not find a problem. Thank you for telling us.'
    when 'needs_care' then 'A caretaker checked' || coalesce(' on ' || p_cat, '') || ' and agrees that care is needed. The caretakers here are following up. Thank you for telling us.'
    when 'not_found'  then 'A caretaker went to look and could not find ' || coalesce(p_cat, 'the cat') || '. Caretakers will keep watching. Thank you for telling us.'
  end
$$;

-- p_action: 'take', 'release', or 'done' with p_outcome in ('seen_ok', 'needs_care', 'not_found').
-- Returns the report's new version.
create function api.report_check(p_report uuid, p_action text, p_outcome text default null) returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  u uuid := app.uid();
  r public.reports;
  cat text;
  step text;
begin
  if not (app.is_verified() or app.is_mod()) then perform app.fail('RN403', 'Verified caretakers only'); end if;
  select * into r from public.reports
   where id = p_report and neighbourhood_id = n and from_guest and type <> 'possible_abuse' for update;
  if not found then perform app.fail('RN404', 'Report not found'); end if;
  if r.status = 'closed' then perform app.fail('RN422', 'report_check_closed'); end if;
  if r.check_done_at is not null then perform app.fail('RN409', 'report_check_done'); end if;
  select c.name into cat from public.cats c where c.id = r.cat_id and c.state = 'active';

  if p_action = 'take' then
    if r.check_by is not null and r.check_by <> u then perform app.fail('RN409', 'report_check_taken'); end if;
    if r.check_by = u then return r.version; end if;            -- a second tap changes nothing
    update public.reports set check_by = u, check_taken_at = now(), version = version + 1,
           status = case when status = 'new' then 'reviewing' else status end,
           status_changed_at = case when status = 'new' then now() else status_changed_at end
     where id = r.id;
    if r.status = 'new' then
      insert into public.report_status_history (report_id, from_status, to_status, reason, actor_id)
      values (r.id, 'new', 'reviewing', 'A caretaker took this report to check', u);
    end if;
    step := 'take';
  elsif p_action = 'release' then
    if r.check_by is null then perform app.fail('RN409', 'report_check_not_taken'); end if;
    if r.check_by <> u and not app.is_mod() then perform app.fail('RN403', 'Only the caretaker who took this report, or a moderator, can give it back'); end if;
    update public.reports set check_by = null, check_taken_at = null, version = version + 1 where id = r.id;
    step := 'release';
  elsif p_action = 'done' then
    if p_outcome is null or p_outcome not in ('seen_ok', 'needs_care', 'not_found') then
      perform app.fail('RN422', 'Say what you found');
    end if;
    if r.check_by is not null and r.check_by <> u then perform app.fail('RN409', 'report_check_taken'); end if;
    update public.reports set check_by = u, check_taken_at = coalesce(check_taken_at, now()),
           check_outcome = p_outcome, check_done_at = now(), check_done_by = u, version = version + 1,
           status = case when status = 'new' then 'reviewing' else status end,
           status_changed_at = case when status = 'new' then now() else status_changed_at end
     where id = r.id;
    if r.status = 'new' then
      insert into public.report_status_history (report_id, from_status, to_status, reason, actor_id)
      values (r.id, 'new', 'reviewing', 'A caretaker checked and recorded what they found', u);
    end if;
    step := p_outcome;
  else
    perform app.fail('RN422', 'Unknown action');
  end if;

  insert into public.report_updates (report_id, body, author_id) values (r.id, app.report_check_sentence(step, cat), u);
  perform api.audit(n, 'report.check', 'report', r.id, jsonb_build_object('action', p_action, 'outcome', p_outcome));
  return r.version + 1;
end $$;
grant execute on function api.report_check(uuid, text, text) to ranew_app;

-- ───────────────────────── a report outlives its guest ─────────────────────────
-- Same function as 0006 with one statement added before the guests are deleted.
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
  -- A guest's report stays for the caretakers; only the link to the vanished guest goes.
  update public.reports r set reporter_id = null from auth.guests g where r.reporter_id = g.user_id and g.expires_at < now();
  delete from auth.users u using auth.guests g where g.user_id = u.id and g.expires_at < now();
end $$;
