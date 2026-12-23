-- Ranew access rules: identity helpers, server-derived fields, shared-text guard, RLS, grants.
-- Deny by default. ranew_app is the only role that serves user requests; it owns nothing,
-- cannot bypass RLS and proves identity with a session token that only this database can resolve.

-- Error codes used across the app (SQLSTATE class RN):
--   RN401 not signed in · RN403 not allowed · RN404 not found · RN409 conflict · RN422 invalid · RN429 slow down

-- ───────────────────────── identity helpers ─────────────────────────
-- The web server sets app.session_token per transaction. Identity is looked up here, inside the
-- database, so a caller cannot impersonate another user by setting a user id.
create function app.uid() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select s.user_id
  from auth.sessions s
  where s.token_hash = sha256(convert_to(nullif(current_setting('app.session_token', true), ''), 'UTF8'))
    and s.revoked_at is null
    and s.expires_at > now()
$$;

create function app.nid() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select m.neighbourhood_id from public.memberships m
  where m.user_id = app.uid() and m.status = 'active'
$$;

create function app.is_mod() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from public.memberships m
                 where m.user_id = app.uid() and m.status = 'active' and m.role = 'moderator')
$$;

create function app.is_verified() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from public.memberships m
                 where m.user_id = app.uid() and m.status = 'active' and m.verification = 'verified')
$$;

-- True when the given user has ever belonged to the caller's current neighbourhood (to show author names).
create function app.shares_nbhd(other uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from public.memberships m
                 where m.user_id = other and m.neighbourhood_id = app.nid())
$$;

create function app.fail(code text, msg text) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  raise exception using errcode = code, message = msg;
end $$;

-- ───────────────────────── shared-text guard ─────────────────────────
-- Shared fields must not carry locations, contact details or accusations. This is a coarse,
-- documented filter (see docs/evidence/unresolved-risks.md) — it is not a promise of perfect detection.
create function app.unsafe_text_reason(t text) returns text
language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  if t is null or t = '' then return null; end if;
  if t ~ '-?\d{1,3}\.\d{3,}\s*[,;/ ]\s*-?\d{1,3}\.\d{3,}' then return 'coordinates'; end if;
  if t ~* '(https?://|www\.|maps\.app|goo\.gl|\.com/)' then return 'link'; end if;
  if t ~* '[^[:space:]@]+@[^[:space:]@]+\.[a-z]{2,}' then return 'contact'; end if;
  if t ~ '\+?\d([ -]?\d){7,}' then return 'contact'; end if;
  if t ~* '(^|[^[:alnum:]])@[a-z0-9_]{3,}' then return 'contact'; end if;
  if t ~* '\m(whatsapp|telegram|call me|text me|dm me|contact me|my number)\M' then return 'contact'; end if;
  if t ~* '\m(blk|block|blok)\.?\s*\d+' then return 'address'; end if;
  if t ~ '#\s?\d{1,3}\s?-\s?\d{1,4}' then return 'address'; end if;
  if t ~ '(^|[^\d.])\d{6}([^\d]|$)' then return 'address'; end if;
  if t ~* '\m\d{1,4}[a-z]?\s+([a-z]+\s){1,3}(street|road|rd|avenue|ave|lane|drive|crescent|cres)\M' then return 'address'; end if;
  if t ~* '\m(jalan|jln|lorong|lor)\s+[a-z0-9]+' then return 'address'; end if;
  if t ~* '\m(unit|apt|apartment|flat|level|floor|storey)\s*#?\d+' then return 'address'; end if;
  if t ~* '\m(abus\w*|poison\w*|kick(s|ed|ing)?|beat(s|en|ing)?|tortur\w*|cruel\w*|kill(s|ed|ing)?|culprit\w*|suspect\w*|perpetrator\w*|attack(s|ed|ing)?|harm(s|ed|ing)?|hit(s|ting)?|threw|thrown|stole|stolen|dump(s|ed|ing)?)\M' then return 'accusation'; end if;
  return null;
