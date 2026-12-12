-- Applied to project nclyynllhgpsrpjlmjci (contract-review-feedback) on 2026-12-09.
-- No auth in this app: the browser uses the publishable (anon) key, and RLS plus
-- table grants decide what it can do.

-- Feedback form submissions (insert-only for the public).
create table public.feedback (
  id          bigint generated always as identity primary key,
  rating      smallint    not null check (rating between 1 and 5),
  feedback    text        not null check (char_length(btrim(feedback)) between 1 and 2000),
  name        text        check (name is null or char_length(name) <= 100),
  email       text        check (email is null or (char_length(email) <= 254 and email ~* '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$')),
  created_at  timestamptz not null default now()
);

-- One row per answered chat question, keyed by contract name.
create table public.chat_messages (
  id             bigint generated always as identity primary key,
  contract_name  text        not null check (char_length(btrim(contract_name)) between 1 and 255),
  question       text        not null check (char_length(question) between 1 and 10000),
  response       text        not null check (char_length(response) <= 50000),
  citation       text[],
  reasoning      text,
  created_at     timestamptz not null default now()
);

create index chat_messages_contract_created_idx
  on public.chat_messages (contract_name, created_at);

-- RLS
alter table public.feedback enable row level security;
alter table public.chat_messages enable row level security;

create policy "Public can submit feedback"
  on public.feedback for insert to anon, authenticated
  with check (rating between 1 and 5 and char_length(btrim(feedback)) > 0);

create policy "Public can save chat messages"
  on public.chat_messages for insert to anon, authenticated
  with check (char_length(btrim(contract_name)) > 0);

create policy "Public can read chat messages"
  on public.chat_messages for select to anon, authenticated
  using (true);

-- Defense in depth: table privileges match the policies.
revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon, authenticated;
revoke all on public.chat_messages from anon, authenticated;
grant select, insert on public.chat_messages to anon, authenticated;

-- History list: one row per contract. security_invoker makes the view obey
-- chat_messages' RLS for the caller, so it exposes nothing the SELECT policy doesn't.
create view public.chat_history_summary
with (security_invoker = true) as
  select contract_name,
         count(*)::int   as question_count,
         max(created_at) as last_message_at
  from public.chat_messages
  group by contract_name;

revoke all on public.chat_history_summary from anon, authenticated;
grant select on public.chat_history_summary to anon, authenticated;
