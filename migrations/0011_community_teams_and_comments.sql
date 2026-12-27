-- Per-contest comments and the core team-up board (/teams).
--
-- Post-moderation (publish immediately, admin reviews reports later), so every
-- write is gated by a signed-in session in application code rather than a
-- review queue. Contact details on team posts/applications are private by
-- design: they live in the database but are projected out of every public read
-- unless the viewer owns the post or has an accepted application.

create table if not exists contest_comments (
  id bigserial primary key,
  contest_slug text not null,
  user_id text not null references "user" ("id") on delete cascade,
  parent_id bigint references contest_comments (id) on delete cascade,
  tag text,
  body text not null,
  helpful_count int not null default 0,
  hidden boolean not null default false,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contest_comments_tag_check
    check (tag is null or tag in ('question', 'rules', 'experience', 'resource')),
  constraint contest_comments_body_check
    check (char_length(body) between 1 and 1500),
  constraint contest_comments_helpful_count_check
    check (helpful_count >= 0)
);

create index if not exists contest_comments_contest_idx
  on contest_comments (contest_slug, created_at desc);
create index if not exists contest_comments_parent_idx
  on contest_comments (parent_id);
create index if not exists contest_comments_user_idx
  on contest_comments (user_id);

create table if not exists comment_helpful_votes (
  comment_id bigint not null references contest_comments (id) on delete cascade,
  user_id text not null references "user" ("id") on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists comment_helpful_votes_user_idx
  on comment_helpful_votes (user_id);

create table if not exists team_posts (
  id bigserial primary key,
  contest_slug text not null,
  owner_user_id text not null references "user" ("id") on delete cascade,
  mode text not null default 'team',
  title text not null,
  roles_needed jsonb not null default '[]'::jsonb,
  spots_total int not null default 2,
  spots_left int not null default 2,
  goal text not null,
  timezone text not null default '',
  commitment text not null default '',
  intro text not null default '',
  contact_channel text not null,
  contact_value text not null,
  status text not null default 'open',
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint team_posts_mode_check
    check (mode in ('team', 'study_buddy')),
  constraint team_posts_goal_check
    check (goal in ('learn', 'portfolio', 'award')),
  constraint team_posts_contact_channel_check
    check (contact_channel in ('wechat', 'discord', 'telegram', 'email', 'github', 'other')),
  constraint team_posts_status_check
    check (status in ('open', 'full', 'closed')),
  constraint team_posts_spots_check
    check (spots_total >= 2 and spots_left >= 0 and spots_left <= spots_total),
  constraint team_posts_title_check
    check (char_length(title) between 3 and 120),
  constraint team_posts_intro_check
    check (char_length(intro) <= 800),
  constraint team_posts_contact_value_check
    check (char_length(contact_value) between 1 and 200)
);

create index if not exists team_posts_contest_idx
  on team_posts (contest_slug, created_at desc);
create index if not exists team_posts_owner_idx
  on team_posts (owner_user_id, created_at desc);
create index if not exists team_posts_status_idx
  on team_posts (status, created_at desc);

create table if not exists team_applications (
  id bigserial primary key,
  post_id bigint not null references team_posts (id) on delete cascade,
  applicant_user_id text not null references "user" ("id") on delete cascade,
  role text not null,
  intro text not null default '',
  contact_channel text not null,
  contact_value text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint team_applications_role_check
    check (role in ('ai_ml', 'algorithm', 'backend', 'frontend', 'security', 'systems', 'design', 'hardware', 'other')),
  constraint team_applications_contact_channel_check
    check (contact_channel in ('wechat', 'discord', 'telegram', 'email', 'github', 'other')),
  constraint team_applications_status_check
    check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  constraint team_applications_intro_check
    check (char_length(intro) <= 500),
  constraint team_applications_contact_value_check
    check (char_length(contact_value) between 1 and 200),
  constraint team_applications_post_applicant_key
    unique (post_id, applicant_user_id)
);

create index if not exists team_applications_post_idx
  on team_applications (post_id, created_at desc);
create index if not exists team_applications_applicant_idx
  on team_applications (applicant_user_id, created_at desc);

create table if not exists community_reports (
  id bigserial primary key,
  target_type text not null,
  target_id bigint not null,
  reporter_user_id text not null references "user" ("id") on delete cascade,
  reason text not null,
  detail text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text references "user" ("id") on delete set null,
  constraint community_reports_target_type_check
    check (target_type in ('comment', 'team_post')),
  constraint community_reports_reason_check
    check (reason in ('spam', 'harassment', 'scam', 'off_topic', 'other')),
  constraint community_reports_status_check
    check (status in ('open', 'resolved', 'dismissed')),
  constraint community_reports_detail_check
    check (char_length(detail) <= 500)
);

create index if not exists community_reports_status_idx
  on community_reports (status, created_at desc);
create index if not exists community_reports_reporter_idx
  on community_reports (reporter_user_id, created_at desc);
create index if not exists community_reports_target_idx
  on community_reports (target_type, target_id);