end $$;

create function app.guard_shared_text() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  col text;
  val text;
  why text;
  rec jsonb := to_jsonb(new);
begin
  foreach col in array tg_argv loop
    if jsonb_typeof(rec -> col) = 'array' then
      select string_agg(x, ' | ') into val from jsonb_array_elements_text(rec -> col) x;
    else
      val := rec ->> col;
    end if;
    why := app.unsafe_text_reason(val);
    if why is not null then
      raise exception using errcode = 'RN422', message = 'unsafe_text:' || why || ':' || col;
    end if;
  end loop;
  return new;
end $$;

create trigger guard_text before insert or update on public.cats
  for each row execute function app.guard_shared_text('name', 'aliases', 'coat', 'markings', 'personality_facts', 'bio');
create trigger guard_text before insert or update on public.care_logs
  for each row execute function app.guard_shared_text('note', 'void_reason');
create trigger guard_text before insert or update on public.follow_ups
  for each row execute function app.guard_shared_text('note', 'resolution');
create trigger guard_text before insert or update on public.follow_up_events
  for each row execute function app.guard_shared_text('note');
create trigger guard_text before insert or update on public.photos
  for each row execute function app.guard_shared_text('caption');
create trigger guard_text before insert or update on public.profiles
  for each row execute function app.guard_shared_text('display_name');
create trigger guard_text before insert or update on public.report_updates
  for each row execute function app.guard_shared_text('body');

-- ───────────────────────── server-derived identity, neighbourhood and timestamps ─────────────────────────
-- For any signed-in caller the database overwrites who/where/when. Arguments:
--   0: column that receives the caller id
--   1: jsonb of forced values
--   2: comma-separated columns forced to now()
create function app.stamp() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  u uuid := app.uid();
  patch jsonb;
  col text;
begin
  if u is null then
    return new;          -- migration/seed path (table owner). ranew_app without a session is stopped by RLS.
  end if;
  patch := jsonb_build_object(tg_argv[0], u) || coalesce(tg_argv[1]::jsonb, '{}'::jsonb);
  if tg_table_name <> 'photo_likes' then
    patch := patch || jsonb_build_object('neighbourhood_id', app.nid());
  end if;
  if tg_nargs > 2 and tg_argv[2] <> '' then
    foreach col in array string_to_array(tg_argv[2], ',') loop
      patch := patch || jsonb_build_object(col, now());
    end loop;
  end if;
  return jsonb_populate_record(new, patch);
end $$;

create trigger stamp before insert on public.cats for each row execute function app.stamp(
  'created_by', '{"state":"active","merged_into_id":null,"bio_approved_by":null,"bio_approved_at":null,"portrait_photo_id":null,"version":1}', 'created_at,updated_at');
create trigger stamp before insert on public.cat_locations for each row execute function app.stamp(
  'updated_by', '{}', 'updated_at');
create trigger stamp before insert on public.care_logs for each row execute function app.stamp(
  'author_id', '{"voided_at":null,"voided_by":null,"void_reason":null,"version":1}', 'recorded_at');
create trigger stamp before insert on public.follow_ups for each row execute function app.stamp(
  'created_by', '{"state":"open","assignee_id":null,"claimed_at":null,"resolved_at":null,"resolved_by":null,"resolution":null,"version":1}', 'created_at');
create trigger stamp before insert on public.photos for each row execute function app.stamp(
  'owner_id', '{"removed_at":null,"removed_by":null,"removal_reason":null}', 'created_at');
create trigger stamp before insert on public.photo_likes for each row execute function app.stamp(
  'user_id', '{}', 'created_at');
create trigger stamp before insert on public.reports for each row execute function app.stamp(
  'reporter_id', '{"status":"new","version":1}', 'submitted_at,status_changed_at');
create trigger stamp before insert on public.report_evidence for each row execute function app.stamp(
  'uploader_id', '{"report_id":null}', 'created_at');

