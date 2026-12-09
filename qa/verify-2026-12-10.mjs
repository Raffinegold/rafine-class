/**
 * 2026-12-10 수정 검증 스크립트
 *  ① 학생 홈 24주 대표 진도 = 원장님 체크 기준(class_progress) 으로 통일됐는지 (데모 빌드)
 *  ② 학부모 리포트 /r/<token> — 서버 함수가 없을 때 안내 화면
 *  ③ 같은 화면 — 서버 함수가 있을 때(응답 모킹) 리포트 카드 렌더
 *
 * 실행: node qa/verify-2026-12-10.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const OUT = '/workspace/downloads';
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
};

function serve(root, prefix, port) {
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (prefix && !url.startsWith(prefix)) {
      res.writeHead(404).end('not found');
      return;
    }
    if (prefix) url = url.slice(prefix.length - 1);
    if (url.endsWith('/')) url += 'index.html';
    let file = path.join(root, url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

const checks = [];
const check = (name, pass, extra = '') => {
  checks.push({ name, pass, extra });
  console.log(pass ? 'PASS' : 'FAIL', name, extra);
};

const demoServer = await serve(path.resolve('dist-demo'), '', 4301);
const prodServer = await serve(path.resolve('dist'), '/rafine-class/', 4302);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

/* ① 학생 홈 — 수업 진도 통일 (데모 빌드) */
await page.goto('http://127.0.0.1:4301/', { waitUntil: 'networkidle' });
const picker = page.locator('[data-testid="student-stu-seoyeon"]');
if (await picker.count()) {
  await picker.first().click();
  for (const d of ['1', '1', '1', '1']) {
    await page.click(`[data-testid="pin-${d}"]`);
    await page.waitForTimeout(120);
  }
} else {
  await page.fill('input[placeholder="예) 김서연"]', '김서연');
  await page.fill('input[placeholder="••••"]', '1111');
  await page.keyboard.press('Enter');
}
await page.waitForSelector('[data-testid="coding-home"]', { timeout: 20000 });
await page.waitForTimeout(600);

const bodyText = await page.locator('main').innerText();
const focusFooter = (bodyText.match(/수업 진도\s*\d+\/24주/g) ?? []).join(' | ');
check('학생 홈 상단 라벨이 "수업 진도 N/24주"', /수업 진도\s*\d+\/24주/.test(bodyText), focusFooter);
check('옛 "24주 진도 0/24주" 문구 사라짐', !/24주 진도\s*\d+\/24주/.test(bodyText));
const topNums = [...bodyText.matchAll(/수업 진도\s*(\d+)\/24주/g)].map((m) => m[1]);
check('상단·접힌 카드 숫자가 같음', new Set(topNums).size === 1, `values=${topNums.join(',')}`);
await page.screenshot({ path: path.join(OUT, '2026-12-10-class-진도통일-학생홈-390.png'), fullPage: false });

// 접힌 카드 펼쳐 숫자 확인
await page.click('[data-testid="coding-week-collapse"]');
await page.waitForTimeout(400);
const weekText = await page.locator('[data-testid="coding-week-card"]').innerText();
check('접힌 카드도 같은 기준 표기', /수업 진도\s*\d+\/24주/.test(await page.locator('[data-testid="coding-week-collapse"]').innerText()) || /주차/.test(weekText), 'collapse/카드 펼침');

/* ②③ 학부모 리포트 */
const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

// ② 서버 함수가 아직 없을 때 (실제 Supabase 응답 그대로)
await page.goto(`http://127.0.0.1:4302/rafine-class/r/${token}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
const readyScreen = await page.locator('#root').innerText();
check(
  '함수 미적용 시 안내 화면(죽지 않음)',
  /리포트를 여는 준비|링크를 확인해 주세요/.test(readyScreen) && readyScreen.length > 20,
  readyScreen.split('\n').slice(0, 3).join(' / ')
);
await page.screenshot({ path: path.join(OUT, '2026-12-10-parent-report-함수미적용-390.png') });

// ③ 서버 함수 응답을 모킹해서 카드 렌더 확인
const today = new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const monday = new Date(today);
monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
const sample = {
  student: { name: '김서연', grade: 5, level: 3, tosel_level: 'Basic' },
  week: { start: iso(monday), end: iso(new Date(monday.getTime() + 6 * 864e5)), label: '12/8(월) ~ 12/14(일)' },
  stats: {
    words_done: 42,
    answered: 50,
    correct: 44,
    accuracy: 88,
    streak_days: 5,
    active_days: 4,
    day_done: [true, true, false, true, true, false, false],
    focus_words: [
      { word: 'environment', meaning: '환경', miss: 4 },
      { word: 'available', meaning: '이용 가능한', miss: 3 },
      { word: 'dictionary', meaning: '사전', miss: 2 },
    ],
    trend: [
      { label: '11/17(월)', words: 31 },
      { label: '11/24(월)', words: 38 },
      { label: '12/1(월)', words: 35 },
      { label: '12/8(월)', words: 42 },
    ],
  },
  generated_at: new Date().toISOString(),
};

await page.route('**/rest/v1/rpc/parent_report**', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sample) })
);
await page.goto(`http://127.0.0.1:4302/rafine-class/r/${token}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const cardText = await page.locator('#root').innerText();
check('원격 리포트: 이름·숫자 렌더', /김서연/.test(cardText) && /42/.test(cardText) && /88/.test(cardText), cardText.split('\n').slice(0, 4).join(' / '));
check('원격 리포트: 자주 틀린 단어', /environment/.test(cardText));
check('원격 리포트: 라벨 "연속 학습"', /연속 학습/.test(cardText));
check('원격 리포트: 경향/체험 안내 유지', /카톡으로 문의/.test(cardText));
await page.screenshot({ path: path.join(OUT, '2026-12-10-parent-report-원격조회-390.png'), fullPage: true });

// 존재하지 않는 토큰 → NOT_FOUND 안내
await page.unroute('**/rest/v1/rpc/parent_report**');
await page.route('**/rest/v1/rpc/parent_report**', (route) =>
  route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'NOT_FOUND' }) })
);
await page.goto(`http://127.0.0.1:4302/rafine-class/r/zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const nf = await page.locator('#root').innerText();
check('잘못된 토큰 → 링크 확인 안내', /링크를 확인해 주세요/.test(nf));

check('콘솔 pageerror 없음', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
demoServer.close();
prodServer.close();

const failed = checks.filter((c) => !c.pass);
console.log(`\n${checks.length - failed.length}/${checks.length} passed`);
if (failed.length) process.exitCode = 1;
