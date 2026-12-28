-- =====================================================================
-- «Людина в дзеркалі цифрового світу» — схема бази даних Supabase
-- Виконайте весь файл у Supabase: SQL Editor → New query → Run.
-- Скрипт можна запускати повторно (він ідемпотентний).
--
-- АНОНІМНІСТЬ ЗА АРХІТЕКТУРОЮ:
--  * Окремих анкет у базі НЕМАЄ. Зберігаються лише лічильники:
--      survey_counts   — скільки разів обрано варіант 1–5 для кожного з 25 запитань;
--      survey_activity — скільки анкет розпочато/завершено за кожну годину.
--  * Жодних імен, e-mail, телефонів, IP, user-agent чи cookie в таблицях немає.
--  * Таблиці закриті (RLS без політик + REVOKE): напряму читати/писати їх
--    через API неможливо ні анонімам, ні адміністратору.
--  * Усі дії виконуються лише через три RPC-функції (security definer).
--  * Адміністратор отримує тільки агрегати; розподіли приховано, доки
--    завершених анкет менше ніж survey_min_n() (за замовчуванням 5).
-- =====================================================================

-- ---------- Таблиці ----------

create table if not exists public.survey_counts (
  question smallint not null check (question between 1 and 25),
  score    smallint not null check (score between 1 and 5),
  cnt      bigint   not null default 0 check (cnt >= 0),
  primary key (question, score)
);

create table if not exists public.survey_activity (
  bucket    timestamptz primary key,          -- початок години (без хвилин/секунд)
  started   bigint not null default 0 check (started >= 0),
  completed bigint not null default 0 check (completed >= 0)
);

-- Випадковий одноразовий токен, який створює браузер, щоб повторне надсилання
-- (подвійний клік, повтор через збій мережі) не рахувалося двічі.
-- Токен НЕ пов'язаний із відповідями та не містить часу.
create table if not exists public.submission_tokens (
  token uuid primary key
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

insert into public.survey_counts (question, score, cnt)
select q, s, 0
from generate_series(1, 25) as q, generate_series(1, 5) as s
on conflict do nothing;

-- ---------- Закриття прямого доступу ----------

alter table public.survey_counts      enable row level security;
alter table public.survey_activity    enable row level security;
alter table public.submission_tokens  enable row level security;
alter table public.admins             enable row level security;
-- Політик навмисно немає: за RLS це означає «заборонено всім ролям API».

revoke all on public.survey_counts     from public, anon, authenticated;
revoke all on public.survey_activity   from public, anon, authenticated;
revoke all on public.submission_tokens from public, anon, authenticated;
revoke all on public.admins            from public, anon, authenticated;

-- ---------- Допоміжні функції ----------

create or replace function public.survey_min_n()
returns int
language sql
immutable
as $$ select 5 $$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

-- ---------- RPC для учасників ----------

-- Реєструє початок анкети (лише лічильник за годину, без жодних ідентифікаторів).
create or replace function public.survey_start()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.survey_activity (bucket, started, completed)
  values (date_trunc('hour', now()), 1, 0)
  on conflict (bucket) do update set started = public.survey_activity.started + 1;
end;
$$;

-- Приймає 25 відповідей (1..5), додає їх до лічильників і НІДЕ не зберігає як окремий запис.
-- Повертає {"status":"ok"} або {"status":"duplicate"} для повторного токена.
create or replace function public.survey_submit(p_token uuid, p_answers int[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  i int;
  v int;
  inserted int;
begin
  if p_token is null then
    raise exception 'invalid_token' using errcode = '22023';
  end if;

  if p_answers is null
     or array_ndims(p_answers) is distinct from 1
     or array_length(p_answers, 1) is distinct from 25 then
    raise exception 'invalid_answers' using errcode = '22023';
  end if;

  for i in 1..25 loop
    v := p_answers[i];
    if v is null or v < 1 or v > 5 then
      raise exception 'invalid_answers' using errcode = '22023';
    end if;
  end loop;

  insert into public.submission_tokens (token) values (p_token)
  on conflict do nothing;
  get diagnostics inserted = row_count;

  if inserted = 0 then
    return jsonb_build_object('status', 'duplicate');
  end if;

  for i in 1..25 loop
    update public.survey_counts
       set cnt = cnt + 1
     where question = i and score = p_answers[i];
  end loop;

  insert into public.survey_activity (bucket, started, completed)
  values (date_trunc('hour', now()), 0, 1)
  on conflict (bucket) do update set completed = public.survey_activity.completed + 1;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------- RPC для адміністратора ----------

-- Повертає ЛИШЕ агрегати. Для неадміністраторів — помилка 42501.
-- counts = null, поки завершено менше ніж survey_min_n() анкет.
create or replace function public.admin_get_aggregates()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_started   bigint;
  v_completed bigint;
  v_counts    jsonb;
  v_by_day    jsonb;
  v_activity  jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(sum(started), 0), coalesce(sum(completed), 0)
    into v_started, v_completed
    from public.survey_activity;

  if v_completed >= public.survey_min_n() then
    select jsonb_agg(row_arr order by q)
      into v_counts
      from (
        select question as q, jsonb_agg(cnt order by score) as row_arr
          from public.survey_counts
         group by question
      ) s;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('day', d, 'started', st, 'completed', cp) order by d), '[]'::jsonb)
    into v_by_day
    from (
      select (bucket at time zone 'Europe/Kiev')::date as d,
             sum(started) as st, sum(completed) as cp
        from public.survey_activity
       group by 1
    ) x;

  select coalesce(jsonb_agg(jsonb_build_object('hour', bucket, 'started', started, 'completed', completed) order by bucket), '[]'::jsonb)
    into v_activity
    from public.survey_activity;

  return jsonb_build_object(
    'started',   v_started,
    'completed', v_completed,
    'min_n',     public.survey_min_n(),
    'counts',    v_counts,
    'by_day',    v_by_day,
    'activity',  v_activity
  );
end;
$$;

create or replace function public.admin_check()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin();
$$;

-- ---------- Права виконання функцій ----------

revoke all on function public.survey_start()                   from public;
revoke all on function public.survey_submit(uuid, int[])       from public;
revoke all on function public.admin_get_aggregates()           from public;
revoke all on function public.admin_check()                    from public;
revoke all on function public.is_admin()                       from public;
revoke all on function public.survey_min_n()                   from public;

grant execute on function public.survey_start()                to anon, authenticated;
grant execute on function public.survey_submit(uuid, int[])    to anon, authenticated;
grant execute on function public.admin_get_aggregates()        to authenticated;
grant execute on function public.admin_check()                 to authenticated;
-- is_admin() і survey_min_n() викликаються лише всередині інших функцій.

-- ---------- Призначення адміністратора (виконати окремо, один раз) ----------
-- 1) Authentication → Users → Add user (e-mail + пароль, «Auto Confirm User»).
-- 2) Виконайте, підставивши свій e-mail:
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'ВАШ_EMAIL@example.com'
--   on conflict do nothing;