-- Opened follow-ups get an event row.
create function app.follow_up_opened() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  insert into public.follow_up_events (follow_up_id, neighbourhood_id, actor_id, action)
  values (new.id, new.neighbourhood_id, new.created_by, 'opened');
  return new;
end $$;
create trigger opened after insert on public.follow_ups for each row execute function app.follow_up_opened();

-- First status row for a report.
create function app.report_opened() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  insert into public.report_status_history (report_id, from_status, to_status, reason, actor_id)
  values (new.id, null, 'new', 'Submitted by reporter', new.reporter_id);
  return new;
end $$;
create trigger opened after insert on public.reports for each row execute function app.report_opened();

-- Care log corrections and voids: keep the previous version, bump the version, derive who/when.
create function app.care_log_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  u uuid := coalesce(app.uid(), old.author_id);
  act text := 'correct';
begin
  if new.cat_id <> old.cat_id then
    return new;      -- only api.merge_cats can do this (ranew_app has no UPDATE right on cat_id); history is moved, not rewritten
  end if;
  if old.voided_at is null and new.voided_at is not null then
    act := 'void';
    new.voided_at := now();
    new.voided_by := u;
  elsif old.voided_at is not null and new.voided_at is null then
    act := 'restore';
    new.voided_by := null;
    new.void_reason := null;
  elsif old.voided_at is not null then
    perform app.fail('RN409', 'This log was voided. Restore it before correcting it.');
  end if;
  if new.occurred_at > now() + interval '2 minutes' then
    perform app.fail('RN422', 'occurred_at cannot be in the future');
  end if;
  new.version := old.version + 1;
  new.author_id := old.author_id;
  new.neighbourhood_id := old.neighbourhood_id;
  new.recorded_at := old.recorded_at;
  new.client_request_id := old.client_request_id;
  new.event_type := old.event_type;
  insert into public.care_log_revisions (log_id, neighbourhood_id, action, before, reason, edited_by)
  values (old.id, old.neighbourhood_id, act,
          jsonb_build_object('amount', old.amount, 'unit', old.unit, 'note', old.note, 'detail', old.detail,
                             'occurred_at', old.occurred_at, 'directly_seen', old.directly_seen, 'version', old.version),
          nullif(current_setting('app.change_reason', true), ''), u);
  return new;
end $$;
create trigger changed before update on public.care_logs for each row execute function app.care_log_changed();

create function app.cat_changed() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  if new.bio is distinct from old.bio then
    new.bio_approved_by := case when new.bio is null then null else coalesce(app.uid(), new.bio_approved_by) end;
    new.bio_approved_at := case when new.bio is null then null else now() end;
  end if;
  if new.portrait_photo_id is distinct from old.portrait_photo_id and new.portrait_photo_id is not null then
    if not exists (select 1 from public.photos p
                   where p.id = new.portrait_photo_id and p.cat_id = new.id and p.visibility = 'neighbourhood') then
      perform app.fail('RN422', 'Portrait must be a shared photo of this cat');
    end if;
  end if;
  return new;
end $$;
create trigger changed before update on public.cats for each row execute function app.cat_changed();

-- Photo state rules. SECURITY INVOKER on purpose: current_user tells a direct write from a moderation function.
create function app.photo_changed() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if old.visibility = 'removed' then
    perform app.fail('RN409', 'This photo was removed');
  end if;
  if current_user = 'ranew_app' then
    if old.visibility = 'held' and new.visibility not in ('held', 'removed') then
      perform app.fail('RN403', 'This photo is held for moderator review');
    end if;
    if new.visibility = 'held' and old.visibility <> 'held' then
      perform app.fail('RN403', 'Use the flag action');
    end if;
    if old.purpose <> 'identify' and new.purpose = 'identify' then
      perform app.fail('RN422', 'A shared photo cannot become a matching upload');
    end if;
    new.owner_id := old.owner_id;
    new.neighbourhood_id := old.neighbourhood_id;
    new.object_key := old.object_key;
    new.thumb_key := old.thumb_key;
    new.created_at := old.created_at;
  end if;
  if new.visibility = 'removed' then
    new.removed_at := now();
    new.removed_by := coalesce(app.uid(), new.removed_by);
    new.is_reference := false;
  end if;
  return new;
