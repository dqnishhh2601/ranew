-- 0004: product metrics (counts only, no content) and tidier embedding cleanup.

create table public.metric_events (
  id               bigint generated always as identity primary key,
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  user_id          uuid not null,
  name             text not null check (name in (
    'identify_started', 'identify_candidates', 'identify_no_match', 'identify_confirmed', 'identify_none_of_these',
    'identify_photo_saved', 'smartlog_parsed', 'smartlog_saved', 'smartlog_voice', 'summary_ai', 'summary_template',
    'bio_drafted', 'bio_approved', 'caption_suggested', 'caption_used', 'report_helper_used', 'report_submitted',
    'follow_up_claimed', 'photo_shared')),
  at               timestamptz not null default now()
);
create index metric_events_idx on public.metric_events (neighbourhood_id, name, at);
alter table public.metric_events enable row level security;
-- (not FORCEd: like every other table here, the owner-run functions below must be able to write it;
--  the runtime role has no grant and no policy, so it cannot read or write the table at all)
revoke all on public.metric_events from public;
-- no policies and no grants: only the two functions below touch it

create function api.track(p_name text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_member();
begin
  insert into public.metric_events (neighbourhood_id, user_id, name) values (n, app.uid(), p_name);
exception when check_violation then
  null; -- unknown metric names are ignored rather than failing a user action
end $$;

-- Moderators see aggregate counts for their own neighbourhood. Report metrics are excluded so the
-- existence or volume of confidential reports is never shown here.
create function api.metrics_summary(p_days integer default 30)
returns table (name text, events bigint, people bigint)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_moderator();
begin
  return query
    select m.name, count(*), count(distinct m.user_id)
    from public.metric_events m
    where m.neighbourhood_id = n and m.at > now() - make_interval(days => least(greatest(p_days, 1), 365))
      and m.name not like 'report\_%'
    group by m.name order by m.name;
end $$;

grant execute on function api.track(text), api.metrics_summary(integer) to ranew_app;

-- A photo that stops being shared, or is removed from any state, keeps no embedding.
create or replace function app.photo_unshared() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if new.visibility <> 'neighbourhood' and old.visibility = 'neighbourhood' then
    update public.cats set portrait_photo_id = null where portrait_photo_id = new.id;
    delete from public.photo_embeddings where photo_id = new.id;
  elsif new.visibility = 'removed' and old.visibility <> 'removed' then
    delete from public.photo_embeddings where photo_id = new.id;
  end if;
  return null;
end $$;

-- Whether one of the caller's own photos has a usable embedding (the vectors themselves stay unreadable).
create function api.has_embedding(p_photo uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from public.photo_embeddings e join public.photos p on p.id = e.photo_id
                 where e.photo_id = p_photo and e.state = 'ready' and p.owner_id = app.uid())
$$;
grant execute on function api.has_embedding(uuid) to ranew_app;
