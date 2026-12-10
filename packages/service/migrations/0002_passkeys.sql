-- A passkey that can open the account's data key in a new browser. The key is
-- sealed under a secret only the passkey's authenticator can compute (the
-- WebAuthn PRF extension, from `salt`), so this row is what a browser needs to
-- ask for that secret and nothing that opens the key.
create table passkeys (
  id            text primary key,
  account_id    text not null references accounts (id) on delete cascade,
  -- The passkey's public id, base64url: names it to the authenticator.
  credential_id text not null,
  -- 32 random bytes, base64url: the PRF input. Not secret.
  salt          text not null,
  -- The data key sealed under HKDF of the PRF output.
  sealed_key    text not null,
  -- "iCloud Keychain", from a fixed list by the authenticator's AAGUID, or null.
  provider      text,
  created_at    timestamptz not null default now(),
  unique (account_id, credential_id)
);
create index passkeys_account on passkeys (account_id);
