-- Ranew schema: tables, constraints, indexes.
-- Run as ranew_owner (no superuser, no BYPASSRLS). Access rules live in 0002/0003.

create schema if not exists auth;   -- private credentials and sessions: no runtime grants except to ranew_auth functions
create schema if not exists app;    -- identity helpers used by policies
create schema if not exists api;    -- privileged, self-validating operations

-- ───────────────────────── auth (private) ─────────────────────────
create table auth.users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null check (char_length(email) between 3 and 254),
  password_hash text not null,
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now()
);
create unique index users_email_key on auth.users (lower(email));

create table auth.sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users on delete cascade,
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index sessions_user_idx on auth.sessions (user_id);

create table auth.recovery_tokens (
  token_hash bytea primary key,
  user_id    uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);

create table auth.login_attempts (
  id       bigint generated always as identity primary key,
  key_hash bytea not null,
  ok       boolean not null,
  at       timestamptz not null default now()
);
create index login_attempts_key_idx on auth.login_attempts (key_hash, at desc);

-- ───────────────────────── neighbourhoods and people ─────────────────────────
create table public.neighbourhoods (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 2 and 80),
  time_zone      text not null default 'Asia/Singapore',
  is_demo        boolean not null default false,
  not_seen_hours integer not null default 72 check (not_seen_hours between 1 and 720),
  created_at     timestamptz not null default now()
);

create table public.zones (
  id               uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  name             text not null check (char_length(name) between 2 and 40),
  sort             integer not null default 0,
  unique (id, neighbourhood_id),
  unique (neighbourhood_id, name)
);

create table public.profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  display_name text not null check (display_name ~ '^[[:alpha:]][[:alpha:] .''-]{1,23}$'),
  created_at   timestamptz not null default now()
);

create table public.memberships (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users on delete cascade,
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  role             text not null default 'member' check (role in ('member', 'moderator')),
  status           text not null default 'active' check (status in ('active', 'left', 'removed')),
  verification     text not null default 'unverified'
                   check (verification in ('unverified', 'pending', 'verified', 'rejected', 'revoked')),
  joined_at        timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
-- One active membership per user, enforced by the database.
create unique index memberships_one_active on public.memberships (user_id) where status = 'active';
create index memberships_nbhd_idx on public.memberships (neighbourhood_id) where status = 'active';

create table public.invites (
  code_hash        bytea primary key,
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  label            text,
  max_uses         integer not null default 50 check (max_uses > 0),
  uses             integer not null default 0,
  expires_at       timestamptz not null,
  created_at       timestamptz not null default now()
);

create table public.verification_requests (
  id               uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  membership_id    uuid not null references public.memberships on delete cascade,
  user_id          uuid not null references auth.users on delete cascade,
  note             text check (char_length(note) <= 400),
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by       uuid references auth.users,
  decided_at       timestamptz,
  reason           text check (char_length(reason) <= 400),
  created_at       timestamptz not null default now(),
  check (decided_by is null or decided_by <> user_id)          -- no self-approval, even by a bug
);
create unique index verification_one_pending on public.verification_requests (membership_id) where status = 'pending';

create table public.audit_events (
  id               bigint generated always as identity primary key,
  neighbourhood_id uuid references public.neighbourhoods on delete cascade,
  actor_id         uuid,
  action           text not null,
  subject_type     text not null,
  subject_id       uuid,
  detail           jsonb not null default '{}',
  at               timestamptz not null default now()
);
create index audit_nbhd_idx on public.audit_events (neighbourhood_id, at desc);

-- ───────────────────────── cats ─────────────────────────
create table public.cats (
  id                 uuid primary key default gen_random_uuid(),
  neighbourhood_id   uuid not null references public.neighbourhoods on delete cascade,
  name               text not null check (char_length(name) between 1 and 40),
  aliases            text[] not null default '{}' check (cardinality(aliases) <= 12),
  zone_id            uuid,
  coat               text check (char_length(coat) <= 60),
  markings           text check (char_length(markings) <= 200),
  age_estimate_years numeric(4, 1) check (age_estimate_years between 0 and 30),
  age_as_of          date,
  sterilised         text not null default 'unknown' check (sterilised in ('yes', 'no', 'unknown')),
  personality_facts  text[] not null default '{}' check (cardinality(personality_facts) <= 12),
  bio                text check (char_length(bio) <= 280),
  bio_fact_refs      jsonb,
  bio_approved_by    uuid references auth.users,
  bio_approved_at    timestamptz,
  portrait_photo_id  uuid,
  state              text not null default 'active' check (state in ('active', 'merged')),
  merged_into_id     uuid references public.cats,
  created_by         uuid not null references auth.users,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            integer not null default 1,
  unique (id, neighbourhood_id),
  foreign key (zone_id, neighbourhood_id) references public.zones (id, neighbourhood_id),
  check ((state = 'merged') = (merged_into_id is not null)),
  check ((age_estimate_years is null) = (age_as_of is null))
);
create index cats_nbhd_idx on public.cats (neighbourhood_id) where state = 'active';
-- Search over name, aliases, coat and markings.
create index cats_search_idx on public.cats using gin (
  to_tsvector('simple', name || ' ' || coalesce(coat, '') || ' ' || coalesce(markings, ''))
);

-- Precise cat location: separate table so it can never ride along in a cat payload.
create table public.cat_locations (
  cat_id           uuid primary key,
  neighbourhood_id uuid not null,
  description      text not null check (char_length(description) between 1 and 300),
  updated_by       uuid not null references auth.users,
  updated_at       timestamptz not null default now(),
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id) on delete cascade
);