end $$;
create trigger changed before update on public.photos for each row execute function app.photo_changed();

create function app.check_time_zone() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.time_zone) then
    perform app.fail('RN422', 'Unknown IANA time zone');
  end if;
  return new;
end $$;
create trigger tz before insert or update on public.neighbourhoods for each row execute function app.check_time_zone();

create function app.nbhd_created() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  insert into public.neighbourhood_revisions (neighbourhood_id) values (new.id);
  return new;
end $$;
create trigger created after insert on public.neighbourhoods for each row execute function app.nbhd_created();

-- Shared-data revision. Confidential tables (reports and friends) never touch it, so the
-- revision, the feed and the summary cannot reveal that a report exists.
create function app.bump_revision() returns trigger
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
  update public.neighbourhood_revisions set revision = revision + 1, updated_at = now() where neighbourhood_id = n;
  return null;
end $$;
create trigger bump after insert or update or delete on public.cats for each row execute function app.bump_revision();
create trigger bump after insert or update or delete on public.care_logs for each row execute function app.bump_revision();
create trigger bump after insert or update or delete on public.follow_ups for each row execute function app.bump_revision();
create trigger bump after insert or update or delete on public.photos for each row execute function app.bump_revision();
create trigger bump after insert or delete on public.photo_likes for each row execute function app.bump_revision();

-- ───────────────────────── row level security ─────────────────────────
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables where schemaname in ('public', 'auth', 'app') loop
    execute format('alter table %I.%I enable row level security', r.schemaname, r.tablename);
  end loop;
end $$;

-- neighbourhood basics
create policy member_read on public.neighbourhoods for select using (id = (select app.nid()));
create policy member_read on public.zones for select using (neighbourhood_id = (select app.nid()));
create policy member_read on public.neighbourhood_revisions for select using (neighbourhood_id = (select app.nid()));

-- people: safe display names only; email never leaves auth.users
create policy read_self_or_neighbour on public.profiles for select
  using (user_id = (select app.uid()) or app.shares_nbhd(user_id));
create policy update_self on public.profiles for update
  using (user_id = (select app.uid())) with check (user_id = (select app.uid()));

create policy read_own_or_moderated on public.memberships for select
  using (user_id = (select app.uid())
         or (neighbourhood_id = (select app.nid()) and (select app.is_mod())));

create policy read_own_or_moderated on public.verification_requests for select
  using (user_id = (select app.uid())
         or (neighbourhood_id = (select app.nid()) and (select app.is_mod())));

create policy moderators_read on public.audit_events for select
  using (neighbourhood_id = (select app.nid()) and (select app.is_mod()));
create policy moderators_read on public.cat_merges for select
  using (neighbourhood_id = (select app.nid()) and (select app.is_mod()));

-- cats
create policy member_read on public.cats for select using (neighbourhood_id = (select app.nid()));
create policy member_add on public.cats for insert
  with check (neighbourhood_id = (select app.nid()) and created_by = (select app.uid()) and state = 'active');
create policy owner_or_moderator_edit on public.cats for update
  using (neighbourhood_id = (select app.nid()) and state = 'active'
         and (created_by = (select app.uid()) or (select app.is_mod())))
  with check (neighbourhood_id = (select app.nid()) and state = 'active');

-- exact cat location: verified active caretakers only. Being a moderator is not enough.
create policy verified_read on public.cat_locations for select
  using (neighbourhood_id = (select app.nid()) and (select app.is_verified()));
create policy verified_add on public.cat_locations for insert
  with check (neighbourhood_id = (select app.nid()) and (select app.is_verified()) and updated_by = (select app.uid()));
create policy verified_edit on public.cat_locations for update
  using (neighbourhood_id = (select app.nid()) and (select app.is_verified()))
  with check (neighbourhood_id = (select app.nid()) and (select app.is_verified()));

