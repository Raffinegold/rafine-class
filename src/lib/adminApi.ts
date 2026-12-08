import { supabase } from './supabase';
import type { Competition, NewsItem, PortfolioItem } from './onetouch';
import { TEMPERAMENTS, type TemperamentType } from './temperament';
import { CURRICULUM, TRACK_META, type Track } from './curriculum';
import { daysBetween, kstDateOf, nameWithSubject } from './util';

/**
 * 원장 화면 전용 API (authenticated + is_admin RLS).
 * 학생·학부모에게는 열리지 않는 테이블을 직접 읽고 씁니다.
 */

export interface BoardMaterial {
  id: string;
  title: string;
  kind: string;
  session: number | null;
  opened: boolean;
  done: boolean;
}

export type RiskCode =
  | 'no_done'
  | 'stale_done'
  | 'not_seen'
  | 'materials_unopened'
  | 'materials_undone'
  | 'progress_behind';

export interface RiskSignal {
  code: RiskCode;
  level: 'high' | 'warn';
  label: string;
}

export interface AdminBoardRow {
  id: string;
  name: string;
  grade: number;
  class_name: string | null;
  active: boolean;
  coding_level: string;
  temperament_type: TemperamentType | null;
  temperament_code: string | null;
  /** 수강 트랙 (class_profiles) */
  profile_track: string;
  /** 이번 주 배정 트랙 (material_assignments) */
  track: string;
  week: number;
  session: 1 | 2;
  done_today: boolean;
  done_at: string | null;
  last_done_date: string | null;
  done_weeks: number;
  portfolio_status: 'pending' | 'approved' | 'rejected' | null;
  share_token: string | null;
  /** 마지막 앱 접속 (students.last_seen_at) */
  last_seen_at: string | null;
  /** 마지막 수업 완료로부터 지난 일수 (기록 없으면 null) */
  days_since_done: number | null;
  /** 이번 주 배정 주차의 수업자료와 이 학생의 열람·완료 상태 */
  week_materials: BoardMaterial[];
  /** 자동 감지된 관리 필요 신호 (없으면 빈 배열) */
  risk: RiskSignal[];
}

export interface AdminPortfolioRow {
  id: string;
  student_id: string;
  student_name: string;
  grade: number | null;
  status: 'pending' | 'approved' | 'rejected';
  title: string | null;
  intro: string | null;
  /** 학부모 공유 화면에 보이는 원장 한 줄 코멘트 (DB 적용 전에는 null) */
  teacher_note?: string | null;
  share_token: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  updated_at: string;
  view_count: number;
  items: PortfolioItem[];
}

function client() {
  if (!supabase) throw new Error('서버 연결이 없어요');
  return supabase;
}

/** 오늘(KST) 날짜 */
export function kstToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return parts;
}

