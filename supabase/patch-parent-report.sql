-- ============================================================================
-- 라피네 클래스 · 학부모 주간 리포트 공개 조회 함수 (2026-12-10)
--
--   학부모님 폰처럼 로그인 세션이 없는 브라우저에서 /r/<parent_token> 주소를
--   열 때 쓰는 함수입니다. 지금까지는 students 테이블을 읽을 수 없어서
--   "링크를 확인해 주세요"만 보였습니다.
--
--   · SECURITY DEFINER 지만 돌려주는 값은 '그 토큰의 아이 한 명'의 주간 요약뿐입니다.
--   · 담는 것   : 이름 · 학년 · 영어 레벨 · 이번 주 완료 단어·정답률·연속 학습 ·
--                 요일별 학습 여부 · 자주 틀린 단어 3개 · 지난 4주 흐름
--   · 담지 않는 것: PIN(pin_hash) · 부모 토큰 · 다른 학생 · 학원 순위 · 원장 메모 ·
--                 수업 완료 체크 원본 · 기질 검사 결과
--   · 열람 사실은 weekly_reports.opened_at 에 기록합니다(처음 열었을 때만).
--
--   실행: Supabase SQL Editor 에서 이 파일 전체를 1회 실행하세요.
--         (create or replace 라서 다시 실행해도 안전합니다)
--   확인: select public.parent_report('<학부모 토큰>');
-- ============================================================================

-- 날짜 표기 helper — 앱의 formatKoShort 와 같은 "12/8(월)" 모양
create or replace function public.ko_date_label(d date)
returns text
language sql
immutable
as $$
  select to_char(d, 'FMMM/FMDD')
         || '(' || (array['일', '월', '화', '수', '목', '금', '토'])[extract(dow from d)::int + 1] || ')'
$$;

