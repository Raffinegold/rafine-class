import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Material, Student } from '../../types';
import { CURRICULUM, TRACK_META } from '../../lib/curriculum';
import { completeLesson, loadToday, type TodayBundle, type TodayMission } from '../../lib/onetouch';
import { temperamentMeta, type TemperamentMeta } from '../../lib/temperament';
import { cn, todayStr } from '../../lib/util';
import { useToast } from '../ui';

const KIND_META: Record<TodayMission['kind'], { label: string; icon: string; chip: string }> = {
  homework: { label: '오늘의 숙제', icon: '✏️', chip: 'bg-amber-100 text-amber-700' },
  problem: { label: '기질 맞춤 문제', icon: '🧠', chip: 'bg-brand-100 text-brand-700' },
  tip: { label: '추가 이론 팁', icon: '💡', chip: 'bg-emerald-100 text-emerald-700' },
};

const STEP_META = [
  { key: 'theory' as const, label: '이론 확인', short: '이론' },
  { key: 'mission' as const, label: '기질 숙제·문제', short: '기질' },
  { key: 'done' as const, label: '수업 완료', short: '완료' },
];

/**
 * 학생 로그인 직후 첫 화면의 '오늘의 원터치'
 *  · 최상단: "이번 주 한 가지 — 오늘 바로 할 수업" 단일 포커스 카드
 *      (핵심 수업 · 오늘의 기질 미션 진행률 · 바로 시작/완료 버튼)
 *  · 그 아래: ① 오늘 기본 이론 → ② 내 기질 맞춤 숙제·문제·팁 → ③ 오늘 수업 완료 체크 (접기)
 */
