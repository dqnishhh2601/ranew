-- Privileged operations. Every function is SECURITY DEFINER with a pinned search_path, is revoked
-- from PUBLIC, and re-validates the caller inside (never trusts arguments for identity or role).

-- ───────────────────────── auth.* : callable only by ranew_auth (the sign-in pool) ─────────────────────────
create function auth.create_user(p_email text, p_password_hash text, p_display_name text) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid;
begin
  if exists (select 1 from auth.users where lower(email) = lower(p_email)) then
    return null;                                  -- caller shows a generic message (no account enumeration)
  end if;
  insert into auth.users (email, password_hash) values (lower(p_email), p_password_hash) returning id into u;
  insert into public.profiles (user_id, display_name) values (u, p_display_name);
  return u;
end $$;

create function auth.get_login(p_email text) returns table (user_id uuid, password_hash text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select id, password_hash from auth.users where lower(email) = lower(p_email)
$$;

create function auth.login_allowed(p_key bytea) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select count(*) < 8 from auth.login_attempts
  where key_hash = p_key and not ok and at > now() - interval '15 minutes'
$$;

create function auth.record_login(p_key bytea, p_ok boolean) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into auth.login_attempts (key_hash, ok) values (p_key, p_ok);
  delete from auth.login_attempts where at < now() - interval '1 day';
$$;

create function auth.create_session(p_user uuid, p_token_hash bytea, p_ttl_hours integer) returns timestamptz
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare exp timestamptz := now() + make_interval(hours => least(greatest(p_ttl_hours, 1), 24 * 30));
begin
  delete from auth.sessions where expires_at < now() - interval '7 days';
  insert into auth.sessions (user_id, token_hash, expires_at) values (p_user, p_token_hash, exp);
  return exp;
end $$;

create function auth.revoke_session(p_token_hash bytea) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  update auth.sessions set revoked_at = now() where token_hash = p_token_hash and revoked_at is null
$$;

-- Demo sign-in: a real session for a seeded demo account. Refuses any non-demo user.
create function auth.demo_user(p_email text) returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select id from auth.users where lower(email) = lower(p_email) and is_demo
$$;

create function auth.create_recovery(p_email text, p_token_hash bytea) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid;
begin
  select id into u from auth.users where lower(email) = lower(p_email) and not is_demo;
  if u is null then return false; end if;
  if (select count(*) from auth.recovery_tokens where user_id = u and created_at > now() - interval '1 hour') >= 3 then
    return false;
  end if;
  insert into auth.recovery_tokens (token_hash, user_id, expires_at) values (p_token_hash, u, now() + interval '30 minutes');
  return true;
end $$;

create function auth.consume_recovery(p_token_hash bytea, p_password_hash text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid;
begin
  update auth.recovery_tokens set used_at = now()
  where token_hash = p_token_hash and used_at is null and expires_at > now()
  returning user_id into u;
  if u is null then return false; end if;
  update auth.users set password_hash = p_password_hash where id = u;
  update auth.sessions set revoked_at = now() where user_id = u and revoked_at is null;   -- sign out everywhere
  return true;
end $$;

-- Housekeeping for the server (not a user): returns storage keys whose rows were purged.
create function auth.purge_expired() returns table (object_key text)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  return query
    with gone as (
      delete from public.photos p
      where (p.expires_at is not null and p.expires_at < now())
         or (p.visibility = 'removed' and p.removed_at < now() - interval '5 minutes')
      returning p.object_key, p.thumb_key
    )
    select g.object_key from gone g union all select g.thumb_key from gone g;
  return query
    delete from public.report_evidence e
    where e.report_id is null and e.created_at < now() - interval '2 hours'
    returning e.object_key;
  delete from app.rate_events where at < now() - interval '1 day';
end $$;

-- Every storage key the database still knows about (for orphan sweeps).
create function auth.known_object_keys() returns table (object_key text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select p.object_key from public.photos p
  union all select p.thumb_key from public.photos p
  union all select e.object_key from public.report_evidence e
$$;

grant execute on function
  auth.create_user(text, text, text), auth.get_login(text), auth.login_allowed(bytea), auth.record_login(bytea, boolean),
  auth.create_session(uuid, bytea, integer), auth.revoke_session(bytea), auth.demo_user(text),
  auth.create_recovery(text, bytea), auth.consume_recovery(bytea, text), auth.purge_expired(), auth.known_object_keys()
  to ranew_auth;

-- ───────────────────────── helpers ─────────────────────────
create function api.require_member() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid;
begin
  if app.uid() is null then perform app.fail('RN401', 'Sign in to continue'); end if;
  n := app.nid();
  if n is null then perform app.fail('RN403', 'Join a neighbourhood first'); end if;
  return n;
end $$;

create function api.require_moderator() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_member();
begin
  if not app.is_mod() then perform app.fail('RN403', 'Moderators only'); end if;
  return n;
end $$;

create function api.audit(p_nbhd uuid, p_action text, p_type text, p_id uuid, p_detail jsonb) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into public.audit_events (neighbourhood_id, actor_id, action, subject_type, subject_id, detail)
  values (p_nbhd, app.uid(), p_action, p_type, p_id, coalesce(p_detail, '{}'))
$$;

-- Sliding-window limiter. Returns false when the caller should slow down.
create function api.rate_check(p_action text, p_max integer, p_window_seconds integer) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid := app.uid(); n integer;
begin
  if u is null then perform app.fail('RN401', 'Sign in to continue'); end if;
  select count(*) into n from app.rate_events
  where user_id = u and action = p_action and at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then return false; end if;
  insert into app.rate_events (user_id, action) values (u, p_action);
  return true;
end $$;

create function api.log_ai_run(p_task text, p_provider text, p_model text, p_latency_ms integer, p_outcome text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into public.ai_runs (neighbourhood_id, task, provider, model, latency_ms, outcome)
  select app.nid(), left(p_task, 40), left(p_provider, 40), left(p_model, 120), p_latency_ms, p_outcome
  where app.uid() is not null
$$;

-- ───────────────────────── membership ─────────────────────────
create function api.join_with_invite(p_code text) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  u uuid := app.uid();
  inv public.invites;
  m uuid;
begin
  if u is null then perform app.fail('RN401', 'Sign in to continue'); end if;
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

create function api.request_verification(p_note text) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  m public.memberships;
  r uuid;
begin
  select * into m from public.memberships where user_id = app.uid() and status = 'active' for update;
  if m.verification = 'verified' then perform app.fail('RN409', 'You are already verified'); end if;
  if m.verification = 'pending' then perform app.fail('RN409', 'Your request is already pending'); end if;
  insert into public.verification_requests (neighbourhood_id, membership_id, user_id, note)
  values (n, m.id, m.user_id, nullif(btrim(p_note), '')) returning id into r;
  update public.memberships set verification = 'pending', updated_at = now() where id = m.id;
  perform api.audit(n, 'verification.requested', 'membership', m.id, '{}');
  return r;
end $$;

create function api.decide_verification(p_request uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  r public.verification_requests;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('RN422', 'Give a short reason'); end if;
  select * into r from public.verification_requests where id = p_request and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Request not found'); end if;
  if r.user_id = app.uid() then perform app.fail('RN403', 'You cannot decide your own verification'); end if;
  if r.status <> 'pending' then perform app.fail('RN409', 'This request was already decided'); end if;
  update public.verification_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = app.uid(), decided_at = now(), reason = btrim(p_reason)
   where id = r.id;
  update public.memberships
     set verification = case when p_approve then 'verified' else 'rejected' end, updated_at = now()
   where id = r.membership_id and status = 'active';
  perform api.audit(n, case when p_approve then 'verification.approved' else 'verification.rejected' end,
                    'membership', r.membership_id, jsonb_build_object('reason', btrim(p_reason)));
end $$;

create function api.revoke_verification(p_membership uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  m public.memberships;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('RN422', 'Give a short reason'); end if;
  select * into m from public.memberships where id = p_membership and neighbourhood_id = n and status = 'active' for update;
  if not found then perform app.fail('RN404', 'Member not found'); end if;
  if m.user_id = app.uid() then perform app.fail('RN403', 'You cannot change your own verification'); end if;
  if m.verification <> 'verified' then perform app.fail('RN409', 'This member is not verified'); end if;
  update public.memberships set verification = 'revoked', updated_at = now() where id = m.id;
  perform api.audit(n, 'verification.revoked', 'membership', m.id, jsonb_build_object('reason', btrim(p_reason)));
end $$;

-- ───────────────────────── follow-ups ─────────────────────────
-- Row lock + state check = competing "I'll check" taps resolve to exactly one claimant.
create function api.follow_up_act(p_id uuid, p_action text, p_text text) returns public.follow_ups
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  u uuid := app.uid();
  f public.follow_ups;
  txt text := nullif(btrim(coalesce(p_text, '')), '');
  why text;
begin
  select * into f from public.follow_ups where id = p_id and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Follow-up not found'); end if;
  why := app.unsafe_text_reason(txt);
  if why is not null then perform app.fail('RN422', 'unsafe_text:' || why || ':note'); end if;

  if p_action = 'claim' then
    if f.state <> 'open' then perform app.fail('RN409', 'follow_up_not_open:' || f.state); end if;
    update public.follow_ups set state = 'claimed', assignee_id = u, claimed_at = now(), version = version + 1
     where id = f.id returning * into f;
    insert into public.follow_up_events (follow_up_id, neighbourhood_id, actor_id, action) values (f.id, n, u, 'claimed');
  elsif p_action = 'release' then
    if f.state <> 'claimed' then perform app.fail('RN409', 'follow_up_not_claimed:' || f.state); end if;
    if f.assignee_id <> u and not app.is_mod() then perform app.fail('RN403', 'Only the person checking can release this'); end if;
    update public.follow_ups set state = 'open', assignee_id = null, claimed_at = null, version = version + 1
     where id = f.id returning * into f;
    insert into public.follow_up_events (follow_up_id, neighbourhood_id, actor_id, action, note) values (f.id, n, u, 'released', txt);
  elsif p_action = 'resolve' then
    if f.state = 'resolved' then perform app.fail('RN409', 'follow_up_already_resolved'); end if;
    if txt is null or char_length(txt) < 3 then perform app.fail('RN422', 'Describe what you observed'); end if;
    update public.follow_ups set state = 'resolved', assignee_id = null, resolved_at = now(), resolved_by = u,
           resolution = txt, version = version + 1
     where id = f.id returning * into f;
    insert into public.follow_up_events (follow_up_id, neighbourhood_id, actor_id, action, note) values (f.id, n, u, 'resolved', txt);
  elsif p_action = 'reopen' then
    if f.state <> 'resolved' then perform app.fail('RN409', 'follow_up_not_resolved:' || f.state); end if;
    update public.follow_ups set state = 'open', resolved_at = null, resolved_by = null, resolution = null,
           claimed_at = null, version = version + 1
     where id = f.id returning * into f;
    insert into public.follow_up_events (follow_up_id, neighbourhood_id, actor_id, action, note) values (f.id, n, u, 'reopened', txt);
  else
    perform app.fail('RN422', 'Unknown action');
  end if;
  return f;
end $$;

-- ───────────────────────── photos ─────────────────────────
create function api.flag_photo(p_photo uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  p public.photos;
begin
  select * into p from public.photos where id = p_photo and neighbourhood_id = n and visibility = 'neighbourhood' for update;
  if not found then perform app.fail('RN404', 'Photo not found'); end if;
  insert into public.photo_flags (photo_id, neighbourhood_id, flagged_by, reason)
  values (p.id, n, app.uid(), p_reason) on conflict (photo_id, flagged_by) do nothing;
  -- Conservative: one flag hides the photo from the neighbourhood until a moderator looks.
  update public.photos set visibility = 'held' where id = p.id;
  update public.cats set portrait_photo_id = null where portrait_photo_id = p.id;
  perform api.audit(n, 'photo.flagged', 'photo', p.id, jsonb_build_object('reason', p_reason));
end $$;

create function api.moderate_photo(p_photo uuid, p_action text, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  p public.photos;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('RN422', 'Give a short reason'); end if;
  select * into p from public.photos
  where id = p_photo and neighbourhood_id = n and visibility in ('held', 'neighbourhood') for update;
  if not found then perform app.fail('RN404', 'Photo not found'); end if;
  if p_action = 'restore' then
    if p.visibility <> 'held' then perform app.fail('RN409', 'This photo is not held'); end if;
    update public.photos set visibility = 'neighbourhood' where id = p.id;
  elsif p_action = 'remove' then
    update public.cats set portrait_photo_id = null where portrait_photo_id = p.id;
    update public.photos set visibility = 'removed', removed_by = app.uid(), removal_reason = btrim(p_reason) where id = p.id;
    delete from public.photo_embeddings where photo_id = p.id;
  else
    perform app.fail('RN422', 'Unknown action');
  end if;
  update public.photo_flags set resolved_at = now(), resolved_by = app.uid() where photo_id = p.id and resolved_at is null;
  perform api.audit(n, 'photo.' || p_action, 'photo', p.id, jsonb_build_object('reason', btrim(p_reason)));
end $$;

-- A photo that stops being shared can no longer be a portrait or a matching reference.
create function app.photo_unshared() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if new.visibility <> 'neighbourhood' and old.visibility = 'neighbourhood' then
    update public.cats set portrait_photo_id = null where portrait_photo_id = new.id;
    delete from public.photo_embeddings where photo_id = new.id;
  end if;
  return null;
end $$;
create trigger unshared after update on public.photos for each row execute function app.photo_unshared();

-- ───────────────────────── embeddings and matching ─────────────────────────
create function app.dot(a real[], b real[]) returns double precision
language sql immutable parallel safe set search_path = pg_catalog, pg_temp as $$
  select coalesce(sum(x::float8 * y::float8), 0) from unnest(a, b) as t (x, y)
$$;

create function api.store_embedding(p_photo uuid, p_model text, p_embedding real[]) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
  norm double precision := sqrt(app.dot(p_embedding, p_embedding));
begin
  if not exists (select 1 from public.photos where id = p_photo and neighbourhood_id = n and owner_id = app.uid()) then
    perform app.fail('RN404', 'Photo not found');
  end if;
  if p_embedding is null then
    insert into public.photo_embeddings (photo_id, neighbourhood_id, model_version, dims, state)
    values (p_photo, n, p_model, 8, 'failed')
    on conflict (photo_id) do update set state = 'failed', embedding = null, model_version = excluded.model_version;
    return;
  end if;
  if norm < 0.99 or norm > 1.01 then perform app.fail('RN422', 'Embedding must be unit length'); end if;
  insert into public.photo_embeddings (photo_id, neighbourhood_id, model_version, dims, embedding, state)
  values (p_photo, n, p_model, array_length(p_embedding, 1), p_embedding, 'ready')
  on conflict (photo_id) do update
    set embedding = excluded.embedding, dims = excluded.dims, model_version = excluded.model_version, state = 'ready';
end $$;

-- Cosine similarity of a query vector against confirmed reference photos of ACTIVE cats in the
-- caller's own neighbourhood. Returns scores per reference photo; never returns a vector.
create function api.match_refs(p_query real[], p_model text)
returns table (cat_id uuid, photo_id uuid, similarity double precision)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_member();
begin
  return query
    select p.cat_id, p.id, app.dot(e.embedding, p_query)
    from public.photo_embeddings e
    join public.photos p on p.id = e.photo_id
    join public.cats c on c.id = p.cat_id
    where e.neighbourhood_id = n
      and e.state = 'ready'
      and e.model_version = p_model
      and e.dims = array_length(p_query, 1)
      and p.is_reference and p.visibility = 'neighbourhood'
      and c.state = 'active' and c.neighbourhood_id = n;
end $$;

-- ───────────────────────── confidential reports ─────────────────────────
create function api.report_transition(p_report uuid, p_to text, p_reason text, p_expected_version integer,
                                      p_referral_confirmed boolean default false)
returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  r public.reports;
  ok boolean;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('RN422', 'Give a reason for this change'); end if;
  select * into r from public.reports where id = p_report and neighbourhood_id = n for update;
  if not found then perform app.fail('RN404', 'Report not found'); end if;
  if r.version <> p_expected_version then
    perform app.fail('RN409', 'report_changed:' || r.status);     -- someone else updated it first
  end if;
  ok := (r.status, p_to) in (('new', 'reviewing'), ('reviewing', 'referred'), ('reviewing', 'closed'),
                             ('referred', 'closed'), ('closed', 'reviewing'));
  if not ok then perform app.fail('RN422', 'report_bad_transition:' || r.status || '>' || coalesce(p_to, '')); end if;
  if p_to = 'referred' and not coalesce(p_referral_confirmed, false) then
    perform app.fail('RN422', 'Confirm that a person has made the referral');
  end if;
  update public.reports set status = p_to, status_changed_at = now(), version = version + 1 where id = r.id;
  insert into public.report_status_history (report_id, from_status, to_status, reason, actor_id)
  values (r.id, r.status, p_to, btrim(p_reason), app.uid());
  perform api.audit(n, 'report.status', 'report', r.id, jsonb_build_object('from', r.status, 'to', p_to));
  return r.version + 1;
end $$;

create function api.report_add_note(p_report uuid, p_body text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_moderator();
begin
  if not exists (select 1 from public.reports where id = p_report and neighbourhood_id = n) then
    perform app.fail('RN404', 'Report not found');
  end if;
  insert into public.report_notes (report_id, body, author_id) values (p_report, btrim(p_body), app.uid());
end $$;

create function api.report_add_update(p_report uuid, p_body text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_moderator();
begin
  if not exists (select 1 from public.reports where id = p_report and neighbourhood_id = n) then
    perform app.fail('RN404', 'Report not found');
  end if;
  insert into public.report_updates (report_id, body, author_id) values (p_report, btrim(p_body), app.uid());
  perform api.audit(n, 'report.update_sent', 'report', p_report, '{}');
end $$;

-- ───────────────────────── merging duplicate cats ─────────────────────────
-- Counts shown to the moderator before confirming. Confidential report totals are deliberately absent.
create function api.merge_preview(p_source uuid, p_target uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_moderator();
begin
  if p_source = p_target then perform app.fail('RN422', 'Choose two different cats'); end if;
  if (select count(*) from public.cats where id in (p_source, p_target) and neighbourhood_id = n and state = 'active') <> 2 then
    perform app.fail('RN404', 'Both cats must be active cats in your neighbourhood');
  end if;
  return jsonb_build_object(
    'care_logs', (select count(*) from public.care_logs where cat_id = p_source),
    'photos', (select count(*) from public.photos where cat_id = p_source and visibility in ('neighbourhood', 'held')),
    'follow_ups', (select count(*) from public.follow_ups where cat_id = p_source));
end $$;

-- p_choices: {"name":"source|target","zone_id":…,"coat":…,"markings":…,"age":…,"sterilised":…,"bio":…,"portrait":…,"location":…}
-- p_fail_after_move exists only so tests can prove the whole merge rolls back.
create function api.merge_cats(p_source uuid, p_target uuid, p_choices jsonb, p_source_version integer,
                               p_target_version integer, p_fail_after_move boolean default false)
returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_moderator();
  s public.cats;
  t public.cats;
  moved jsonb;
  c_logs integer; c_photos integer; c_follow integer; c_reports integer;
  pick_source boolean;
  new_aliases text[];
  merge_id uuid;
begin
  if p_source = p_target then perform app.fail('RN422', 'Choose two different cats'); end if;
  -- lock in id order so two moderators merging opposite ways cannot deadlock
  perform 1 from public.cats where id in (p_source, p_target) order by id for update;
  select * into s from public.cats where id = p_source and neighbourhood_id = n;
  select * into t from public.cats where id = p_target and neighbourhood_id = n;
  if s.id is null or t.id is null then perform app.fail('RN404', 'Both cats must be in your neighbourhood'); end if;
  if s.state <> 'active' or t.state <> 'active' then perform app.fail('RN409', 'cat_already_merged'); end if;
  if s.version <> p_source_version or t.version <> p_target_version then perform app.fail('RN409', 'cat_changed'); end if;

  update public.care_logs set cat_id = t.id where cat_id = s.id;
  get diagnostics c_logs = row_count;
  update public.photos set cat_id = t.id where cat_id = s.id and visibility <> 'removed';
  get diagnostics c_photos = row_count;
  update public.follow_ups set cat_id = t.id where cat_id = s.id;
  get diagnostics c_follow = row_count;
  update public.reports set cat_id = t.id where cat_id = s.id;            -- private reference kept; count is not reported
  get diagnostics c_reports = row_count;

  if p_fail_after_move then
    perform app.fail('RN409', 'merge_test_failure');
  end if;

  select array_agg(distinct a) into new_aliases
  from unnest(t.aliases || s.aliases || array[case when coalesce(p_choices ->> 'name', 'target') = 'source' then t.name else s.name end]) a
  where a is not null and btrim(a) <> ''
    and lower(a) <> lower(case when coalesce(p_choices ->> 'name', 'target') = 'source' then s.name else t.name end);

  -- exact location follows the same choice; untouched unless the source one is chosen
  if coalesce(p_choices ->> 'location', 'target') = 'source' and exists (select 1 from public.cat_locations where cat_id = s.id) then
    delete from public.cat_locations where cat_id = t.id;
    update public.cat_locations set cat_id = t.id where cat_id = s.id;
  elsif not exists (select 1 from public.cat_locations where cat_id = t.id) then
    update public.cat_locations set cat_id = t.id where cat_id = s.id;
  else
    delete from public.cat_locations where cat_id = s.id;
  end if;

  update public.cats set state = 'merged', merged_into_id = t.id, portrait_photo_id = null where id = s.id;

  update public.cats set
    name = case when coalesce(p_choices ->> 'name', 'target') = 'source' then s.name else t.name end,
    aliases = coalesce(new_aliases[1:12], '{}'),
    zone_id = case when coalesce(p_choices ->> 'zone_id', 'target') = 'source' then s.zone_id else t.zone_id end,
    coat = case when coalesce(p_choices ->> 'coat', 'target') = 'source' then s.coat else t.coat end,
    markings = case when coalesce(p_choices ->> 'markings', 'target') = 'source' then s.markings else t.markings end,
    age_estimate_years = case when coalesce(p_choices ->> 'age', 'target') = 'source' then s.age_estimate_years else t.age_estimate_years end,
    age_as_of = case when coalesce(p_choices ->> 'age', 'target') = 'source' then s.age_as_of else t.age_as_of end,
    sterilised = case when coalesce(p_choices ->> 'sterilised', 'target') = 'source' then s.sterilised else t.sterilised end,
    bio = case when coalesce(p_choices ->> 'bio', 'target') = 'source' then s.bio else t.bio end,
    bio_fact_refs = case when coalesce(p_choices ->> 'bio', 'target') = 'source' then s.bio_fact_refs else t.bio_fact_refs end,
    personality_facts = (select coalesce(array_agg(distinct f), '{}') from unnest(t.personality_facts || s.personality_facts) f)[1:12],
    portrait_photo_id = case when coalesce(p_choices ->> 'portrait', 'target') = 'source'
                             then coalesce(s.portrait_photo_id, t.portrait_photo_id)
                             else coalesce(t.portrait_photo_id, s.portrait_photo_id) end
  where id = t.id;

  moved := jsonb_build_object('care_logs', c_logs, 'photos', c_photos, 'follow_ups', c_follow);
  insert into public.cat_merges (neighbourhood_id, source_cat_id, target_cat_id, field_choices, moved, merged_by)
  values (n, s.id, t.id, coalesce(p_choices, '{}'), moved, app.uid()) returning id into merge_id;
  perform api.audit(n, 'cat.merged', 'cat', t.id, jsonb_build_object('source', s.id, 'merge', merge_id) || moved);
  return t.id;
end $$;

-- Follow a chain of merges to the surviving cat (old profile links keep working).
create function api.resolve_cat(p_cat uuid) returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  n uuid := api.require_member();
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

grant execute on function
  api.require_member(), api.require_moderator(), api.rate_check(text, integer, integer),
  api.log_ai_run(text, text, text, integer, text), api.join_with_invite(text), api.request_verification(text),
  api.decide_verification(uuid, boolean, text), api.revoke_verification(uuid, text),
  api.follow_up_act(uuid, text, text), api.flag_photo(uuid, text), api.moderate_photo(uuid, text, text),
  api.store_embedding(uuid, text, real[]), api.match_refs(real[], text),
  api.report_transition(uuid, text, text, integer, boolean), api.report_add_note(uuid, text),
  api.report_add_update(uuid, text), api.merge_preview(uuid, uuid),
  api.merge_cats(uuid, uuid, jsonb, integer, integer, boolean), api.resolve_cat(uuid)
  to ranew_app;
