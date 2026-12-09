import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSession, useVocaStore } from '../app-context';
import StudentNav from '../components/StudentNav';
import StudentHeader from '../components/StudentHeader';
import { Badge, Bar, Button, Card, Collapse, SectionTitle } from '../components/ui';
import { buildCodingMission, buildCodingReview, CODING_GAME_LIST, CODING_GAME_META, shuffleChoices, type CodingMissionItem } from '../lib/coding';
import { useClassStore } from '../lib/classStore';
import OneTouchBoard from '../components/student/OneTouchBoard';
import { materialStore, useMaterialStore } from '../lib/materialStore';
import { CURRICULUM, TRACK_META } from '../lib/curriculum';
import { problemById } from '../data/codingSeed';
import { sfx } from '../lib/sound';
import { cn, nameWithSubject, PAGE_W, pct, weekStartStr, ymd } from '../lib/util';
import { CODING_LEVELS, CODING_LEVEL_META, CODING_KIND_META, type CodingGameKey, type CodingProblem, type Student } from '../types';

type Tab = 'today' | 'wrong';

/**
 * 💻 코딩 모드 홈 — 오늘의 코딩 미션과 코딩 오답노트.
 * 영어 홈(StudentHome)과 같은 라우트(`/`, `/?tab=wrong`)를 쓰고 과목에 따라 갈아 끼웁니다.
 */
