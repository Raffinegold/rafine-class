import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Modal, useToast } from '../ui';
import { buildParentSummary, riskRank, type AdminBoardRow } from '../../lib/adminApi';
import { TRACK_META } from '../../lib/curriculum';
import { TEMPERAMENTS } from '../../lib/temperament';
import { cn, copyText } from '../../lib/util';

/* -------------------------------------------------------------------------- */
/*  ② 관리 필요 학생 자동 감지 카드 — 진도 보드 최상단                          */
/* -------------------------------------------------------------------------- */

export function RiskSignalCard({
  rows,
  onAdvance,
  advancingId,
  onSummary,
  onLocate,
  emptyNote,
}: {
  rows: AdminBoardRow[];
  onAdvance: (row: AdminBoardRow) => void;
  advancingId: string | null;
  onSummary: (row: AdminBoardRow) => void;
  onLocate: (row: AdminBoardRow) => void;
  /** 목록을 못 읽어 신호를 계산하지 못했을 때 보여 줄 안내 */
  emptyNote?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const risky = useMemo(
    () =>
      rows
        .filter((r) => r.active && r.risk.length > 0)
        .sort((a, b) => riskRank(b) - riskRank(a) || a.name.localeCompare(b.name, 'ko')),
    [rows]
  );
  const highCount = risky.filter((r) => r.risk.some((x) => x.level === 'high')).length;

  return (
    <Card
      data-testid="risk-card"
      className={cn(
        'mt-3 border p-4',
        risky.length ? 'border-amber-100 bg-gradient-to-br from-amber-50/80 via-white to-white' : 'border-emerald-100 bg-emerald-50/50'
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className={cn(
              'grid h-9 w-9 shrink-0 place-items-center rounded-2xl text-base',
              risky.length ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
            )}
            aria-hidden
          >
            {risky.length ? '🚨' : '✅'}
          </span>
          <div className="min-w-0">
            <p className="text-[14.5px] font-extrabold leading-tight text-slate-900">
              관리 필요 학생
              {risky.length ? (
                <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10.5px] font-extrabold text-white align-middle">
                  {risky.length}명
                </span>
              ) : null}
            </p>
            <p className="mt-0.5 text-[11.5px] font-semibold text-slate-500">
              {risky.length
                ? highCount
                  ? `먼저 연락할 학생 ${highCount}명 · 카드를 누르면 진도와 다음 배정까지 바로 보여요`
                  : '카드를 누르면 진도·자료 상태와 다음 배정 버튼이 열려요'
                : '완료·접속·자료 열람을 자동으로 확인한 결과예요'}
            </p>
          </div>
        </div>
        <span className="rounded-full bg-white px-2 py-1 text-[10px] font-bold text-slate-400 ring-1 ring-slate-200">
          완료 7일·접속 7일·자료 미열람 기준
        </span>
      </div>

      {risky.length === 0 ? (
        emptyNote ? (
          <p className="mt-3 rounded-2xl bg-white px-3 py-3 text-center text-[13px] font-bold text-slate-500" data-testid="risk-empty">
            {emptyNote}
          </p>
        ) : (
          <p
            className="mt-3 rounded-2xl bg-white px-3 py-3 text-center text-[13px] font-bold text-emerald-700"
            data-testid="risk-empty"
          >
            모든 학생이 정상 진도 중입니다 🎉
          </p>
        )
      ) : (
        <ul className="mt-3 grid gap-1.5 lg:grid-cols-2">
          {risky.map((r) => {
            const open = openId === r.id;
            const high = r.risk.some((x) => x.level === 'high');
            const total = r.week_materials.length;
            const done = r.week_materials.filter((m) => m.done).length;
            const opened = r.week_materials.filter((m) => m.opened).length;
            return (
              <li
                key={r.id}
                className={cn(
                  'overflow-hidden rounded-2xl border bg-white transition',
                  open ? 'border-amber-200 shadow-soft' : 'border-slate-100'
                )}
                data-testid={`risk-item-${r.name}`}
              >
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : r.id)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
                >
                  <span
                    className={cn('h-2 w-2 shrink-0 rounded-full', high ? 'bg-rose-500' : 'bg-amber-400')}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-1.5">
                      <span className="text-[13.5px] font-extrabold text-slate-900">{r.name}</span>
                      <span className="text-[10.5px] font-semibold text-slate-400">
                        {r.grade}학년 · {r.class_name ?? '-'} · {r.week}주 {r.session}회차
                      </span>
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {r.risk.map((s) => (
                        <span
                          key={s.code}
                          className={cn(
                            'rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                            s.level === 'high' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-700'
                          )}
                        >
                          {s.label}
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className={cn('shrink-0 text-slate-300 transition', open && 'rotate-180')} aria-hidden>
                    ▾
                  </span>
                </button>

                {open ? (
                  <div className="border-t border-slate-100 bg-slate-50/60 px-3 py-3" data-testid="risk-detail">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <MiniStat label="24주 진도" value={`${r.done_weeks}/24주`} sub={`배정 ${r.week}주`} />
                      <MiniStat
                        label="이번 주 자료"
                        value={total ? `${done}/${total} 완료` : '자료 없음'}
                        sub={total ? `열람 ${opened}개` : '다음 주 자료 준비'}
                      />
                      <MiniStat
                        label="마지막 완료"
                        value={
                          r.days_since_done === null ? '기록 없음' : r.days_since_done === 0 ? '오늘' : `${r.days_since_done}일 전`
                        }
                        sub={r.temperament_type ? `${TEMPERAMENTS[r.temperament_type].emoji} ${TEMPERAMENTS[r.temperament_type].name}` : '기질 미설정'}
                      />
                    </div>

                    {total ? (
                      <ul className="mt-2 space-y-1">
                        {r.week_materials.map((m) => (
                          <li key={m.id} className="flex items-center gap-2 text-[11px]">
                            <span
                              className={cn(
                                'grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-bold',
                                m.done
                                  ? 'bg-emerald-500 text-white'
                                  : m.opened
                                    ? 'bg-amber-400 text-white'
                                    : 'bg-slate-200 text-slate-500'
                              )}
                              aria-hidden
                            >
                              {m.done ? '✓' : m.opened ? '…' : ''}
                            </span>
                            <span className={cn('min-w-0 flex-1 truncate', m.done ? 'text-slate-500' : 'text-slate-700')}>
                              {m.title}
                            </span>
                            <span className="shrink-0 text-[10px] font-semibold text-slate-400">
                              {m.done ? '완료' : m.opened ? '열어만 봄' : '안 열음'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {r.session === 2 && r.week < 24 ? (
                        <button
                          type="button"
                          onClick={() => onAdvance(r)}
                          disabled={advancingId === r.id}
                          data-testid={`risk-advance-${r.name}`}
                          className="rounded-xl bg-brand-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-brand-700 disabled:opacity-40"
                        >
                          {advancingId === r.id ? '넘기는 중…' : `다음 주(${r.week + 1}주)로 배정 →`}
                        </button>
                      ) : (
                        <span className="rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 ring-1 ring-slate-200">
                          다음 배정은 2회차에 열려요
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onSummary(r)}
                        className="rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                      >
                        ✉️ 학부모 3줄 요약
                      </button>
                      <button
                        type="button"
                        onClick={() => onLocate(r)}
                        className="rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                      >
                        목록에서 찾기
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2 px-0.5 text-[10px] leading-relaxed text-slate-400">
        기준 — ① 수업 완료 7일 초과(14일 초과는 빨강) ② 7일 넘게 미접속 ③ 이번 주 배정 자료 미열람 ④ 이번 주 자료 열람 후 미완료
        ⑤ 배정 주차보다 완료 주차가 3주 이상 뒤짐. 기존 DB 기록만으로 판단하며, 사람이 손으로 넣은 값은 없습니다.
      </p>
    </Card>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-100">
      <p className="text-[10px] font-bold text-slate-400">{label}</p>
      <p className="mt-0.5 text-[13px] font-extrabold text-slate-900">{value}</p>
      {sub ? <p className="text-[10px] font-semibold text-slate-400">{sub}</p> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  ① 수업 마감 30초 루틴 — 오늘 완료 알림 + 학부모 3줄 요약                    */
/* -------------------------------------------------------------------------- */

export function CloseRoutineSection({
  rows,
  activeCount,
  onSummary,
}: {
  rows: AdminBoardRow[];
  activeCount: number;
  onSummary: (row: AdminBoardRow) => void;
}) {
  const done = useMemo(
    () =>
      rows
        .filter((r) => r.active && r.done_today)
        .sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '')),
    [rows]
  );
  const latest = done[0];

  return (
    <Card data-testid="close-routine" className="mt-3 border border-white bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-base" aria-hidden>
            ⏱️
          </span>
          <div className="min-w-0">
            <p className="text-[14.5px] font-extrabold leading-tight text-slate-900">수업 마감 30초 루틴</p>
            <p className="mt-0.5 text-[11.5px] font-semibold text-slate-500">
              오늘 완료한 학생을 누르면 학부모에게 보낼 3줄 요약이 자동으로 만들어져요
            </p>
          </div>
        </div>
        <span
          className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700"
          data-testid="done-alert"
        >
          오늘 완료 {done.length}/{activeCount}
          {latest?.done_at
            ? ` · 방금 ${latest.name} ${new Date(latest.done_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`
            : ''}
        </span>
      </div>

      {done.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-slate-50 px-3 py-3 text-center text-[12.5px] font-semibold text-slate-500">
          아직 오늘 완료한 학생이 없어요. 학생이 ‘오늘 수업 완료’를 누르면 20초 안에 여기에 나타나요.
        </p>
      ) : (
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {done.map((r) => {
            const isNew = r.done_at ? Date.now() - new Date(r.done_at).getTime() < 10 * 60_000 : false;
            return (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onSummary(r)}
                data-testid={`close-summary-${r.name}`}
                className="flex w-full items-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50/60 px-3 py-2.5 text-left transition hover:bg-emerald-50 active:scale-[0.99]"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-emerald-600 text-[12px] font-extrabold text-white">
                  {r.name.slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-extrabold text-slate-900">{r.name}</span>
                    <span className="shrink-0 rounded-full bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700">
                      ✓ 완료
                    </span>
                    {isNew ? (
                      <span className="relative inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                        <span className="absolute -left-0.5 -top-0.5 h-1.5 w-1.5 animate-ping rounded-full bg-brand-400" aria-hidden />
                        방금
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] font-semibold text-slate-500">
                    {r.done_at
                      ? `${new Date(r.done_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 완료`
                      : '완료'}{' '}
                    · {r.week}주 {r.session}회차 ·{' '}
                    {TRACK_META[r.track as keyof typeof TRACK_META]?.label ?? r.track}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[10px] font-extrabold text-brand-700 ring-1 ring-brand-100">
                  3줄 요약 ✉️
                </span>
              </button>
            </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  학부모 3줄 요약 모달 — 복사 폴백 포함                                      */
/* -------------------------------------------------------------------------- */

export function ParentSummaryModal({ row, onClose }: { row: AdminBoardRow | null; onClose: () => void }) {
  const toast = useToast();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<null | 'ok' | 'fail'>(null);
  const generated = useMemo(() => (row ? buildParentSummary(row) : ''), [row]);
  // 부모가 학생별 key 로 다시 마운트하므로, 열 때마다 그 학생의 초안으로 시작합니다
  const [text, setText] = useState(generated);

  // 3줄이 잘리지 않게 내용에 맞춰 높이를 늘립니다 (넘치면 위아래로 스크롤)
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(320, Math.max(110, el.scrollHeight + 4))}px`;
  }, [text, row]);

  if (!row) return null;

  const doCopy = async () => {
    const ok = await copyText(text);
    if (ok) {
      setCopied('ok');
      toast(`${row.name} 학부모 3줄 요약을 복사했어요`);
    } else {
      setCopied('fail');
      areaRef.current?.focus();
      areaRef.current?.select();
      toast('자동 복사가 막혔어요 — 아래 글을 길게 눌러 복사해 주세요', 'err');
    }
  };

  return (
    <Modal open onClose={onClose} title={`${row.name} · 학부모 3줄 요약`} wide>
      <div data-testid="parent-summary-modal">
        <p className="text-[11.5px] leading-relaxed text-slate-500">
          오늘 수업 기록으로 만든 초안이에요. 필요하면 고친 뒤 복사해 카톡으로 보내세요.
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          {['① 오늘 배운 핵심 주제', '② 완료한 실습·기질 미션', '③ 다음 수업 예고·격려'].map((t) => (
            <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
              {t}
            </span>
          ))}
        </div>

        <textarea
          ref={areaRef}
          data-testid="parent-summary-text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCopied(null);
          }}
          rows={3}
          spellCheck={false}
          className="mt-2 w-full resize-y rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] leading-relaxed text-slate-800 outline-none focus:border-brand-400 focus:bg-white"
        />

        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10.5px] text-slate-400">
            {copied === 'ok'
              ? '✓ 복사됨 — 카톡에 붙여넣기 하세요'
              : copied === 'fail'
                ? '⚠ 자동 복사가 막혀 있어요. 위 글을 직접 선택해 주세요.'
                : '클립보드가 막힌 기기에서는 글을 직접 선택해 복사할 수 있어요'}
          </p>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setText(generated)}
              className="rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50"
            >
              다시 생성
            </button>
            <button
              type="button"
              onClick={() => void doCopy()}
              data-testid="parent-summary-copy"
              className="rounded-xl bg-brand-600 px-3 py-1.5 text-[11.5px] font-extrabold text-white hover:bg-brand-700"
            >
              {copied === 'ok' ? '✓ 복사됨' : '복사하기'}
            </button>
          </div>
        </div>
        {copied === 'fail' ? (
          <p className="mt-1 rounded-xl bg-amber-50 px-2.5 py-2 text-[11px] font-semibold text-amber-700" data-testid="parent-summary-fallback">
            자동 복사가 차단된 환경이에요. 위 글을 길게 눌러 ‘전체 선택 → 복사’ 해 주세요.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