export async function loadBoard(): Promise<AdminBoardRow[]> {
  const db = client();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [students, profiles, assigns, completions, progress, portfolios, materials, views] = await Promise.all([
    db
      .from('students')
      .select('id,name,grade,class_name,active,coding_level,temperament_type,temperament_code,last_seen_at')
      .order('name'),
    db.from('class_profiles').select('student_id,track,code'),
    db.from('material_assignments').select('student_id,track,week,session'),
    db.from('lesson_completions').select('student_id,date,done_at').gte('date', since).order('date', { ascending: false }),
    db.from('class_progress').select('student_id,week').eq('done', true),
    db.from('portfolios').select('student_id,status,share_token'),
    db.from('materials').select('id,title,kind,track,week,session,published').eq('published', true),
    db.from('material_views').select('student_id,material_id,opened_at,done_at'),
  ]);
  const err =
    students.error ??
    profiles.error ??
    assigns.error ??
    completions.error ??
    progress.error ??
    portfolios.error ??
    materials.error ??
    views.error;
  if (err) throw new Error(err.message);

  const trackOf = new Map((profiles.data ?? []).map((p: { student_id: string; track: string | null }) => [p.student_id, p.track ?? '']));
  const assignOf = new Map(
    (assigns.data ?? []).map((a: { student_id: string; track: string | null; week: number | null; session: 1 | 2 | null }) => [a.student_id, a])
  );
  const doneByStudent = new Map<string, { date: string; done_at: string | null }[]>();
  (completions.data ?? []).forEach((c: { student_id: string; date: string; done_at: string | null }) => {
    if (!c.done_at) return;
    const arr = doneByStudent.get(c.student_id) ?? [];
    arr.push({ date: c.date, done_at: c.done_at });
    doneByStudent.set(c.student_id, arr);
  });
  const weeksByStudent = new Map<string, number>();
  (progress.data ?? []).forEach((p: { student_id: string }) => {
    weeksByStudent.set(p.student_id, (weeksByStudent.get(p.student_id) ?? 0) + 1);
  });
  const portfolioOf = new Map(
    (portfolios.data ?? []).map((p: { student_id: string; status: AdminPortfolioRow['status']; share_token: string | null }) => [p.student_id, p])
  );
  const materialRows = (materials.data ?? []) as BoardMaterialRow[];
  const viewKey = (studentId: string, materialId: string) => `${studentId}:${materialId}`;
  const viewOf = new Map<string, { opened: boolean; done: boolean }>();
  (views.data ?? []).forEach((v: { student_id: string; material_id: string; opened_at: string | null; done_at: string | null }) => {
    viewOf.set(viewKey(v.student_id, v.material_id), { opened: !!v.opened_at, done: !!v.done_at });
  });
  const today = kstToday();

  return ((students.data ?? []) as StudentRow[]).map((s) => {
    const a = assignOf.get(s.id);
    const list = doneByStudent.get(s.id) ?? [];
    const todays = list.find((c) => c.date === today);
    const pf = portfolioOf.get(s.id);
    const track = (a?.track as string) || trackOf.get(s.id) || defaultTrack(s.coding_level);
    const week = a?.week ?? 1;
    const weekMaterials: BoardMaterial[] = materialRows
      .filter((m) => m.week === week && (!m.track || m.track === track))
      .map((m) => {
        const v = viewOf.get(viewKey(s.id, m.id));
        return { id: m.id, title: m.title, kind: m.kind, session: m.session, opened: !!v?.opened, done: !!v?.done };
      });
    const row: AdminBoardRow = {
      id: s.id,
      name: s.name,
      grade: s.grade,
      class_name: s.class_name,
      active: s.active,
      coding_level: s.coding_level,
      temperament_type: s.temperament_type as TemperamentType | null,
      temperament_code: s.temperament_code,
      profile_track: trackOf.get(s.id) || defaultTrack(s.coding_level),
      track,
      week,
      session: (a?.session as 1 | 2) ?? 1,
      done_today: !!todays,
      done_at: todays?.done_at ?? null,
      last_done_date: list[0]?.date ?? null,
      done_weeks: weeksByStudent.get(s.id) ?? 0,
      portfolio_status: pf?.status ?? null,
      share_token: pf?.share_token ?? null,
      last_seen_at: s.last_seen_at,
      days_since_done: daysBetween(today, list[0]?.date ?? null),
      week_materials: weekMaterials,
      risk: [],
    };
    row.risk = riskOf(row, today);
    return row;
  });
}

interface BoardMaterialRow {
  id: string;
  title: string;
  kind: string;
  track: string | null;
  week: number | null;
  session: number | null;
  published: boolean;
}

/**
 * 관리 필요 학생 자동 감지 — 기존 DB 값만으로 판단하는 기준입니다.
 *  ① 수업 완료 14일 초과 = 위험(high) / 7일 초과 = 주의(warn), 기록 자체가 없으면 위험
 *  ② 7일 넘게 앱에 들어오지 않음 = 주의
 *  ③ 이번 주 배정 주차 자료를 하나도 열지 않음 = 주의
 *  ④ 이번 주 자료를 열었지만 완료(다 봄)하지 않은 것이 남음 = 주의
 *  ⑤ 배정 주차보다 완료 주차가 3주 이상 뒤짐 = 주의
 * 기준은 화면 카드 하단에 그대로 적어 두어, 원장님이 왜 떴는지 알 수 있게 합니다.
 */
