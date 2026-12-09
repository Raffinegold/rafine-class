import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useVocaStore } from '../app-context';
import ParentReportCard from '../components/ParentReportCard';
import type { ParentReportStudent } from '../components/ParentReportCard';
import { computeWeekStats, type WeekStats } from '../lib/stats';
import { loadParentReport, type ParentReportPayload } from '../lib/parentReport';

/**
 * 학부모 주간 리포트 (/r/:token) — 로그인 없이 열리는 읽기 전용 페이지
 *
 * ① 원장님 기기(이미 students 를 읽을 수 있음)  → 지금처럼 기기 데이터로 계산
 * ② 학부모님 폰(세션 없음)                      → 서버 함수 parent_report(p_token) 로 조회
 * ③ 함수가 아직 DB에 없을 때                     → 죽지 않고 '곧 열립니다' 안내 + 카톡 문의
 *
 * ②의 SQL 은 supabase/patch-parent-report.sql 입니다.
 */

type View =
  | { kind: 'loading' }
  | { kind: 'local'; student: ParentReportStudent; stats: WeekStats }
  | { kind: 'remote'; data: ParentReportPayload }
  | { kind: 'not_found' }
  | { kind: 'not_ready' }
  | { kind: 'error' };

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen pb-safe">
      <div className="mx-auto w-full max-w-md px-4 py-6 md:max-w-3xl md:px-6">{children}</div>
    </div>
  );
}

function Notice({
  emoji,
  title,
  lines,
  tone = 'slate',
  testId,
}: {
  emoji: string;
  title: string;
  lines: string[];
  tone?: 'slate' | 'amber';
  testId?: string;
}) {
  return (
    <Frame>
      <div
        data-testid={testId}
        className="w-full rounded-3xl bg-white p-6 text-center shadow-card ring-1 ring-slate-100"
      >
        <p className="text-3xl">{emoji}</p>
        <p className="mt-3 text-base font-bold text-slate-900">{title}</p>
        {lines.map((line) => (
          <p key={line} className="mt-2 text-sm leading-relaxed text-slate-500">
            {line}
          </p>
        ))}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <a
            href="https://pf.kakao.com/_NPJhG"
            target="_blank"
            rel="noreferrer"
            className="rounded-2xl bg-[#FEE500] px-4 py-2.5 text-sm font-extrabold text-[#3C1E1E] shadow-sm active:scale-[0.98]"
          >
            💬 카톡으로 문의
          </a>
          <Link
            to="/"
            className={`rounded-2xl px-4 py-2.5 text-sm font-semibold text-white ${
              tone === 'amber' ? 'bg-brand-600' : 'bg-slate-700'
            }`}
          >
            라피네 클래스 홈
          </Link>
        </div>
      </div>
    </Frame>
  );
}