export default function CodingHome() {
  const store = useVocaStore();
  const cls = useClassStore();
  const ms = useMaterialStore();
  const navigate = useNavigate();
  const { student, logout } = useSession();
  const [params] = useSearchParams();
  const tab: Tab = params.get('tab') === 'wrong' ? 'wrong' : 'today';

  const [mission, setMission] = useState<{ items: CodingMissionItem[]; mode: 'mission' | 'review' } | null>(null);

  useEffect(() => {
    if (ms.mode === 'cloud' && store.studentToken) void ms.loadStudentCloud(store.studentToken);
    if (ms.mode === 'cloud' && store.studentToken) void cls.pullStudentCloud(store.studentToken, student?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms.mode, store.studentToken]);

  if (!student) return null;

  const level = student.coding_level;
  const meta = CODING_LEVEL_META[level];
  const todayMission = buildCodingMission(student);
  const wrongNotes = store
    .codingWrongNotesFor(student.id)
    .map((n) => ({ note: n, problem: problemById(n.problem_id) }))
    .filter((x): x is { note: typeof x.note; problem: CodingProblem } => !!x.problem);

  const weekStart = weekStartStr();
  const weekLogs = store.codingLogsFor(student.id).filter((l) => ymd(new Date(l.answered_at)) >= weekStart);
  const weekCorrect = weekLogs.filter((l) => l.is_correct).length;

  /* ---- 내 24주 진도 · 작품 보관함 (원장님이 체크한 진도를 학생이 그대로 봅니다) ---- */
  const profile = cls.profile(student.id, student.coding_level);
  const trackMeta = TRACK_META[profile.track];
  const plan = CURRICULUM[profile.track];
  const doneWeeks = cls.doneWeeks(student.id);
  const donePct = Math.round((doneWeeks.length / 24) * 100);
  const nextWeek = cls.nextWeek(student.id);
  const assignRow = ms.assignment ?? materialStore.localAssignment(student.id);
  const assignTrack = assignRow?.track ?? profile.track;
  const assignWeek = Number(assignRow?.week ?? Math.min(nextWeek, 24));
  const assignSession = Number(assignRow?.session ?? 1) === 2 ? 2 : 1;
  const materialPool = ms.mode === 'cloud' ? ms.materials : materialStore.localAll();
  const materialCount = materialPool.filter(
    (m) => m.published !== false && m.week === assignWeek && (m.track ? m.track === assignTrack : true)
  ).length;
  const assignLabel = `${TRACK_META[assignTrack as keyof typeof TRACK_META]?.label ?? assignTrack} ${assignWeek}주차 ${assignSession}회차`;
  const thisWeek = plan.find((w) => w.week === nextWeek);
  const works = cls.worksFor(student.id).filter((w) => !!w.photo);
  const workCount = cls.worksFor(student.id).length;

  const startMission = (items: CodingMissionItem[], mode: 'mission' | 'review') => {
    if (!items.length) return;
    setMission({ items, mode });
  };

  return (
    <div className="min-h-screen pb-safe">
      <StudentHeader
        icon="💻"
        brand="라피네코딩 두정점 · 코딩"
        title="라피네 클래스"
        accent="dark"
        right={
          <>
            <button
              onClick={() => navigate('/shop')}
              className="whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-700 hover:bg-amber-200"
              data-testid="coding-cash"
            >
              💰 {store.cashBalance(student.id).toLocaleString()}원
            </button>
            <button
              onClick={logout}
              className="whitespace-nowrap rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50"
            >
              나가기
            </button>
          </>
        }
      />

      <main className={cn(PAGE_W, 'pb-28 pt-4 md:pb-24')} data-testid="coding-home">
        {mission ? (
          <MissionRunner
            student={student}
            items={mission.items}
            mode={mission.mode}
            onExit={() => setMission(null)}
            onGoGame={() => navigate('/game')}
          />
        ) : (
          <>
            <div className="mb-4 flex items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 text-lg font-extrabold text-white shadow-soft">
                {student.name.slice(0, 1)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xl font-extrabold text-slate-900">안녕, {student.name}! 👋</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', meta.badge)} data-testid="coding-level-pill">
                    💻 {meta.label}
                  </span>
                  <span>{meta.desc} · {meta.grades}</span>
                </p>
              </div>
            </div>

            {tab === 'today' ? (
              <div className="space-y-3">
                <OneTouchBoard
                  student={student}
                  token={store.studentToken}
                  materials={materialPool}
                  fallback={{ track: assignTrack, week: assignWeek, session: assignSession }}
                  onStart={
                    todayMission.items.length
                      ? () => startMission(todayMission.items, 'mission')
                      : () => navigate('/materials')
                  }
                  startLabel={
                    todayMission.items.length
                      ? todayMission.reviewCount > 0
                        ? `오늘의 코딩 미션 ${todayMission.target}문제 (오답 복습 ${todayMission.reviewCount})`
                        : `오늘의 코딩 미션 ${todayMission.target}문제 시작`
                      : '이번 주 수업자료 보기'
                  }
                  focusStats={{ solved: weekLogs.length, accuracy: pct(weekCorrect, weekLogs.length), wrong: wrongNotes.length }}
                  onGame={() => navigate('/game')}
                  progressWeeks={doneWeeks}
                />

                {/* 전체 커리큘럼·이전 자료는 접어 두고, 첫 화면은 '이번 주 한 가지'만 크게 */}
                <Collapse
                  testId="coding-week-collapse"
                  title="전체 24주 진도 · 이번 주 자료"
                  sub={`${trackMeta.emoji} ${trackMeta.label} · 수업 진도 ${doneWeeks.length}/24주 · 이번 주 자료 ${materialCount}개`}
                  badge={
                    <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-extrabold text-brand-700">
                      {donePct}%
                    </span>
                  }
                >
                  <section data-testid="coding-week-card" className="rounded-2xl bg-slate-50/70 p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-extrabold text-brand-600">
                          오늘의 24주 진도 · {trackMeta.emoji} {trackMeta.label}
                          <span className="ml-1 font-bold text-slate-400">(선생님 체크 기준)</span>
                        </p>
                        <p className="mt-1 text-[15px] font-extrabold leading-snug text-slate-900" data-testid="coding-week-title">
                          {thisWeek ? `${thisWeek.week}주차 · ${thisWeek.title}` : '24주를 모두 마쳤어요 🎉'}
                        </p>
                        <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">
                          {thisWeek ? thisWeek.goal : '다음 24주 목표를 선생님과 함께 정해 보세요.'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xl font-extrabold text-slate-900">
                          {doneWeeks.length}
                          <span className="ml-0.5 text-[11px] font-bold text-slate-400">/24주</span>
                        </p>
                        <p className="text-[11px] font-bold text-brand-600">{donePct}%</p>
                      </div>
                    </div>

                    <div className="mt-3">
                      <Bar ratio={doneWeeks.length / 24} tone="mint" />
                    </div>
                    <div className="mt-2 flex items-center gap-[3px]" aria-hidden>
                      {Array.from({ length: 24 }, (_, i) => i + 1).map((w) => {
                        const isDone = doneWeeks.includes(w);
                        return (
                          <span
                            key={w}
                            className={cn(
                              'h-1.5 flex-1 rounded-full',
                              isDone ? 'bg-emerald-400' : w === nextWeek ? 'bg-brand-400' : 'bg-slate-200'
                            )}
                          />
                        );
                      })}
                    </div>
                    <p className="mt-1.5 text-[10.5px] font-semibold text-slate-400">
                      {doneWeeks.length}주 완료 · {thisWeek ? `이번 주는 ${thisWeek.week}주차예요` : '다음 목표를 정해요'}
                    </p>

                    <button
                      onClick={() => navigate('/hints')}
                      data-testid="coding-week-hint"
                      className="mt-3 flex w-full items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2.5 text-left transition active:scale-[0.99] hover:bg-amber-100/70"
                    >
                      <span className="text-lg">💡</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12px] font-extrabold text-amber-700">이번 주 핵심 힌트 바로가기</span>
                        <span className="mt-0.5 block truncate text-[11px] text-amber-700/80">
                          {nameWithSubject(student.name)} 지금 배우는 {thisWeek ? `${thisWeek.week}주차` : '다음'} 힌트 카드
                        </span>
                      </span>
                      <span className="text-amber-500">›</span>
                    </button>

                    <button
                      onClick={() => navigate('/materials')}
                      data-testid="coding-materials-link"
                      className="mt-2 flex w-full items-center gap-2 rounded-2xl bg-brand-50 px-3 py-2.5 text-left transition active:scale-[0.99] hover:bg-brand-100/70"
                    >
                      <span className="text-lg">📂</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12px] font-extrabold text-brand-700">
                          이번 주 수업자료 · {materialCount}개
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-brand-700/80">
                          {assignLabel} — 1회차 이론+만들기 / 2회차 업그레이드
                        </span>
                      </span>
                      <span className="text-brand-500">›</span>
                    </button>
                  </section>

                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => navigate('/hints')}
                      data-testid="coding-hints-tile"
                      className="rounded-2xl bg-gradient-to-br from-amber-50 via-white to-white p-3 text-left ring-1 ring-amber-100 transition active:scale-[0.99] hover:shadow-soft"
                    >
                      <span className="grid h-9 w-9 place-items-center rounded-2xl bg-amber-100 text-lg">💡</span>
                      <span className="mt-1.5 block text-[13px] font-extrabold text-slate-900">복습 힌트</span>
                      <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">집에서 막힐 때 보는 카드</span>
                    </button>
                    <button
                      onClick={() => navigate('/works')}
                      data-testid="coding-works-tile"
                      className="rounded-2xl bg-gradient-to-br from-brand-50 via-white to-white p-3 text-left ring-1 ring-brand-100 transition active:scale-[0.99] hover:shadow-soft"
                    >
                      {works[0] ? (
                        <img src={works[0].photo} alt="" className="h-9 w-9 rounded-2xl object-cover ring-1 ring-white" />
                      ) : (
                        <span className="grid h-9 w-9 place-items-center rounded-2xl bg-brand-100 text-lg">🎨</span>
                      )}
                      <span className="mt-1.5 block text-[13px] font-extrabold text-slate-900">내 작품 {workCount}개</span>
                      <span className="mt-0.5 block truncate text-[11px] leading-relaxed text-slate-500">
                        {cls.worksFor(student.id)[0]?.title ?? '만든 것을 사진으로 남겨요'}
                      </span>
                    </button>
                  </div>
                </Collapse>

                <Collapse
                  testId="coding-more-collapse"
                  title="코딩 5종 게임 · 나의 코딩 길"
                  sub={`오늘 적립 ${store.todayCashEarned(student.id)} / ${store.cashDailyLimit()}원 · 레벨은 원장님이 바꿔 줄 수 있어요`}
                >
                  <div className="rounded-2xl bg-slate-50/70 p-3" data-testid="coding-games-card">
                    <p className="text-[12.5px] font-extrabold text-slate-800">코딩 5종 게임</p>
                    <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {CODING_GAME_LIST.map((key) => (
                        <button
                          key={key}
                          onClick={() => navigate(`/game?g=${key}`)}
                          data-testid={`coding-game-tile-${key}`}
                          className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-2 text-left ring-1 ring-slate-100 transition active:scale-[0.98] hover:bg-brand-50/50"
                        >
                          <span className="text-base">{CODING_GAME_META[key].icon}</span>
                          <span className="min-w-0 flex-1 truncate text-[11.5px] font-bold text-slate-700">
                            {CODING_GAME_META[key].label}
                          </span>
                          <span className="text-[10px] font-bold text-brand-600">▶</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <ul className="mt-2 space-y-1">
                    {CODING_LEVELS.map((lv) => {
                      const active = lv === level;
                      return (
                        <li
                          key={lv}
                          data-testid={`coding-level-${lv}`}
                          className={cn(
                            'flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px]',
                            active ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-500'
                          )}
                        >
                          <span className="font-bold">{CODING_LEVEL_META[lv].short}</span>
                          <span className={cn('flex-1 truncate', active ? 'text-white/85' : 'text-slate-500')}>
                            {CODING_LEVEL_META[lv].desc}
                          </span>
                          {active ? <span className="text-[9.5px] font-bold text-sunny">지금</span> : null}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">
                    {student.enabled_subjects.includes('english') ? '남은 캐시는 영어 학습과 나눠 써요. ' : ''}상점에서 기프티콘으로 바꿀 수 있어요.
                  </p>
                </Collapse>
              </div>
            ) : (
              <section className="space-y-4">
                <Card className="bg-gradient-to-br from-slate-50 to-white">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-700">코딩 오답노트</p>
                      <p className="mt-1 text-xs text-slate-500">틀린 문제는 해설과 함께 여기 저장돼요. 다시 맞히면 졸업!</p>
                    </div>
                    <Button
                      size="sm"
                      variant="sun"
                      data-testid="coding-review-start"
                      disabled={!wrongNotes.length}
                      onClick={() => startMission(buildCodingReview(student).items, 'review')}
                    >
                      오답 복습
                    </Button>
                  </div>
                </Card>

                {wrongNotes.length === 0 ? (
                  <Card>
                    <p className="py-6 text-center text-sm text-slate-500" data-testid="coding-wrong-empty">
                      코딩 오답이 없어요. 아주 좋아요! 🎈
                    </p>
                  </Card>
                ) : (
                  wrongNotes.map(({ note, problem }) => (
                    <Card key={problem.id} className="p-4" data-testid="coding-wrong-item">
                      <div className="flex items-start gap-2">
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', CODING_LEVEL_META[problem.level].badge)}>
                          {problem.level}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          {CODING_KIND_META[problem.kind].icon} {CODING_KIND_META[problem.kind].label}
                        </span>
                        <span className="ml-auto text-[11px] font-semibold text-rose-400">{note.miss_count}번 틀림</span>
                      </div>
                      <p className="mt-2 text-sm font-bold text-slate-900">{problem.prompt}</p>
                      {problem.code ? <CodeBlock code={problem.code} /> : null}
                      {problem.lines ? <CodeLines lines={problem.lines} answerLine={problem.answerLine} /> : null}
                      <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2" data-testid="coding-wrong-explain">
                        <p className="text-[11px] font-bold text-amber-700">해설</p>
                        <p className="mt-0.5 text-[12px] leading-relaxed text-amber-900">{problem.explanation}</p>
                      </div>
                    </Card>
                  ))
                )}
              </section>
            )}
          </>
        )}
      </main>

      <StudentNav active="learn" />
    </div>
  );
}

/* ------------------------------- 공통 코드 표시 ------------------------------ */

function CodeBlock({ code }: { code: string }) {
  return (
    <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-900 px-3 py-2.5 text-[12px] leading-relaxed text-slate-100 thin-scroll">
      <code>{code}</code>
    </pre>
  );
}

function CodeLines({ lines, answerLine }: { lines: string[]; answerLine?: number }) {
  return (
    <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-900 px-3 py-2.5 text-[12px] leading-relaxed text-slate-100 thin-scroll">
      <code>
        {lines.map((line, i) => (
          <div key={i} className={cn(answerLine === i && 'text-amber-300')}>
            {line}
          </div>
        ))}
      </code>
    </pre>
  );
}

/* --------------------------------- 미션 풀이 -------------------------------- */

function MissionRunner({
  student,
  items,
  mode,
  onExit,
  onGoGame,
}: {
  student: Student;
  items: CodingMissionItem[];
  mode: 'mission' | 'review';
  onExit: () => void;
  onGoGame: () => void;
}) {
  const store = useVocaStore();
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [graded, setGraded] = useState<{ problem: CodingProblem; correct: boolean }[]>([]);
  const [done, setDone] = useState(false);

  const item = items[index];
  const problem = item.problem;
  const opts = useMemo(() => shuffleChoices(problem), [problem.id]);

  if (done) {
    const correct = graded.filter((g) => g.correct).length;
    const wrong = graded.filter((g) => !g.correct);
    return (
      <Card className="border-brand-100 bg-gradient-to-br from-brand-50 via-white to-amber-50" data-testid="coding-result">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-extrabold text-slate-900">코딩 미션 끝! 🎉</p>
            <p className="mt-1 text-xs font-semibold text-slate-500">
              {CODING_LEVEL_META[student.coding_level].label} · 정답 <span data-testid="coding-result-score">{correct}</span> / {graded.length}
            </p>
          </div>
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-2xl text-white">
            {correct === graded.length ? '🏆' : '💪'}
          </div>
        </div>

        {wrong.length ? (
          <div className="mt-3 space-y-2">
            <p className="text-xs font-bold text-slate-700">틀린 문제는 오답노트에 저장했어요 · 해설을 꼭 읽어 보세요</p>
            {wrong.map((g) => (
              <div key={g.problem.id} className="rounded-2xl bg-white px-3 py-2.5" data-testid="coding-result-wrong">
                <p className="text-[13px] font-bold text-slate-800">{g.problem.prompt}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{g.problem.explanation}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
            한 문제도 틀리지 않았어요. 완벽해요! ✨
          </p>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button className="flex-1" data-testid="coding-result-home" onClick={onExit}>
            코딩 홈으로
          </Button>
          <Button variant="sun" className="flex-1" onClick={onGoGame}>
            🎮 코딩 게임 하기
          </Button>
        </div>
      </Card>
    );
  }

  const isLast = index + 1 >= items.length;

  const choose = (i: number) => {
    if (picked !== null) return;
    const correct = i === opts.answer;
    setPicked(i);
    if (correct) sfx.match(1);
    else sfx.miss();
    store.recordCodingAnswer(student, problem, correct, mode === 'review' ? 'review' : 'mission');
    setGraded((g) => [...g, { problem, correct }]);
  };

  const next = () => {
    if (isLast) {
      setDone(true);
      sfx.win();
      return;
    }
    setIndex(index + 1);
    setPicked(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <button onClick={onExit} className="text-xs font-semibold text-slate-400 hover:text-slate-600">
          ← 그만하기
        </button>
        <span className="text-xs font-bold text-slate-500" data-testid="coding-mission-progress">
          {index + 1} / {items.length}
        </span>
      </div>
      <Bar ratio={(index + (picked !== null ? 1 : 0)) / items.length} />

      <Card className="mt-1">
        <div className="flex items-center gap-1.5">
          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', CODING_LEVEL_META[problem.level].badge)}>
            {problem.level}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
            {CODING_KIND_META[problem.kind].icon} {CODING_KIND_META[problem.kind].label}
          </span>
          <span className="text-[10px] font-semibold text-slate-400">{problem.topic}</span>
          {item.kind === 'review' ? <Badge tone="sun">복습</Badge> : null}
        </div>

        <p className="mt-2 text-[15px] font-bold leading-snug text-slate-900">{problem.prompt}</p>
        {problem.code ? <CodeBlock code={problem.code} /> : null}

        <div className="mt-3 space-y-2">
          {opts.choices.map((choice, i) => {
            const isAnswer = i === opts.answer;
            const state = picked === null ? 'idle' : isAnswer ? 'right' : picked === i ? 'wrong' : 'dim';
            return (
              <button
                key={`${problem.id}-${i}`}
                data-testid={`coding-choice-${i}`}
                data-correct={isAnswer ? '1' : '0'}
                onClick={() => choose(i)}
                disabled={picked !== null}
                className={cn(
                  'flex w-full items-start gap-2 rounded-2xl px-3.5 py-3 text-left text-[13px] font-semibold transition',
                  state === 'idle' && 'bg-slate-50 text-slate-700 ring-1 ring-slate-200 hover:bg-white',
                  state === 'right' && 'bg-emerald-50 text-emerald-800 ring-2 ring-emerald-300',
                  state === 'wrong' && 'bg-rose-50 text-rose-700 ring-2 ring-rose-300',
                  state === 'dim' && 'bg-slate-50 text-slate-400 ring-1 ring-slate-100'
                )}
              >
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/80 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">
                  {i + 1}
                </span>
                <span className="whitespace-pre-line">{choice}</span>
              </button>
            );
          })}
        </div>

        {picked !== null ? (
          <div className="mt-3" data-testid="coding-feedback">
            <p className={cn('text-sm font-bold', picked === opts.answer ? 'text-emerald-600' : 'text-rose-500')}>
              {picked === opts.answer ? '정답이에요! 🎯' : '아쉬워요. 해설을 읽어 봐요.'}
            </p>
            <p className="mt-1 rounded-xl bg-slate-50 px-3 py-2 text-[12px] leading-relaxed text-slate-600" data-testid="coding-explanation">
              {problem.explanation}
            </p>
            <Button className="mt-3 w-full" data-testid="coding-next" onClick={next}>
              {isLast ? '결과 보기' : '다음 문제'}
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