-- care logs
create policy member_read on public.care_logs for select using (neighbourhood_id = (select app.nid()));
create policy member_add on public.care_logs for insert
  with check (neighbourhood_id = (select app.nid()) and author_id = (select app.uid()));
create policy author_or_moderator_edit on public.care_logs for update
  using (neighbourhood_id = (select app.nid())
         and (author_id = (select app.uid()) or (select app.is_mod())))
  with check (neighbourhood_id = (select app.nid()));
create policy member_read on public.care_log_revisions for select using (neighbourhood_id = (select app.nid()));

-- follow-ups (state changes go through api.follow_up_* so competing claims are serialised)
create policy member_read on public.follow_ups for select using (neighbourhood_id = (select app.nid()));
create policy member_add on public.follow_ups for insert
  with check (neighbourhood_id = (select app.nid()) and created_by = (select app.uid()) and state = 'open');
create policy member_read on public.follow_up_events for select using (neighbourhood_id = (select app.nid()));

-- photos
create policy read_visible on public.photos for select
  using (owner_id = (select app.uid())
         or (neighbourhood_id = (select app.nid())
             and (visibility = 'neighbourhood'
                  or ((select app.is_mod()) and visibility in ('held', 'removed')))));
create policy owner_add on public.photos for insert
  with check (neighbourhood_id = (select app.nid()) and owner_id = (select app.uid())
              and visibility in ('private', 'neighbourhood', 'held'));
create policy owner_edit on public.photos for update
  using (owner_id = (select app.uid()) and neighbourhood_id = (select app.nid()))
  with check (owner_id = (select app.uid()) and neighbourhood_id = (select app.nid()));

create policy read_on_visible_photo on public.photo_likes for select
  using (exists (select 1 from public.photos p where p.id = photo_id and p.visibility = 'neighbourhood'));
create policy like_as_self on public.photo_likes for insert
  with check (user_id = (select app.uid())
              and exists (select 1 from public.photos p
                          where p.id = photo_id and p.visibility = 'neighbourhood'
                            and p.neighbourhood_id = (select app.nid())));
create policy unlike_own on public.photo_likes for delete using (user_id = (select app.uid()));

create policy read_own_or_moderated on public.photo_flags for select
  using (flagged_by = (select app.uid())
         or (neighbourhood_id = (select app.nid()) and (select app.is_mod())));

-- confidential reports: reporter and same-neighbourhood moderators. Nobody else, for every report type.
create policy reporter_or_moderator_read on public.reports for select
  using (reporter_id = (select app.uid())
         or (neighbourhood_id = (select app.nid()) and (select app.is_mod())));
create policy reporter_add on public.reports for insert
  with check (reporter_id = (select app.uid()) and neighbourhood_id = (select app.nid()) and status = 'new');

-- precise incident location: report access AND verified caretaker, both required.
create policy verified_with_report_access on public.report_locations for select
  using (neighbourhood_id = (select app.nid()) and (select app.is_verified())
         and exists (select 1 from public.reports r where r.id = report_id));
create policy reporter_add on public.report_locations for insert
  with check (neighbourhood_id = (select app.nid())
              and exists (select 1 from public.reports r
                          where r.id = report_id and r.reporter_id = (select app.uid())));

create policy moderators_read on public.report_status_history for select
  using ((select app.is_mod())
         and exists (select 1 from public.reports r where r.id = report_id and r.neighbourhood_id = (select app.nid())));
create policy moderators_read on public.report_notes for select
  using ((select app.is_mod())
         and exists (select 1 from public.reports r where r.id = report_id and r.neighbourhood_id = (select app.nid())));
create policy report_access_read on public.report_updates for select
  using (exists (select 1 from public.reports r where r.id = report_id));

create policy report_access_read on public.report_evidence for select
  using ((report_id is null and uploader_id = (select app.uid()))
         or exists (select 1 from public.reports r where r.id = report_id));