export default function ParentReportPage() {
  const { token } = useParams<{ token: string }>();
  const store = useVocaStore();
  const localStudent = token ? store.studentByToken(token) : undefined;
  const [view, setView] = useState<View>(() => ({ kind: 'loading' }));

  useEffect(() => {
    if (!token) {
      setView({ kind: 'not_found' });
      return;
    }

    // ① 원장님 기기에 이미 학생 정보가 있으면 그대로 계산합니다 (기존 동작)
    if (localStudent) {
      store.markReportOpened(token);
      setView({ kind: 'local', student: localStudent, stats: computeWeekStats(localStudent) });
      return;
    }

    // ②③ 세션이 없으면 서버 함수로 조회합니다
    if (store.mode === 'local') {
      // 서버 연결이 없는 체험(데모) 모드 — 기기에도 없는 링크는 확인 불가로 안내합니다
      setView({ kind: 'not_found' });
      return;
    }

    let alive = true;
    setView({ kind: 'loading' });
    loadParentReport(token).then((result) => {
      if (!alive) return;
      if (result.ok) {
        setView({ kind: 'remote', data: result.data });
        return;
      }
      if (result.reason === 'not_ready' || result.reason === 'unavailable') {
        setView({ kind: 'not_ready' });
      } else if (result.reason === 'not_found') {
        setView({ kind: 'not_found' });
      } else {
        setView({ kind: 'error' });
      }
    });

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, localStudent?.id]);

  if (view.kind === 'loading') {
    return (
      <Frame>
        <div
          data-testid="parent-report-loading"
          className="overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-slate-100"
        >
          <div className="animate-pulse bg-gradient-to-br from-brand-600 to-brand-800 px-5 pb-6 pt-5">
            <div className="h-3 w-28 rounded-full bg-white/30" />
            <div className="mt-4 h-6 w-40 rounded-full bg-white/40" />
            <div className="mt-2 h-3 w-32 rounded-full bg-white/25" />
          </div>
          <div className="grid grid-cols-3 gap-px bg-slate-100">
            {[0, 1, 2].map((i) => (
              <div key={i} className="bg-white px-2 py-4">
                <div className="mx-auto h-2.5 w-12 rounded-full bg-slate-100" />
                <div className="mx-auto mt-2 h-5 w-10 rounded-full bg-slate-200/70" />
              </div>
            ))}
          </div>
          <div className="space-y-3 p-5">
            <div className="h-3 w-24 rounded-full bg-slate-100" />
            <div className="h-16 rounded-2xl bg-slate-50" />
            <div className="h-3 w-28 rounded-full bg-slate-100" />
            <div className="h-12 rounded-2xl bg-slate-50" />
          </div>
        </div>
        <p className="mt-3 text-center text-[12px] font-semibold text-slate-400">리포트를 불러오는 중…</p>
      </Frame>
    );
  }

  if (view.kind === 'not_found') {
    return (
      <Notice
        testId="parent-report-invalid"
        emoji="🔒"
        title="링크를 확인해 주세요"
        lines={['링크가 만료됐거나 잘못됐어요. 선생님이 보내 드린 카톡의 링크를 다시 눌러 주세요.']}
      />
    );
  }

  if (view.kind === 'not_ready') {
    return (
      <Notice
        testId="parent-report-not-ready"
        emoji="🛠️"
        title="리포트를 여는 준비가 거의 끝났어요"
        lines={[
          '학부모님 링크로 여는 기능을 막 연결했어요. 잠시 뒤 같은 링크를 다시 눌러 주세요.',
          '급하시면 카톡으로 알려 주시면 선생님이 이번 주 기록을 바로 보내 드립니다.',
        ]}
        tone="amber"
      />
    );
  }

  if (view.kind === 'error') {
    return (
      <Notice
        testId="parent-report-error"
        emoji="📶"
        title="지금은 리포트를 불러오지 못했어요"
        lines={['잠시 뒤 같은 링크를 다시 눌러 주세요. 계속 안 되면 학원으로 연락 주세요.']}
        tone="amber"
      />
    );
  }

  const isRemote = view.kind === 'remote';
  const student = isRemote ? view.data.student : view.student;
  const stats = isRemote ? view.data.stats : view.stats;

  return (
    <Frame>
      <ParentReportCard
        student={student}
        stats={stats}
        labels={isRemote ? { streak: '연속 학습', days: '요일별 학습' } : undefined}
        footerNote={
          isRemote
            ? '정답률은 첫 응답 기준이에요. 이 링크에는 우리 아이 정보만 보이고, 다른 학생 정보와 학원 순위는 보이지 않아요.'
            : undefined
        }
      />
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 no-print">
        <button
          onClick={() => window.print()}
          className="rounded-full bg-white px-4 py-2 text-[12px] font-bold text-slate-600 shadow-sm ring-1 ring-slate-200 active:scale-[0.98]"
        >
          🖨️ 인쇄 / PDF 저장
        </button>
        <a
          href="https://pf.kakao.com/_NPJhG"
          target="_blank"
          rel="noreferrer"
          className="rounded-full bg-[#FEE500] px-4 py-2 text-[12px] font-extrabold text-[#3C1E1E] shadow-sm active:scale-[0.98]"
        >
          💬 카톡으로 문의
        </a>
      </div>
      <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-400">
        {isRemote ? '이 페이지는 학원 기록에서 바로 불러온 읽기 전용 링크예요.' : '이 페이지는 로그인 없이 열람되는 읽기 전용 링크예요.'}
        <br />
        토큰은 학기마다 새로 발급되고, 다른 사람에게 링크가 돌아도 다른 아이 정보는 보이지 않아요.
      </p>
      {isRemote && view.data.generatedAt ? (
        <p className="mt-1 text-center text-[10.5px] text-slate-300">
          {new Date(view.data.generatedAt).toLocaleString('ko-KR', {
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}{' '}
          기준
        </p>
      ) : null}
    </Frame>
  );
}
