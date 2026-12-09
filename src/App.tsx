import { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { SessionProvider, useSession, useVocaStore } from './app-context';
import { SubjectProvider } from './subject-context';
import { ToastProvider } from './components/ui';
import LoginPage from './pages/LoginPage';
import StudentHome from './pages/StudentHome';
import StudyPage from './pages/StudyPage';
import GamePage from './pages/GamePage';
import ShopPage from './pages/ShopPage';
import AdminClassPage from './pages/admin/AdminClassPage';
import AdminPage from './pages/AdminPage';
import WorksPage from './pages/WorksPage';
import ReviewHintsPage from './pages/ReviewHintsPage';
import MaterialsPage from './pages/MaterialsPage';
import ParentReportPage from './pages/ParentReportPage';
import FeedPage from './pages/FeedPage';
import PortfolioPage from './pages/PortfolioPage';
import PublicPortfolioPage from './pages/PublicPortfolioPage';
import AdminBoardPage from './pages/admin/AdminBoardPage';
import AdminPortfolioPage from './pages/admin/AdminPortfolioPage';
import AdminFeedPage from './pages/admin/AdminFeedPage';
import { store } from './lib/store';
import { AdminSessionExpired } from './components/AdminAuthGate';

function Splash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gradient-to-b from-brand-600 to-brand-800 text-white">
      <div className="animate-floaty text-5xl">🎓</div>
      <p className="text-lg font-bold">라피네 클래스</p>
      <p className="text-sm text-white/70">학습 · 작품 · 리포트를 불러오는 중…</p>
    </div>
  );
}

/** 과목(📚 영어 / 💻 코딩) 전환 상태를 화면 전체에 내려 줍니다 */
function SubjectShell({ children }: { children: JSX.Element }) {
  const { student } = useSession();
  return <SubjectProvider student={student}>{children}</SubjectProvider>;
}

function StudentRoute({ children }: { children: JSX.Element }) {
  const { session, student } = useSession();
  if (session?.role !== 'student') return <Navigate to="/" replace />;
  if (!student) return <Navigate to="/" replace />;
  return children;
}

function AdminRoute({ children }: { children: JSX.Element }) {
  const { session } = useSession();
  const voca = useVocaStore();
  if (session?.role !== 'admin') return <Navigate to="/" replace />;
  // 기기에 원장 역할만 남고 서버 로그인(세션)이 끊긴 경우 — 빈 목록 대신 재로그인 안내
  if (voca.mode === 'supabase' && voca.adminAuth === 'signed-out') return <AdminSessionExpired />;
  return children;
}

function HomeSwitch() {
  const { session, student, clearSession } = useSession();
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const tried = useRef(false);

  const staleStudent = session?.role === 'student' && !student;

  /*
   * 기기에 옛 학생 세션(localStorage)만 남아 그 학생 정보를 찾지 못하는 상태 (2026-12-10)
   *  · 예전에는 학생 홈이 null 을 돌려줘 '빈 화면'만 보이고 로그인 화면으로 돌아가지 못했습니다.
   *  · 서버 학생 토큰이 아직 살아 있으면 그대로 복구하고, 만료됐으면 세션을 정리해 로그인 화면으로 돌려보냅니다.
   */
  useEffect(() => {
    if (!staleStudent) {
      tried.current = false;
      setChecking(false);
      return;
    }
    if (tried.current) return;
    tried.current = true;
    setChecking(true);
    let alive = true;
    void store.reloadStudentBundle().then((result) => {
      if (!alive) return;
      setChecking(false);
      if (result === 'ok') return; // 학생 정보가 채워지면 화면이 자동으로 바뀝니다
      clearSession();
      setNotice(
        result === 'invalid'
          ? '이전에 쓰던 학생 로그인이 끝나서 로그인 화면으로 돌아왔어요. 이름과 PIN을 다시 입력해 주세요.'
          : '이전 학생 정보를 불러오지 못했어요. 잠시 뒤 다시 로그인해 주세요.'
      );
    });
    return () => {
      alive = false;
    };
  }, [staleStudent, clearSession]);

  if (session?.role === 'student') {
    if (student) return <StudentHome />;
    // 복구를 시도하는 짧은 순간 — 빈 화면 대신 안내를 보여 줍니다
    return checking ? <Splash /> : <LoginPage notice={notice} />;
  }
  if (session?.role === 'admin') return <Navigate to="/admin" replace />;
  return <LoginPage notice={notice} />;
}

/** 학부모 공유용 포트폴리오 — 로그인 없이 토큰으로만 엽니다 */
function PublicPortfolioRoute() {
  const { token } = useParams<{ token: string }>();
  return <PublicPortfolioPage token={token} />;
}

/** GitHub Pages 처럼 하위 경로에 배포될 때 라우터 기준 경로 (dev/루트 배포는 '/') */
const ROUTER_BASENAME = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') || '/';

export default function App() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    // 서버 응답이 늦어도 로딩 화면에 갇히지 않도록 8초 뒤에는 화면을 엽니다
    const timer = window.setTimeout(() => {
      if (alive) setReady(true);
    }, 8000);
    store.ready
      .then(() => {
        if (alive) setReady(true);
      })
      .catch((err) => {
        // 초기화가 실패해도 화면은 열어 줍니다 (로그인 화면에서 다시 시도 가능)
        console.warn('[voca] 초기화 실패', err);
        if (alive) setReady(true);
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  if (!ready) return <Splash />;

  return (
    <ToastProvider>
      <SessionProvider>
        <SubjectShell>
          <BrowserRouter basename={ROUTER_BASENAME}>
          <Routes>
            <Route path="/" element={<HomeSwitch />} />
            <Route
              path="/study"
              element={
                <StudentRoute>
                  <StudyPage />
                </StudentRoute>
              }
            />
            <Route
              path="/game"
              element={
                <StudentRoute>
                  <GamePage />
                </StudentRoute>
              }
            />
            <Route
              path="/shop"
              element={
                <StudentRoute>
                  <ShopPage />
                </StudentRoute>
              }
            />
            <Route
              path="/materials"
              element={
                <StudentRoute>
                  <MaterialsPage />
                </StudentRoute>
              }
            />
            <Route
              path="/works"
              element={
                <StudentRoute>
                  <WorksPage />
                </StudentRoute>
              }
            />
            <Route
              path="/portfolio"
              element={
                <StudentRoute>
                  <PortfolioPage />
                </StudentRoute>
              }
            />
            <Route
              path="/feed"
              element={
                <StudentRoute>
                  <FeedPage />
                </StudentRoute>
              }
            />
            <Route
              path="/hints"
              element={
                <StudentRoute>
                  <ReviewHintsPage />
                </StudentRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <AdminRoute>
                  <AdminClassPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/tools"
              element={
                <AdminRoute>
                  <AdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/board"
              element={
                <AdminRoute>
                  <AdminBoardPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/portfolio"
              element={
                <AdminRoute>
                  <AdminPortfolioPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/feed"
              element={
                <AdminRoute>
                  <AdminFeedPage />
                </AdminRoute>
              }
            />
            <Route path="/r/:token" element={<ParentReportPage />} />
            <Route path="/p/:token" element={<PublicPortfolioRoute />} />
            <Route path="/portfolio/:token" element={<PublicPortfolioRoute />} />
            <Route path="/report/:token" element={<ParentReportPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </BrowserRouter>
        </SubjectShell>
      </SessionProvider>
    </ToastProvider>
  );
}