export default function OneTouchBoard({
  student,
  token,
  materials,
  fallback,
  onStart,
  startLabel,
  focusStats,
  onGame,
  progressWeeks,
}: {
  student: Student;
  token: string | null;
  materials: Material[];
  fallback: { track: string; week: number; session: 1 | 2 };
  /**
   * 학원 공식 24주 진도 — 원장님이 체크한 `class_progress` 주차 목록.
   * (오늘 수업 완료 체크 `lesson_completions`와 섞지 않고 이 숫자 하나만 대표로 씁니다)
   */
  progressWeeks?: number[];
  /** 포커스 카드의 주 시작 버튼 — 코딩 미션 시작 등 */
  onStart?: () => void;
  startLabel?: string;
  /** 포커스 카드 하단 요약 (이번 주 푼 문제·정답률·오답 대기) */
  focusStats?: { solved: number; accuracy: number; wrong: number };
  onGame?: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [bundle, setBundle] = useState<TodayBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [detailOpen, setDetailOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);
  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    if (!token) return () => undefined;
    loadToday(token)
      .then((data) => {
        if (alive) {
          setBundle(data);
          setError(null);
        }
      })
      .catch((err: Error) => {
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [token, refreshKey]);

  const dateStr = bundle?.server_date ?? todayStr();
  const readKey = `rafine-onetouch-read-v1:${student.id}:${dateStr}`;
  const [read, setRead] = useState<{ theory: boolean; mission: boolean }>(() => {
    try {
      const raw = localStorage.getItem(readKey);
      return raw ? { theory: false, mission: false, ...(JSON.parse(raw) as object) } : { theory: false, mission: false };
    } catch {
      return { theory: false, mission: false };
    }
  });

  const markRead = (key: 'theory' | 'mission') => {
    const next = { ...read, [key]: !read[key] };
    setRead(next);
    try {
      localStorage.setItem(readKey, JSON.stringify(next));
    } catch {
      /* 저장 실패해도 화면은 계속 */
    }
  };

  const week = bundle?.assignment.week ?? fallback.week;
  const session = bundle?.assignment.session ?? fallback.session;
  const track = bundle?.assignment.track ?? fallback.track;
  const trackMeta = TRACK_META[track as keyof typeof TRACK_META] ?? TRACK_META.python;
  const weekPlan = CURRICULUM[track as keyof typeof CURRICULUM]?.find((w) => w.week === week);

  const theory = useMemo(
    () =>
      materials.find(
        (m) => m.kind === 'theory' && m.week === week && m.session === session && (!m.track || m.track === track)
      ) ?? materials.find((m) => m.kind === 'theory' && m.week === week && (!m.track || m.track === track)),
    [materials, week, session, track]
  );
  const words = (theory?.student_content?.words ?? []).slice(0, 4);

  const temper: TemperamentMeta | null = temperamentMeta(bundle?.student.temperament_type ?? null);
  const missions = bundle?.missions ?? [];
  const byKind = (kind: TodayMission['kind']) => missions.find((m) => m.kind === kind);
  const done = !!bundle?.completion.done;
  const doneAt = bundle?.completion.done_at
    ? new Date(bundle.completion.done_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
    : null;
  // 24주 대표 진도 = 원장님 체크 기준(class_progress). 서버 RPC 값이 오기 전에는 넘겨받은 목록을 씁니다.
  const doneWeeks = progressWeeks ?? bundle?.progress ?? [];

  const steps = { theory: read.theory, mission: read.mission, done };
  const stepsDone = Object.values(steps).filter(Boolean).length;
  const stepPct = Math.round((stepsDone / 3) * 100);

  const toggleDone = async () => {
    if (!token || busy) return;
    setBusy(true);
    const next = !done;
    try {
      const res = await completeLesson(token, next);
      setBundle((prev) =>
        prev ? { ...prev, completion: { done: res.done, done_at: res.done_at } } : prev
      );
      toast(next ? '오늘 수업 완료! 선생님 화면에 바로 보여요 🎉' : '완료 체크를 풀었어요');
    } catch (err) {
      toast(err instanceof Error ? err.message : '완료 체크를 저장하지 못했어요', 'err');
    } finally {
      setBusy(false);
    }
  };

  const openDetail = () => {
    setDetailOpen(true);
    window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const lessonTitle = weekPlan?.title ?? theory?.title ?? `${week}주차 ${session}회차 수업`;
  const lessonGoal = weekPlan?.goal ?? theory?.student_content?.goal ?? '오늘 배우는 내용을 수업자료에서 확인해요.';

  return (
    <section className="space-y-3" data-testid="onetouch">
      {/* ------------------ 이번 주 한 가지 — 단일 포커스 카드 ------------------ */}
      <article
        data-testid="weekly-focus"
        className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-brand-700 via-brand-600 to-brand-800 p-5 text-white shadow-card"
      >
        <div
          className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-white/10 blur-2xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-16 left-1/3 h-36 w-36 rounded-full bg-accent-400/20 blur-2xl"
          aria-hidden
        />

        <div className="relative">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-white/90">
              이번 주 한 가지
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-extrabold text-brand-700">
              {week}주차 · {session}회차
            </span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10.5px] font-bold text-white/80">
              {trackMeta.emoji} {trackMeta.label}
            </span>
            {temper ? (
              <span className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-bold', temper.chip)}>
                {temper.emoji} {temper.name}
              </span>
            ) : null}
          </div>

          <p className="mt-2 text-[11.5px] font-semibold text-white/70">오늘 바로 할 수업</p>
          <h2 className="mt-0.5 text-[24px] font-extrabold leading-tight" data-testid="focus-title">
            {lessonTitle}
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-white/80">{lessonGoal}</p>

          {/* 오늘의 기질 미션 진행률 */}
          <div className="mt-4 rounded-2xl bg-white/10 p-3">
            <div className="flex items-center justify-between text-[11.5px] font-bold">
              <span className="text-white/85">오늘의 기질 미션 진행률</span>
              <span className="tabular-nums text-white">
                {stepsDone}/3 <span className="text-[10px] font-semibold text-white/60">단계</span>
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-gradient-to-r from-accent-300 to-accent-500 transition-all"
                style={{ width: `${stepPct}%` }}
                data-testid="focus-progress"
                data-value={stepsDone}
              />
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {STEP_META.map((s, i) => {
                const on = steps[s.key];
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => {
                      if (s.key === 'done') {
                        void toggleDone();
                        return;
                      }
                      markRead(s.key);
                      openDetail();
                    }}
                    data-testid={`focus-step-${s.key}`}
                    aria-pressed={on}
                    className={cn(
                      'flex items-center gap-1 rounded-xl px-1.5 py-1.5 text-[10.5px] font-bold transition',
                      on ? 'bg-white text-brand-700' : 'bg-white/10 text-white/75 hover:bg-white/20'
                    )}
                  >
                    <span
                      className={cn(
                        'grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-extrabold',
                        on ? 'bg-emerald-500 text-white' : 'bg-white/25 text-white'
                      )}
                      aria-hidden
                    >
                      {on ? '✓' : i + 1}
                    </span>
                    <span className="truncate">{s.short}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 바로 시작 / 완료 */}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onStart ?? openDetail}
              data-testid="focus-start"
              className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-sunny px-4 py-3.5 text-[15px] font-extrabold text-slate-900 shadow-soft transition hover:brightness-105 active:scale-[0.99]"
            >
              ▶ {startLabel ?? '바로 시작'}
            </button>
            <button
              type="button"
              onClick={() => void toggleDone()}
              disabled={busy || !token}
              data-testid="focus-complete"
              aria-pressed={done}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-2xl px-4 py-3.5 text-[13.5px] font-extrabold transition active:scale-[0.99] disabled:opacity-50',
                done
                  ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                  : 'bg-white/15 text-white ring-1 ring-white/25 hover:bg-white/25'
              )}
            >
              <span className="grid h-5 w-5 place-items-center rounded-full bg-white/25 text-[11px]" aria-hidden>
                {done ? '✓' : '○'}
              </span>
              {busy ? '저장 중…' : done ? `오늘 완료${doneAt ? ` ${doneAt}` : ''}` : '수업 완료 체크'}
            </button>
          </div>

          {/* 이번 주 요약 + 24주·자료는 아래 접기 */}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-semibold text-white/70">
            <span>수업 진도 {doneWeeks.length}/24주</span>
            {focusStats ? (
              <>
                <span className="text-white/30">·</span>
                <span>이번 주 푼 문제 {focusStats.solved}</span>
                <span className="text-white/30">·</span>
                <span>정답률 {focusStats.accuracy}%</span>
                <span className="text-white/30">·</span>
                <span>
                  오답 대기 <span data-testid="coding-wrong-count">{focusStats.wrong}</span>
                </span>
              </>
            ) : null}
            <span className="ml-auto flex items-center gap-2">
              {onGame ? (
                <button type="button" onClick={onGame} data-testid="coding-go-game" className="underline-offset-2 hover:underline">
                  🎮 게임으로
                </button>
              ) : null}
              <button type="button" onClick={() => navigate('/materials')} className="underline-offset-2 hover:underline">
                📂 이번 주 자료
              </button>
            </span>
          </div>
        </div>
      </article>

      {/* ------------------ 오늘의 3단계 자세히 (접기) ------------------ */}
      <div ref={detailRef}>
        <section className="overflow-hidden rounded-3xl border border-white bg-white shadow-soft" data-testid="onetouch-detail">
          <button
            type="button"
            onClick={() => setDetailOpen((v) => !v)}
            aria-expanded={detailOpen}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left transition hover:bg-slate-50/60"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-2xl bg-brand-50 text-base">⚡</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="text-[13.5px] font-extrabold text-slate-800">오늘의 3단계 자세히</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[10px] font-extrabold',
                    done ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  )}
                  data-testid="onetouch-progress"
                >
                  {stepsDone}/3
                </span>
              </span>
              <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-400">
                {temper ? `${temper.emoji} ${temper.name}` : '기질 미설정'} · 이론 → 기질 숙제 → 수업 완료
              </span>
            </span>
            <span className={cn('shrink-0 text-slate-400 transition', detailOpen && 'rotate-180')} aria-hidden>
              ▾
            </span>
          </button>

          {detailOpen ? (
            <div className="border-t border-slate-100 p-3 sm:p-4">
              <div className="grid gap-3 lg:grid-cols-[1.02fr_1.18fr_0.8fr] lg:items-start">
                {/* ---------------------------- ① 오늘 기본 이론 ---------------------------- */}
                <article className={cn('flex flex-col rounded-2xl border border-slate-100 p-3.5', read.theory ? 'bg-emerald-50/40' : 'bg-slate-50/60')}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-slate-700">
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-slate-900 text-[10px] text-white">1</span>
                      오늘 기본 이론
                    </p>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">전원 공통</span>
                  </div>

                  <p className="mt-2 text-[15px] font-extrabold leading-snug text-slate-900">
                    {theory?.title ?? `${week}주차 ${session}회차 수업`}
                  </p>
                  <p className="mt-1 line-clamp-4 text-[12.5px] leading-relaxed text-slate-600">
                    {theory?.student_content?.goal ?? weekPlan?.goal ?? '오늘 배우는 내용을 수업자료에서 확인해요.'}
                  </p>

                  {words.length ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {words.map((w) => (
                        <span key={w} className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-brand-700 ring-1 ring-brand-100">
                          {w}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <div className="mt-auto flex flex-col gap-1.5 pt-3">
                    <button
                      type="button"
                      onClick={() => navigate('/materials')}
                      data-testid="onetouch-theory-link"
                      className="flex w-full items-center justify-between rounded-xl bg-white px-3 py-2 text-[12px] font-bold text-brand-700 ring-1 ring-brand-100 transition hover:bg-brand-50"
                    >
                      <span>📂 수업자료에서 자세히 보기</span>
                      <span aria-hidden>›</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => markRead('theory')}
                      aria-pressed={read.theory}
                      data-testid="onetouch-theory-read"
                      className={cn(
                        'flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-bold transition',
                        read.theory ? 'bg-emerald-600 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50'
                      )}
                    >
                      {read.theory ? '✓ 이론 확인 완료' : '이론 확인했어요'}
                    </button>
                  </div>
                </article>

                {/* ---------------------------- ② 기질 맞춤 ---------------------------- */}
                <article className={cn('flex flex-col rounded-2xl border p-3.5', temper ? cn('border-transparent ring-1', temper.ring, temper.soft) : 'border-dashed border-slate-200 bg-white')}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-slate-700">
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-slate-900 text-[10px] text-white">2</span>
                      내 기질 맞춤
                    </p>
                    {temper ? (
                      <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', temper.chip)}>
                        {temper.emoji} {temper.name}
                      </span>
                    ) : null}
                  </div>

                  {error ? (
                    <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-600">{error}</p>
                  ) : !temper ? (
                    <div className="mt-3 flex flex-1 flex-col">
                      <p className="text-[13px] font-bold text-slate-800">기질을 알면 오늘 문제가 달라져요</p>
                      <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                        선생님이 기질 검사 결과를 넣어 주면, 내게 맞는 숙제·문제·팁이 여기에 바로 나옵니다.
                        아직이라면 아래에서 검사할 수 있어요.
                      </p>
                      <a
                        href="https://raffinegold.github.io/rafine-mind/"
                        target="_blank"
                        rel="noreferrer"
                        className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 py-2 text-[12px] font-bold text-white hover:bg-brand-700"
                      >
                        🧠 기질 검사 하러 가기
                      </a>
                    </div>
                  ) : (
                    <>
                      <p className="mt-1.5 text-[12px] leading-relaxed text-slate-600">{temper.lens}</p>
                      <div className="mt-2 space-y-2">
                        {(['homework', 'problem', 'tip'] as const).map((kind) => (
                          <MissionBlock key={kind} kind={kind} mission={byKind(kind)} />
                        ))}
                        {!missions.length ? (
                          <p className="rounded-xl bg-white/80 px-3 py-2 text-[11.5px] leading-relaxed text-slate-500">
                            {TRACK_META[track as keyof typeof TRACK_META]?.label ?? track} 트랙의 맞춤 미션은 준비 중이에요. 기본 이론과 완료 체크는 그대로 쓸 수 있어요.
                          </p>
                        ) : null}
                      </div>
                      <div className="mt-auto pt-2">
                        <button
                          type="button"
                          onClick={() => markRead('mission')}
                          aria-pressed={read.mission}
                          data-testid="onetouch-mission-read"
                          className={cn(
                            'flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-bold transition',
                            read.mission ? 'bg-emerald-600 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50'
                          )}
                        >
                          {read.mission ? '✓ 맞춤 숙제·문제 확인 완료' : '숙제·문제 확인했어요'}
                        </button>
                      </div>
                    </>
                  )}
                </article>

                {/* ---------------------------- ③ 오늘 수업 완료 ---------------------------- */}
                <article
                  className={cn(
                    'flex flex-col rounded-2xl border p-3.5 transition',
                    done ? 'border-emerald-200 bg-emerald-50/70' : 'border-slate-100 bg-slate-900 text-white'
                  )}
                >
                  <p className={cn('flex items-center gap-1.5 text-[12px] font-extrabold', done ? 'text-emerald-800' : 'text-white/80')}>
                    <span className={cn('grid h-5 w-5 place-items-center rounded-full text-[10px]', done ? 'bg-emerald-600 text-white' : 'bg-white text-slate-900')}>3</span>
                    오늘 수업 완료
                  </p>

                  <p className={cn('mt-2 text-[15px] font-extrabold leading-snug', done ? 'text-emerald-900' : 'text-white')}>
                    {done ? '오늘 수업 끝! 🎉' : '다 했으면 여기를 눌러요'}
                  </p>
                  <p className={cn('mt-1 text-[12px] leading-relaxed', done ? 'text-emerald-700' : 'text-white/70')}>
                    {done
                      ? `${doneAt ?? ''}에 체크했어요. 선생님 화면에 바로 보여요.`
                      : '누르는 순간 선생님 화면의 오늘 현황에 표시됩니다.'}
                  </p>

                  <button
                    type="button"
                    onClick={toggleDone}
                    disabled={busy || !token}
                    data-testid="onetouch-complete"
                    aria-pressed={done}
                    className={cn(
                      'mt-3 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-4 text-[15px] font-extrabold transition active:scale-[0.98] disabled:opacity-60',
                      done ? 'bg-white text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50' : 'bg-sunny text-slate-900 hover:brightness-105'
                    )}
                  >
                    <span className={cn('grid h-6 w-6 place-items-center rounded-full text-[13px]', done ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-sunny')}>
                      {done ? '✓' : '○'}
                    </span>
                    {busy ? '저장 중…' : done ? '완료 취소하기' : '오늘 수업 완료!'}
                  </button>

                  <div className="mt-auto pt-3">
                    <div className="flex items-center justify-between text-[10.5px] font-bold">
                      <span className={done ? 'text-emerald-700' : 'text-white/60'}>수업 진도 · 선생님 체크</span>
                      <span className={done ? 'text-emerald-800' : 'text-white/80'}>{doneWeeks.length}/24주</span>
                    </div>
                    <div className="mt-1 flex items-center gap-[2px]" aria-hidden>
                      {Array.from({ length: 24 }, (_, i) => i + 1).map((w) => (
                        <span
                          key={w}
                          className={cn(
                            'h-1.5 flex-1 rounded-full',
                            doneWeeks.includes(w) ? 'bg-emerald-400' : done ? 'bg-emerald-100' : 'bg-white/20'
                          )}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setRefreshKey((n) => n + 1)}
                      className={cn('mt-2 text-[10.5px] font-semibold underline-offset-2 hover:underline', done ? 'text-emerald-600' : 'text-white/50')}
                    >
                      새로고침
                    </button>
                  </div>
                </article>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </section>
  );
}

/* ------------------------------ 미션 한 칸 ------------------------------ */

function MissionBlock({ kind, mission }: { kind: TodayMission['kind']; mission?: TodayMission }) {
  const meta = KIND_META[kind];
  const [openHint, setOpenHint] = useState(false);
  const [openAnswer, setOpenAnswer] = useState(false);

  if (!mission) {
    return (
      <div className="rounded-xl bg-white/70 px-3 py-2 ring-1 ring-slate-100">
        <p className="text-[11px] font-bold text-slate-400">
          {meta.icon} {meta.label}
        </p>
        <p className="mt-0.5 text-[11.5px] text-slate-400">아직 없어요.</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white px-3 py-2.5 shadow-sm ring-1 ring-slate-100" data-testid={`mission-${kind}`}>
      <div className="flex items-center gap-1.5">
        <span className={cn('rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold', meta.chip)}>
          {meta.icon} {meta.label}
        </span>
      </div>
      <p className="mt-1 text-[12.5px] font-extrabold leading-snug text-slate-900">{mission.title}</p>
      <p className="mt-1 whitespace-pre-line text-[11.5px] leading-relaxed text-slate-600">{mission.body}</p>

      {(mission.hint || mission.answer) && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {mission.hint ? (
            <button
              type="button"
              onClick={() => setOpenHint((v) => !v)}
              aria-expanded={openHint}
              className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 hover:bg-amber-100"
            >
              {openHint ? '힌트 접기' : '힌트 보기'}
            </button>
          ) : null}
          {mission.answer ? (
            <button
              type="button"
              onClick={() => setOpenAnswer((v) => !v)}
              aria-expanded={openAnswer}
              className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-200"
            >
              {openAnswer ? '정답 접기' : '정답 확인'}
            </button>
          ) : null}
        </div>
      )}
      {openHint && mission.hint ? (
        <p className="mt-1 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] leading-relaxed text-amber-900">💡 {mission.hint}</p>
      ) : null}
      {openAnswer && mission.answer ? (
        <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-900 px-2 py-1.5 text-[11px] leading-relaxed text-slate-100 thin-scroll">
          <code>{mission.answer}</code>
        </pre>
      ) : null}
    </div>
  );
}
