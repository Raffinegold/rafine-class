import { supabase } from './supabase';
import type { WeekStats } from './stats';
import type { Level } from '../types';

/**
 * 학부모 주간 리포트 공개 조회 (2026-12-10)
 *
 * 학부모님 폰에는 로그인 세션이 없어서 students 테이블을 읽을 수 없습니다.
 * 그래서 학부모 링크(/r/<parent_token>)는 서버 함수 `parent_report(p_token)` 하나로만
 * 그 아이의 주간 요약을 받아 옵니다. (SQL: supabase/patch-parent-report.sql)
 *
 * 함수가 아직 DB에 없을 때(자비스가 SQL을 실행하기 전)에도 앱이 죽지 않고
 * '준비 중' 안내를 띄우도록 실패 이유를 나눠 돌려줍니다.
 */

/** 화면에 필요한 최소 학생 정보 (PIN·전화·다른 학생 정보는 오지 않습니다) */
export interface ReportStudent {
  name: string;
  level: Level;
  tosel_level: string | null;
  grade?: number | null;
}

export interface ParentReportPayload {
  student: ReportStudent;
  stats: WeekStats;
  generatedAt: string | null;
}

export type ParentReportFailure = 'not_ready' | 'not_found' | 'unavailable' | 'error';

export type ParentReportResult =
  | { ok: true; data: ParentReportPayload }
  | { ok: false; reason: ParentReportFailure; message?: string };

interface RawFocusWord {
  word?: string | null;
  meaning?: string | null;
  miss?: number | string | null;
}

interface RawReport {
  student?: {
    name?: string | null;
    grade?: number | null;
    level?: number | string | null;
    tosel_level?: string | null;
  } | null;
  week?: { start?: string | null; end?: string | null; label?: string | null } | null;
  stats?: {
    words_done?: number | string | null;
    answered?: number | string | null;
    correct?: number | string | null;
    accuracy?: number | string | null;
    streak_days?: number | string | null;
    active_days?: number | string | null;
    day_done?: boolean[] | null;
    focus_words?: RawFocusWord[] | null;
    trend?: { label?: string | null; words?: number | string | null }[] | null;
  } | null;
  generated_at?: string | null;
}

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : fallback;
};

const levelOf = (v: unknown): Level => {
  const n = Math.round(num(v, 1));
  return (n >= 1 && n <= 5 ? n : 1) as Level;
};

/** 서버 JSON → 화면(WeekStats) 모양 */
function toPayload(raw: RawReport): ParentReportPayload | null {
  const name = (raw.student?.name ?? '').trim();
  if (!name) return null;

  const s = raw.stats ?? {};
  const dayDoneRaw = Array.isArray(s.day_done) ? s.day_done : [];
  const dayDone = Array.from({ length: 7 }, (_, i) => Boolean(dayDoneRaw[i]));

  const focusWords = (Array.isArray(s.focus_words) ? s.focus_words : [])
    .map((f) => ({
      word: (f?.word ?? '').trim(),
      meaning: (f?.meaning ?? '').trim(),
      miss: num(f?.miss),
    }))
    .filter((f) => f.word);

  const trend = (Array.isArray(s.trend) ? s.trend : []).map((t) => ({
    label: (t?.label ?? '').trim(),
    words: num(t?.words),
  }));

  const wordsDone = num(s.words_done);
  const answered = num(s.answered);

  const stats: WeekStats = {
    weekStart: raw.week?.start ?? '',
    weekLabel: raw.week?.label ?? '',
    wordsDone,
    accuracy: num(s.accuracy),
    streakDays: num(s.streak_days),
    answered,
    correct: num(s.correct),
    activeDays: num(s.active_days, dayDone.filter(Boolean).length),
    focusWords,
    trend,
    dayDone,
  };

  return {
    student: {
      name,
      level: levelOf(raw.student?.level),
      tosel_level: raw.student?.tosel_level ?? null,
      grade: raw.student?.grade ?? null,
    },
    stats,
    generatedAt: raw.generated_at ?? null,
  };
}

/** 실패 이유 분류 — '함수가 아직 없음'과 '링크가 틀림'을 구분합니다 */
function classify(message: string, code?: string | null): ParentReportFailure {
  const m = `${message} ${code ?? ''}`;
  if (/NOT_FOUND/i.test(m)) return 'not_found';
  if (
    code === 'PGRST202' ||
    /could not find the function|function .*parent_report.* does not exist|schema cache/i.test(m)
  ) {
    return 'not_ready';
  }
  return 'error';
}

export async function loadParentReport(token: string): Promise<ParentReportResult> {
  if (!token) return { ok: false, reason: 'not_found' };
  if (!supabase) return { ok: false, reason: 'unavailable' };

  const { data, error } = await supabase.rpc('parent_report', { p_token: token });
  if (error) {
    return {
      ok: false,
      reason: classify(error.message ?? '', (error as { code?: string }).code),
      message: error.message,
    };
  }

  const payload = data ? toPayload(data as RawReport) : null;
  if (!payload) return { ok: false, reason: 'not_found' };
  return { ok: true, data: payload };
}