export function riskOf(row: AdminBoardRow, today = kstToday()): RiskSignal[] {
  const out: RiskSignal[] = [];
  const d = row.days_since_done;
  if (d === null) {
    out.push({ code: 'no_done', level: 'high', label: '수업 완료 기록 없음' });
  } else if (d >= 14) {
    out.push({ code: 'stale_done', level: 'high', label: `${d}일째 완료 없음` });
  } else if (d >= 7) {
    out.push({ code: 'stale_done', level: 'warn', label: `${d}일째 완료 없음` });
  }

  const seenDays = row.last_seen_at ? daysBetween(today, kstDateOf(row.last_seen_at)) : null;
  if (seenDays === null) {
    out.push({ code: 'not_seen', level: 'warn', label: '접속 기록 없음' });
  } else if (seenDays >= 7) {
    out.push({ code: 'not_seen', level: 'warn', label: `${seenDays}일째 접속 없음` });
  }

  const total = row.week_materials.length;
  const opened = row.week_materials.filter((m) => m.opened).length;
  const doneCount = row.week_materials.filter((m) => m.done).length;
  if (total > 0 && opened === 0) {
    out.push({ code: 'materials_unopened', level: 'warn', label: `이번 주 자료 ${total}개 미열람` });
  } else if (total > 0 && doneCount < total) {
    out.push({ code: 'materials_undone', level: 'warn', label: `이번 주 자료 ${total - doneCount}개 미완료` });
  }

  if (row.week - row.done_weeks >= 3) {
    out.push({
      code: 'progress_behind',
      level: 'warn',
      label: `배정 ${row.week}주 · 완료 ${row.done_weeks}주`,
    });
  }

  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'high' ? -1 : 1));
}

/** 위험도가 높은 학생부터 (high 개수 → 신호 개수 → 이름) */
export function riskRank(row: AdminBoardRow): number {
  const high = row.risk.filter((r) => r.level === 'high').length;
  return high * 10 + row.risk.length;
}

const ENCOURAGE: Record<TemperamentType, string> = {
  EXPLORER: '왜 그런지 끝까지 파고드는 모습이 좋았어요.',
  CREATOR: '자기만의 방식으로 만들어 내는 힘이 좋았어요.',
  CHALLENGER: '어려운 부분도 일단 해 보는 힘이 좋았어요.',
  SYSTEMATIC: '차근차근 순서대로 정리하는 힘이 좋았어요.',
};

/**
 * 학부모에게 보낼 3줄 요약 — 원장님이 버튼 한 번으로 복사합니다.
 *  ① 오늘 배운 핵심 주제  ② 완료한 실습/기질 미션 현황  ③ 다음 수업 예고 + 격려 한 줄
 * DB에 있는 값만 씁니다(자료·진도·기질·완료 체크). 새 문장을 지어내지 않습니다.
 */
export function buildParentSummary(row: AdminBoardRow): string {
  const track = (row.track || row.profile_track || 'python') as Track;
  const trackMeta = TRACK_META[track] ?? TRACK_META.python;
  const plan = CURRICULUM[track] ?? [];
  const thisWeek = plan.find((w) => w.week === row.week);
  const nextWeek = plan.find((w) => w.week === row.week + 1);
  const temper = row.temperament_type ? TEMPERAMENTS[row.temperament_type] : null;
  const total = row.week_materials.length;
  const doneCount = row.week_materials.filter((m) => m.done).length;
  const opened = row.week_materials.filter((m) => m.opened).length;

  const title = thisWeek ? `${row.week}주차 ${row.session}회차 · ${thisWeek.title}` : `${row.week}주차 ${row.session}회차 수업`;
  // 오늘 차시 자료 제목이 있으면 그걸 그대로 씁니다 — ‘만든다’ 같은 지시문보다 학부모가 읽기 좋아요
  const mat = row.week_materials.find((m) => m.session === row.session) ?? row.week_materials[0];
  const matTitle = mat ? mat.title.replace(/\s*[（(]2시간[)）]\s*$/, '').trim() : null;
  const topic = matTitle ?? (thisWeek ? (row.session === 2 ? thisWeek.plan2 : thisWeek.goal) : `${trackMeta.label} 수업`);
  const line1 = `오늘 수업: ${title} — ${topic}`;

  const parts: string[] = [];
  if (total > 0) {
    parts.push(`이번 주 실습 자료 ${total}개 중 ${doneCount}개 완료${opened > doneCount ? ` (${opened - doneCount}개는 열어만 봄)` : ''}`);
  } else {
    parts.push('이번 주 실습 자료는 배정 전');
  }
  parts.push(`24주 진도 ${row.done_weeks}/24주`);
  if (temper) parts.push(`기질 맞춤 숙제(${temper.emoji} ${temper.name}) 확인`);
  if (row.done_today) parts.push('수업 완료 체크까지 마침');
  const line2 = `완료한 것: ${parts.join(' · ')}`;

  const nextTitle =
    row.session === 1
      ? thisWeek
        ? `같은 주 2회차 ‘${thisWeek.title}’ 마무리·수정`
        : `${row.week}주차 2회차`
      : nextWeek
        ? `${nextWeek.week}주차 ‘${nextWeek.title}’`
        : '24주 마무리 발표';
  const encourage = row.temperament_type ? ENCOURAGE[row.temperament_type] : '오늘도 끝까지 해냈어요.';
  const line3 = `다음 수업: ${nextTitle} 예정이에요. ${nameWithSubject(row.name)} ${encourage}`;

  return [line1, line2, line3].join('\n');
}

