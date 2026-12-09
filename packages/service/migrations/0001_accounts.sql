-- Everything an outlive.diy account is. docs/accounts.md lists every column
-- here and says what it reveals; schema.test.ts fails if the two disagree.
--
-- No column holds an email address, a plan, a plan's name or a key in a form
-- the service can read without something a browser or an assistant presents.

create table accounts (
  id            text primary key,
  -- HMAC-SHA256 of the normalised address under EMAIL_INDEX_KEY. Recognises
  -- an address typed again; cannot be turned back into one.
  email_index   bytea not null unique,
  -- A MAC of a fixed string under the account's data key, so a browser can
  -- learn whether the key it holds is this account's. Null until one exists.
  key_check     text,
  created_at    timestamptz not null default now()
);

-- A code belongs to the address and to the browser that asked for it (by the
-- SHA-256 of a cookie only that browser holds), so a stranger typing your
-- address can neither use your code nor replace it. Deleted when used, and
-- swept once expired.
create table sign_in_codes (
  email_index   bytea not null,
  asker_hash    bytea not null,
  code_hash     bytea not null,
  attempts      integer not null default 0,
  sent_at       timestamptz not null default now(),
  expires_at    timestamptz not null,
  primary key (email_index, asker_hash)
);

create table sessions (
  -- What the account page names a session by. The token itself is only ever
  -- in the browser's cookie; this table has its SHA-256.
  id            text primary key,
  token_hash    bytea not null unique,
  account_id    text not null references accounts (id) on delete cascade,
  -- "Firefox on Linux": shown on the account page so a stranger's sign-in
  -- stands out. Worked out from the user agent once; the agent is not kept.
  label         text not null,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz not null default now(),
  expires_at    timestamptz not null
);
create index sessions_account on sessions (account_id);

-- One row per plan the reader chose to keep in the account. The name, like
-- everything else in a plan, is inside `sealed`.
create table plans (
  account_id    text not null references accounts (id) on delete cascade,
  id            text not null,
  version       integer not null,
  sealed        text not null,
  updated_at    timestamptz not null default now(),
  -- 'browser', or the grant whose assistant made the change.
  updated_by    text not null,
  primary key (account_id, id)
);

-- The last versions of each plan, so a change an assistant made can be undone
-- from the page. Trimmed to twenty a plan.
create table plan_versions (
  account_id    text not null,
  plan_id       text not null,
  version       integer not null,
  sealed        text not null,
  updated_at    timestamptz not null,
  updated_by    text not null,
  primary key (account_id, plan_id, version),
  foreign key (account_id, plan_id) references plans (account_id, id) on delete cascade
);

-- A browser that holds the data key offering it to another, under a code the
-- reader carries between them. Ten minutes, five tries, one at a time.
create table links (
  account_id    text primary key references accounts (id) on delete cascade,
  sealed_key    text not null,
  attempts      integer not null default 0,
  expires_at    timestamptz not null
);

-- Assistants register themselves (OAuth dynamic client registration). Public
-- facts about a program, not about anybody.
create table oauth_clients (
  id            text primary key,
  name          text not null,
  redirect_uris text[] not null,
  auth_method   text not null,
  secret_hash   bytea,
  created_at    timestamptz not null default now()
);

-- A one-minute authorisation code. `sealed_key` is the data key sealed under
-- a key derived from the code, which only the assistant receives.
create table oauth_codes (
  code_hash     bytea primary key,
  client_id     text not null references oauth_clients (id) on delete cascade,
  account_id    text not null references accounts (id) on delete cascade,
  redirect_uri  text not null,
  challenge     text not null,
  scope         text not null,
  resource      text not null,
  sealed_key    text not null,
  expires_at    timestamptz not null
);

-- An assistant the reader connected. `sealed_key` is the data key sealed
-- under a key that exists only inside the assistant's tokens.
create table grants (
  id                    text primary key,
  account_id            text not null references accounts (id) on delete cascade,
  client_id             text not null references oauth_clients (id) on delete cascade,
  scope                 text not null,
  sealed_key            text not null,
  refresh_hash          bytea not null unique,
  -- The refresh token just replaced, accepted for a minute so a client that
  -- retries a refresh is not signed out by its own retry.
  previous_refresh_hash bytea,
  -- The last ten refresh tokens spent. One coming back means a copy of it was
  -- taken, and the grant is ended.
  spent_refresh         bytea[] not null default '{}',
  refreshed_at          timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  last_used_at          timestamptz
);
create index grants_account on grants (account_id);

create table access_tokens (
  token_hash    bytea primary key,
  grant_id      text not null references grants (id) on delete cascade,
  expires_at    timestamptz not null
);
create index access_tokens_grant on access_tokens (grant_id);

-- What each assistant did, by tool name and time, so the account page can
-- show it. What a tool was asked or answered is not kept.
create table activity (
  id            bigserial primary key,
  account_id    text not null references accounts (id) on delete cascade,
  grant_id      text references grants (id) on delete set null,
  tool          text not null,
  changed       boolean not null,
  at            timestamptz not null default now()
);
create index activity_account on activity (account_id, at desc);

-- Counters for rate limits. `key` is an HMAC of an address or an IP address
-- under EMAIL_INDEX_KEY, never the address.
create table rate_limits (
  key           bytea not null,
  window_start  timestamptz not null,
  count         integer not null,
  primary key (key, window_start)
);