-- ───────────────────────── care logs ─────────────────────────
create table public.care_logs (
  id                uuid primary key default gen_random_uuid(),
  neighbourhood_id  uuid not null,
  cat_id            uuid not null,
  author_id         uuid not null references auth.users,
  client_request_id uuid not null,
  event_type        text not null check (event_type in ('fed', 'water', 'groomed', 'seen', 'vet')),
  detail            text check (detail in ('haircut', 'brushed', 'nails', 'checkup', 'treatment', 'sterilisation')),
  amount            numeric(7, 2) check (amount > 0 and amount <= 5000),
  unit              text check (unit in ('can', 'pouch', 'cup', 'scoop', 'bowl', 'g', 'ml')),
  note              text check (char_length(note) <= 280),
  occurred_at       timestamptz not null,
  recorded_at       timestamptz not null default now(),
  directly_seen     boolean not null default false,
  source            text not null default 'manual' check (source in ('manual', 'smart_text', 'smart_voice', 'seed')),
  voided_at         timestamptz,
  voided_by         uuid references auth.users,
  void_reason       text check (char_length(void_reason) <= 200),
  version           integer not null default 1,
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id),
  unique (id, neighbourhood_id),
  -- Idempotency: a retry or double tap of the same submission can never create a second row.
  unique (author_id, client_request_id, event_type),
  check ((amount is null) = (unit is null)),
  check (occurred_at <= recorded_at + interval '2 minutes'),
  check ((voided_at is null) = (voided_by is null))
);
create index care_logs_recent_idx on public.care_logs (neighbourhood_id, occurred_at desc);
create index care_logs_cat_latest_idx on public.care_logs (cat_id, event_type, occurred_at desc) where voided_at is null;

create table public.care_log_revisions (
  id               bigint generated always as identity primary key,
  log_id           uuid not null references public.care_logs on delete cascade,
  neighbourhood_id uuid not null,
  action           text not null check (action in ('correct', 'void', 'restore')),
  before           jsonb not null,
  reason           text,
  edited_by        uuid not null,
  edited_at        timestamptz not null default now()
);
create index care_log_revisions_log_idx on public.care_log_revisions (log_id, edited_at);

-- ───────────────────────── care follow-ups (shared, never confidential) ─────────────────────────
create table public.follow_ups (
  id               uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null,
  cat_id           uuid not null,
  category         text not null check (category in ('observation', 'not_eating', 'moving_oddly', 'eyes_or_skin', 'not_seen', 'other')),
  origin_log_id    uuid,
  note             text check (char_length(note) <= 200),
  state            text not null default 'open' check (state in ('open', 'claimed', 'resolved')),
  assignee_id      uuid references auth.users,
  created_by       uuid not null references auth.users,
  created_at       timestamptz not null default now(),
  claimed_at       timestamptz,
  resolved_at      timestamptz,
  resolved_by      uuid references auth.users,
  resolution       text check (char_length(resolution) <= 280),
  version          integer not null default 1,
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id),
  foreign key (origin_log_id, neighbourhood_id) references public.care_logs (id, neighbourhood_id),
  check ((state = 'claimed') = (assignee_id is not null)),
  check ((state = 'resolved') = (resolved_at is not null))
);
create index follow_ups_open_idx on public.follow_ups (neighbourhood_id, cat_id) where state <> 'resolved';