interface StudentRow {
  id: string;
  name: string;
  grade: number;
  class_name: string | null;
  active: boolean;
  coding_level: string;
  temperament_type: string | null;
  temperament_code: string | null;
  last_seen_at: string | null;
}

function defaultTrack(codingLevel: string): string {
  if (codingLevel === 'C2') return 'python';
  if (codingLevel === 'C3') return 'roblox';
  if (codingLevel === 'C4') return 'unity';
  return 'scratch';
}

export async function setTemperament(studentId: string, type: TemperamentType | null): Promise<void> {
  const { error } = await client().rpc('admin_set_temperament', {
    p_student_id: studentId,
    p_type: type,
  });
  if (error) throw new Error(error.message);
}

export async function loadPortfolios(status?: AdminPortfolioRow['status']): Promise<AdminPortfolioRow[]> {
  const db = client();
  let q = db
    .from('portfolios')
    .select('id,student_id,status,title,intro,share_token,review_note,reviewed_at,updated_at,view_count')
    .order('updated_at', { ascending: false });
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  if (!rows.length) return [];

  const ids = rows.map((r: { id: string }) => r.id);
  const studentIds = Array.from(new Set(rows.map((r: { student_id: string }) => r.student_id)));
  const [items, students] = await Promise.all([
    db.from('portfolio_items').select('portfolio_id,kind,title,description,url,image_url,awarded_by,awarded_on,sort_no').in('portfolio_id', ids).order('sort_no'),
    db.from('students').select('id,name,grade').in('id', studentIds),
  ]);
  if (items.error) throw new Error(items.error.message);
  const studentOf = new Map((students.data ?? []).map((s: { id: string; name: string; grade: number }) => [s.id, s]));
  const itemsOf = new Map<string, PortfolioItem[]>();  (items.data ?? []).forEach((i: PortfolioItem & { portfolio_id: string }) => {
    const arr = itemsOf.get(i.portfolio_id) ?? [];
    arr.push({
      kind: i.kind,
      title: i.title,
      description: i.description ?? '',
      url: i.url ?? '',
      image_url: i.image_url ?? '',
      awarded_by: i.awarded_by ?? '',
      awarded_on: i.awarded_on ?? '',
    });
    itemsOf.set(i.portfolio_id, arr);
  });

  // 원장 한 줄 코멘트는 DB 패치(patch-portfolio-teacher-note.sql) 적용 전에는 컬럼이 없어 실패합니다.
  // 그래도 승인함 자체는 열려야 하므로 따로 읽고, 없으면 빈 값으로 둡니다.
  const noteOf = new Map<string, string | null>();
  try {
    const notes = await db.from('portfolios').select('id,teacher_note').in('id', ids);
    (notes.data ?? []).forEach((n: { id: string; teacher_note: string | null }) => noteOf.set(n.id, n.teacher_note));
  } catch {
    /* 컬럼 미적용 — 무시 */
  }

  return rows.map((r: Omit<AdminPortfolioRow, 'student_name' | 'grade' | 'items' | 'teacher_note'>) => ({
    ...r,
    student_name: studentOf.get(r.student_id)?.name ?? '(이름 없음)',
    grade: studentOf.get(r.student_id)?.grade ?? null,
    teacher_note: noteOf.get(r.id) ?? null,
    items: itemsOf.get(r.id) ?? [],
  }));
}

