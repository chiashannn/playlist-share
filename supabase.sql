-- 在 Supabase 後台的 SQL Editor 貼上整段，執行一次

create table public.playlists (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  url        text not null check (char_length(url) <= 200 and url ~ '^https://(open\.spotify\.com|music\.youtube\.com|www\.youtube\.com)/'),
  title      text not null check (char_length(title) between 1 and 40),
  author     text not null check (char_length(author) between 1 and 20),
  note       text not null default '' check (char_length(note) <= 120),
  tags       text[] not null default '{}' check (cardinality(tags) <= 6 and char_length(array_to_string(tags, '')) <= 90),
  created_at timestamptz not null default now()
);

-- 權限：所有人可以看；有身分（含匿名登入）才能新增；只能刪自己的
alter table public.playlists enable row level security;

revoke all on public.playlists from anon, authenticated;
grant select on public.playlists to anon, authenticated;
grant insert (url, title, author, note, tags), delete on public.playlists to authenticated;

create policy "anyone can read" on public.playlists
  for select to anon, authenticated using (true);

create policy "insert own" on public.playlists
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "delete own" on public.playlists
  for delete to authenticated using ((select auth.uid()) = user_id);