create table public.follow_up_events (
  id               bigint generated always as identity primary key,
  follow_up_id     uuid not null references public.follow_ups on delete cascade,
  neighbourhood_id uuid not null,
  actor_id         uuid not null,
  action           text not null check (action in ('opened', 'claimed', 'released', 'resolved', 'reopened')),
  note             text,
  at               timestamptz not null default now()
);
create index follow_up_events_idx on public.follow_up_events (follow_up_id, at);

-- ───────────────────────── photos ─────────────────────────
create table public.photos (
  id               uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  owner_id         uuid not null references auth.users,
  cat_id           uuid,
  purpose          text not null check (purpose in ('identify', 'gallery', 'feed')),
  visibility       text not null default 'private' check (visibility in ('private', 'neighbourhood', 'held', 'removed')),
  is_reference     boolean not null default false,       -- a human-confirmed view of this cat, usable for matching
  object_key       text not null unique,
  thumb_key        text not null unique,
  width            integer not null check (width between 1 and 10000),
  height           integer not null check (height between 1 and 10000),
  bytes            integer not null check (bytes > 0),
  caption          text check (char_length(caption) <= 140),
  caption_source   text check (caption_source in ('manual', 'ai', 'ai_edited')),
  reviewed_by_owner boolean not null default false,      -- owner confirmed: no faces, landmarks or identifiers
  expires_at       timestamptz,                          -- temporary uploads are purged after this
  created_at       timestamptz not null default now(),
  removed_at       timestamptz,
  removed_by       uuid references auth.users,
  removal_reason   text,
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id),
  unique (id, neighbourhood_id),
  check (purpose <> 'identify' or visibility in ('private', 'removed')),         -- matching uploads never become shared
  check (visibility <> 'neighbourhood' or (cat_id is not null and reviewed_by_owner)),
  check (not is_reference or cat_id is not null)
);
create index photos_feed_idx on public.photos (neighbourhood_id, created_at desc) where visibility = 'neighbourhood' and purpose = 'feed';
create index photos_cat_idx on public.photos (cat_id, created_at desc) where visibility = 'neighbourhood';
create index photos_expiry_idx on public.photos (expires_at) where expires_at is not null;

alter table public.cats
  add constraint cats_portrait_fk foreign key (portrait_photo_id, neighbourhood_id)
  references public.photos (id, neighbourhood_id);

create table public.photo_likes (
  photo_id   uuid not null references public.photos on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (photo_id, user_id)
);