create policy uploader_add on public.report_evidence for insert
  with check (uploader_id = (select app.uid()) and neighbourhood_id = (select app.nid()) and report_id is null);
create policy uploader_attach on public.report_evidence for update
  using (uploader_id = (select app.uid()) and report_id is null)
  with check (uploader_id = (select app.uid())
              and exists (select 1 from public.reports r where r.id = report_id and r.reporter_id = (select app.uid())));
create policy uploader_discard_draft on public.report_evidence for delete
  using (uploader_id = (select app.uid()) and report_id is null);

-- No policies at all (so no runtime access): auth.*, app.rate_events, invites, photo_embeddings, ai_runs.

-- ───────────────────────── grants ─────────────────────────
revoke all on schema public, auth, app, api from public;
revoke all on all tables in schema public, auth, app from public;
revoke all on all functions in schema public, auth, app, api from public;
alter default privileges in schema public, auth, app, api revoke all on functions from public;
alter default privileges revoke execute on functions from public;

grant usage on schema public, app, api to ranew_app;
grant usage on schema auth, api to ranew_auth;

grant execute on function app.uid(), app.nid(), app.is_mod(), app.is_verified(), app.shares_nbhd(uuid),
  app.unsafe_text_reason(text), app.fail(text, text) to ranew_app;

grant select on
  public.neighbourhoods, public.zones, public.neighbourhood_revisions, public.profiles, public.memberships,
  public.verification_requests, public.audit_events, public.cat_merges, public.cats, public.cat_locations,
  public.care_logs, public.care_log_revisions, public.follow_ups, public.follow_up_events, public.photos,
  public.photo_likes, public.photo_flags, public.reports, public.report_locations, public.report_status_history,
  public.report_notes, public.report_updates, public.report_evidence
  to ranew_app;

grant update (display_name) on public.profiles to ranew_app;

grant insert (neighbourhood_id, name, aliases, zone_id, coat, markings, age_estimate_years, age_as_of, sterilised,
              personality_facts, created_by)
  on public.cats to ranew_app;
grant update (name, aliases, zone_id, coat, markings, age_estimate_years, age_as_of, sterilised,
              personality_facts, bio, bio_fact_refs, portrait_photo_id)
  on public.cats to ranew_app;

grant insert (cat_id, neighbourhood_id, description, updated_by) on public.cat_locations to ranew_app;
grant update (description, updated_by, updated_at) on public.cat_locations to ranew_app;

grant insert (neighbourhood_id, cat_id, author_id, client_request_id, event_type, detail, amount, unit, note,
              occurred_at, directly_seen, source)
  on public.care_logs to ranew_app;
grant update (detail, amount, unit, note, occurred_at, directly_seen, voided_at, void_reason)
  on public.care_logs to ranew_app;

grant insert (neighbourhood_id, cat_id, category, origin_log_id, note, created_by) on public.follow_ups to ranew_app;

grant insert (id, neighbourhood_id, owner_id, cat_id, purpose, visibility, is_reference, object_key, thumb_key,
              width, height, bytes, caption, caption_source, reviewed_by_owner, expires_at)
  on public.photos to ranew_app;
grant update (cat_id, purpose, visibility, is_reference, caption, caption_source, reviewed_by_owner, expires_at)
  on public.photos to ranew_app;

grant insert (photo_id, user_id) on public.photo_likes to ranew_app;
grant delete on public.photo_likes to ranew_app;

grant insert (id, neighbourhood_id, reporter_id, cat_id, type, original_observation, reviewed_description,
              description_source, observed_at, zone_id, urgency, client_request_id)
  on public.reports to ranew_app;
grant insert (report_id, neighbourhood_id, precise_location) on public.report_locations to ranew_app;
grant insert (id, neighbourhood_id, uploader_id, object_key, width, height, bytes) on public.report_evidence to ranew_app;
grant update (report_id) on public.report_evidence to ranew_app;
grant delete on public.report_evidence to ranew_app;