create or replace function public.parent_report(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_student  public.students%rowtype;
  v_today    date := (now() at time zone 'Asia/Seoul')::date;
  v_start    date;                 -- 이번 주 월요일
  v_end      date;                 -- 이번 주 일요일
  v_words    int := 0;             -- 이번 주 맞힌 단어(중복 제외)
  v_answered int := 0;             -- 이번 주 첫 응답 수
  v_correct  int := 0;             -- 이번 주 첫 응답 정답 수
  v_accuracy int := 0;
  v_streak   int := 0;
  v_active   int := 0;
  v_day_done jsonb := '[]'::jsonb;
  v_focus    jsonb := '[]'::jsonb;
  v_trend    jsonb := '[]'::jsonb;
  v_back     int;
  v_ws       date;
  v_cursor   date;
  v_has_day  boolean;
begin
  -- ── 0) 토큰 확인 ────────────────────────────────────────────────────────
  if p_token is null or length(trim(p_token)) < 8 then
    raise exception 'NOT_FOUND';
  end if;

  select * into v_student
    from public.students s
   where s.parent_token = trim(p_token)
   limit 1;

  if v_student.id is null then
    raise exception 'NOT_FOUND';
  end if;

  -- ── 1) 이번 주 범위 (월~일, 한국 시간) ──────────────────────────────────
  v_start := v_today - (extract(isodow from v_today)::int - 1);
  v_end   := v_start + 6;

  -- ── 2) 이번 주 숫자 — 첫 응답 기준 ──────────────────────────────────────
  with logs as (
    select l.word_id,
           l.is_correct,
           row_number() over (partition by l.word_id order by l.answered_at) as rn
      from public.study_logs l
     where l.student_id = v_student.id
       and coalesce(l.mode, 'choice') <> 'card'
       and (l.answered_at at time zone 'Asia/Seoul')::date between v_start and v_end
  )
  select coalesce((select count(distinct word_id) from logs where is_correct), 0),
         coalesce((select count(*) from logs where rn = 1), 0),
         coalesce((select count(*) from logs where rn = 1 and is_correct), 0)
    into v_words, v_answered, v_correct;

  if v_answered > 0 then
    v_accuracy := round(100.0 * v_correct / v_answered)::int;
  end if;

  -- ── 3) 요일별 학습 여부 (월~일 7칸) ─────────────────────────────────────
  select coalesce(jsonb_agg(x.has order by x.d), '[]'::jsonb),
         coalesce(sum(case when x.has then 1 else 0 end), 0)
    into v_day_done, v_active
    from (
      select gs::date as d,
             exists (
               select 1
                 from public.study_logs l
                where l.student_id = v_student.id
                  and coalesce(l.mode, 'choice') <> 'card'
                  and (l.answered_at at time zone 'Asia/Seoul')::date = gs::date
             ) as has
        from generate_series(v_start, v_end, interval '1 day') gs
    ) x;

  -- ── 4) 자주 틀린 단어 3개 (아직 졸업하지 않은 오답) ─────────────────────
  select coalesce(
           jsonb_agg(
             jsonb_build_object('word', w.word, 'meaning', w.meaning, 'miss', n.miss_count)
             order by n.miss_count desc, w.word
           ), '[]'::jsonb)
    into v_focus
    from (
      select n.word_id, n.miss_count
        from public.wrong_notes n
       where n.student_id = v_student.id
         and n.cleared_at is null
       order by n.miss_count desc, n.word_id
       limit 3
    ) n
    join public.words w on w.id = n.word_id;

  -- ── 5) 지난 4주 흐름 (이번 주 포함, 최근 4주) ───────────────────────────
  for v_back in reverse 3 .. 0 loop
    v_ws := v_start - (v_back * 7);
    v_trend := v_trend || jsonb_build_array(
      jsonb_build_object(
        'label', public.ko_date_label(v_ws),
        'words', coalesce((
          select count(distinct l.word_id)
            from public.study_logs l
           where l.student_id = v_student.id
             and l.is_correct
             and coalesce(l.mode, 'choice') <> 'card'
             and (l.answered_at at time zone 'Asia/Seoul')::date between v_ws and v_ws + 6
        ), 0)
      )
    );
  end loop;

  -- ── 6) 연속 학습 일수 (오늘 또는 어제부터 거꾸로) ───────────────────────
  v_cursor := v_today;
  select exists (
           select 1 from public.study_logs l
            where l.student_id = v_student.id
              and coalesce(l.mode, 'choice') <> 'card'
              and (l.answered_at at time zone 'Asia/Seoul')::date = v_cursor
         ) into v_has_day;
  if not v_has_day then
    v_cursor := v_today - 1;
  end if;

  loop
    exit when v_streak >= 365;
    select exists (
             select 1 from public.study_logs l
              where l.student_id = v_student.id
                and coalesce(l.mode, 'choice') <> 'card'
                and (l.answered_at at time zone 'Asia/Seoul')::date = v_cursor
           ) into v_has_day;
    exit when not v_has_day;
    v_streak := v_streak + 1;
    v_cursor := v_cursor - 1;
  end loop;

  -- ── 7) 학부모님이 열어 봤다는 기록 (처음 한 번만) ───────────────────────
  update public.weekly_reports wr
     set opened_at = now()
   where wr.student_id = v_student.id
     and wr.week_start = v_start
     and wr.opened_at is null;

  -- ── 8) 응답 ─────────────────────────────────────────────────────────────
  return jsonb_build_object(
    'student', jsonb_build_object(
      'name', v_student.name,
      'grade', v_student.grade,
      'level', v_student.level,
      'tosel_level', v_student.tosel_level),
    'week', jsonb_build_object(
      'start', v_start,
      'end', v_end,
      'label', public.ko_date_label(v_start) || ' ~ ' || public.ko_date_label(v_end)),
    'stats', jsonb_build_object(
      'words_done', v_words,
      'answered', v_answered,
      'correct', v_correct,
      'accuracy', v_accuracy,
      'streak_days', v_streak,
      'active_days', v_active,
      'day_done', v_day_done,
      'focus_words', v_focus,
      'trend', v_trend),
    'generated_at', now()
  );
end;
$$;

-- ── 권한 ───────────────────────────────────────────────────────────────────
-- 학부모님은 로그인하지 않으므로 anon 에게 실행 권한만 줍니다.
-- (테이블 직접 접근 권한은 그대로 두지 않습니다 — 이 함수만 통로입니다)
revoke all on function public.parent_report(text) from public;
grant execute on function public.parent_report(text) to anon, authenticated;

revoke all on function public.ko_date_label(date) from public;

-- PostgREST 스키마 캐시를 새로고침합니다 (함수 추가 직후 바로 호출되도록)
notify pgrst, 'reload schema';