create table public.photo_flags (
  id         bigint generated always as identity primary key,
  photo_id   uuid not null references public.photos on delete cascade,
  neighbourhood_id uuid not null,
  flagged_by uuid not null references auth.users,
  reason     text not null check (reason in ('face_or_person', 'location_or_landmark', 'identifier', 'unsafe', 'other')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  unique (photo_id, flagged_by)
);

-- Raw vectors: no runtime grants at all. Only api.match_cats / api.store_embedding touch them.
create table public.photo_embeddings (
  photo_id         uuid primary key references public.photos on delete cascade,
  neighbourhood_id uuid not null,
  model_version    text not null,
  dims             integer not null check (dims between 8 and 2048),
  embedding        real[],
  state            text not null default 'pending' check (state in ('pending', 'ready', 'failed')),
  created_at       timestamptz not null default now(),
  check (state <> 'ready' or (embedding is not null and array_length(embedding, 1) = dims))
);
create index photo_embeddings_nbhd_idx on public.photo_embeddings (neighbourhood_id) where state = 'ready';

-- ───────────────────────── confidential reports ─────────────────────────
create table public.reports (
  id                   uuid primary key default gen_random_uuid(),
  neighbourhood_id     uuid not null references public.neighbourhoods on delete cascade,
  reporter_id          uuid not null references auth.users,
  cat_id               uuid,
  type                 text not null check (type in ('welfare', 'possible_abuse', 'hazard', 'other')),
  original_observation text not null check (char_length(original_observation) between 5 and 4000),
  reviewed_description text not null check (char_length(reviewed_description) between 5 and 4000),
  description_source   text not null default 'original' check (description_source in ('original', 'helper', 'helper_edited', 'template')),
  observed_at          timestamptz,
  zone_id              uuid,
  urgency              text not null default 'normal' check (urgency in ('low', 'normal', 'urgent')),
  status               text not null default 'new' check (status in ('new', 'reviewing', 'referred', 'closed')),
  status_changed_at    timestamptz not null default now(),
  submitted_at         timestamptz not null default now(),
  client_request_id    uuid not null,
  version              integer not null default 1,
  foreign key (cat_id, neighbourhood_id) references public.cats (id, neighbourhood_id),
  foreign key (zone_id, neighbourhood_id) references public.zones (id, neighbourhood_id),
  unique (id, neighbourhood_id),
  unique (reporter_id, client_request_id),
  check (observed_at is null or observed_at <= submitted_at + interval '2 minutes')
);
create index reports_queue_idx on public.reports (neighbourhood_id, status, urgency, submitted_at);
create index reports_reporter_idx on public.reports (reporter_id, submitted_at desc);

-- Precise incident location: separate from the narrative; needs report access AND verified status to read.
create table public.report_locations (
  report_id        uuid primary key references public.reports on delete cascade,
  neighbourhood_id uuid not null,
  precise_location text not null check (char_length(precise_location) between 1 and 300),
  created_at       timestamptz not null default now()
);

create table public.report_status_history (
  id          bigint generated always as identity primary key,
  report_id   uuid not null references public.reports on delete cascade,
  from_status text,
  to_status   text not null,
  reason      text not null check (char_length(reason) between 3 and 500),
  actor_id    uuid not null,
  at          timestamptz not null default now()
);
create index report_status_history_idx on public.report_status_history (report_id, at);

create table public.report_updates (          -- safe, reporter-visible messages
  id        bigint generated always as identity primary key,
  report_id uuid not null references public.reports on delete cascade,
  body      text not null check (char_length(body) between 1 and 1000),
  author_id uuid not null,
  at        timestamptz not null default now()
);

create table public.report_notes (            -- moderators only
  id        bigint generated always as identity primary key,
  report_id uuid not null references public.reports on delete cascade,
  body      text not null check (char_length(body) between 1 and 2000),
  author_id uuid not null,
  at        timestamptz not null default now()
);

create table public.report_evidence (
  id               uuid primary key default gen_random_uuid(),
  report_id        uuid references public.reports on delete cascade,   -- null while the report is still a draft
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  uploader_id      uuid not null references auth.users,
  object_key       text not null unique,
  width            integer not null,
  height           integer not null,
  bytes            integer not null,
  created_at       timestamptz not null default now()
);
create index report_evidence_report_idx on public.report_evidence (report_id);

-- ───────────────────────── merges ─────────────────────────
create table public.cat_merges (
  id               uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null references public.neighbourhoods on delete cascade,
  source_cat_id    uuid not null references public.cats,
  target_cat_id    uuid not null references public.cats,
  field_choices    jsonb not null,
  moved            jsonb not null,           -- non-confidential counts only
  merged_by        uuid not null,
  merged_at        timestamptz not null default now(),
  check (source_cat_id <> target_cat_id)
);

-- ───────────────────────── operational ─────────────────────────
create table public.neighbourhood_revisions (     -- bumped by shared (non-confidential) changes only
  neighbourhood_id uuid primary key references public.neighbourhoods on delete cascade,
  revision         bigint not null default 1,
  updated_at       timestamptz not null default now()
);

create table app.rate_events (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  action  text not null,
  at      timestamptz not null default now()
);
create index rate_events_idx on app.rate_events (user_id, action, at desc);

create table public.ai_runs (                -- telemetry: never stores prompts, notes, transcripts or images
  id               bigint generated always as identity primary key,
  neighbourhood_id uuid,
  task             text not null,
  provider         text not null,
  model            text,
  latency_ms       integer,
  outcome          text not null check (outcome in ('ok', 'invalid_output', 'timeout', 'error', 'disabled', 'rejected')),
  at               timestamptz not null default now()
);