/**
 * 학부모 공유 링크에 보일 ‘원장 한 줄 코멘트’ 저장.
 * portfolios.teacher_note 컬럼 + admin_set_portfolio_note RPC 가 필요합니다.
 */
export async function savePortfolioNote(id: string, note: string): Promise<void> {
  const { error } = await client().rpc('admin_set_portfolio_note', {
    p_id: id,
    p_note: note.trim() || null,
  });
  if (error) {
    if (/Could not find the function|schema cache|does not exist/i.test(error.message)) {
      throw new Error('아직 준비 중이에요 — DB에 teacher_note 컬럼·RPC를 먼저 적용해야 저장됩니다(자비스에게 요청).');
    }
    throw new Error(error.message);
  }
}

export async function reviewPortfolio(
  id: string,
  action: 'approve' | 'reject',
  note?: string
): Promise<{ status: string; share_token: string | null }> {
  const { data, error } = await client().rpc('admin_review_portfolio', {
    p_id: id,
    p_action: action,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
  return data as { status: string; share_token: string | null };
}

/* ------------------------------ 대회 · IT뉴스 관리 ------------------------------ */

export interface AdminCompetition extends Competition {
  visible: boolean;
  sort_no: number;
}

export interface AdminNews extends NewsItem {
  visible: boolean;
  sort_no: number;
}

export async function loadFeedAdmin(): Promise<{ competitions: AdminCompetition[]; news: AdminNews[] }> {
  const db = client();
  const [comp, news] = await Promise.all([
    db.from('competitions').select('*').order('sort_no').order('end_date', { ascending: true, nullsFirst: false }),
    db.from('it_news').select('*').order('sort_no').order('published_at', { ascending: false, nullsFirst: false }),
  ]);
  if (comp.error) throw new Error(comp.error.message);
  if (news.error) throw new Error(news.error.message);
  return { competitions: (comp.data ?? []) as AdminCompetition[], news: (news.data ?? []) as AdminNews[] };
}

export type CompetitionInput = {
  id?: string;
  title: string;
  host: string;
  target: Competition['target'];
  start_date: string | null;
  end_date: string | null;
  event_date: string | null;
  url: string;
  summary: string;
  visible: boolean;
  sort_no: number;
};

export async function saveCompetition(input: CompetitionInput): Promise<void> {
  const db = client();
  const row = { ...input, updated_at: new Date().toISOString() };
  const { error } = input.id
    ? await db.from('competitions').update(row).eq('id', input.id)
    : await db.from('competitions').insert(row);
  if (error) throw new Error(error.message);
}

export async function deleteCompetition(id: string): Promise<void> {
  const { error } = await client().from('competitions').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function toggleCompetition(id: string, visible: boolean): Promise<void> {
  const { error } = await client().from('competitions').update({ visible }).eq('id', id);
  if (error) throw new Error(error.message);
}

export type NewsInput = {
  id?: string;
  title: string;
  source: string;
  url: string;
  summary: string;
  tag: string;
  published_at: string | null;
  visible: boolean;
  sort_no: number;
};

export async function saveNews(input: NewsInput): Promise<void> {
  const db = client();
  const { error } = input.id
    ? await db.from('it_news').update(input).eq('id', input.id)
    : await db.from('it_news').insert(input);
  if (error) throw new Error(error.message);
}

export async function deleteNews(id: string): Promise<void> {
  const { error } = await client().from('it_news').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function toggleNews(id: string, visible: boolean): Promise<void> {
  const { error } = await client().from('it_news').update({ visible }).eq('id', id);
  if (error) throw new Error(error.message);
}
