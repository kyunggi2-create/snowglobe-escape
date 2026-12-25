// 방탈출 게임 전체 풀이 테스트. 스노볼 탈출과 Christmas Passport에 모두 쓴다.
// 게임 파일의 GAME 설정을 읽어 단서를 모두 열고 정답을 넣어 끝까지 풀어 본다.
// 문제를 바꾼 게임에도 그대로 쓸 수 있다. 정답에 자물쇠가 열리지 않거나 스크립트 오류가 나면 실패로 끝난다.
//
// 사용법: node playthrough-test.js <게임 html 경로> [캡처 폴더] [화면 배율]
//   캡처 폴더를 주면 휴대폰 크기(390 x 844) 화면을 장면마다 찍어 저장한다.
//   화면 배율은 1(기본) 또는 2. 사람이 볼 캡처는 2가 선명하다.

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const [, , htmlArg, outArg, scaleArg] = process.argv;
if (!htmlArg) {
  console.log('사용법: node playthrough-test.js <게임 html 경로> [캡처 폴더] [화면 배율]');
  process.exit(1);
}
const html = path.resolve(htmlArg);
const out = outArg ? path.resolve(outArg) : null;
const scale = Number(scaleArg) || 1;
if (out) fs.mkdirSync(out, { recursive: true });

const norm = s => String(s ?? '').replace(/\s+/g, '').toUpperCase();

// 자물쇠 종류에 맞게 정답을 눌러 넣는다.
async function enter(page, l) {
  const ans = String([].concat(l.answer)[0]);
  if (l.type === 'dial') {
    const ch = Array.from(l.chars || '0123456789');
    const a = Array.from(norm(ans));
    for (let i = 0; i < a.length; i++) {
      const k = ch.findIndex(c => norm(c) === a[i]);
      if (k < 0) throw new Error(`${l.title}: 다이얼에 없는 글자 ${a[i]}`);
      for (let j = 0; j < k; j++) await page.click(`#lk [data-w="${i}"][data-d="1"]`);
    }
  } else if (l.type === 'keypad' || l.type === 'letters' || l.type === 'code') {
    for (const k of norm(ans)) await page.click(`#lk [data-k="${k}"]`);
  } else if (l.type === 'clock') {
    const toMin = s => { const [h, m] = String(s).split(':').map(Number); return (h % 12) * 60 + m; };
    const steps = (((toMin(ans) - toMin(l.start || '12:00')) % 720) + 720) % 720 / 5;
    for (let j = 0; j < steps; j++) await page.click('#lk [data-c="m"][data-d="5"]');
  } else if (l.type === 'choice') {
    const i = l.options.findIndex(o => norm(o.name) === norm(ans));
    if (i < 0) throw new Error(`${l.title}: 보기 가운데 정답 ${ans}이 없다`);
    await page.click(`#lk [data-o="${i}"]`);
  } else {
    await page.fill('#ans', ans);
  }
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  // 게임에 구글 폼을 연결해 두었어도 시험 기록이 폼에 쌓이지 않게 가로챈다.
  // 게임은 화면을 떠난 뒤에도 끝까지 보내도록 keepalive를 켜 두는데, 그런 요청은 가로챌 수 없어서 시험할 때는 끈다.
  await page.addInitScript(() => {
    const send = window.fetch;
    window.fetch = (url, opt) => send(url, { ...opt, keepalive: false });
  });
  let sent = 0;
  await page.route('https://docs.google.com/**', r => { sent++; return r.fulfill({ status: 200, body: '' }); });
  await page.goto('file://' + html);
  await page.waitForTimeout(800);

  let n = 0;
  const shot = async (name, full) => {
    if (!out) return;
    n++;
    const file = `${String(n).padStart(2, '0')}_${name.replace(/[\\/:*?"<>|]/g, '')}.png`;
    await page.screenshot({ path: path.join(out, file), fullPage: !!full });
  };
  const closeDialog = async () => {
    if (!(await page.isVisible('#ov'))) return;
    const x = page.locator('#box [data-x]').first();
    if (await x.count()) await x.click();
    await page.waitForTimeout(120);
  };

  // 게임 안에서 쓰는 것과 같은 방식으로 단서와 자물쇠의 이름표를 붙인다.
  const game = await page.evaluate(() => GAME);
  const rooms = game.rooms.map(r => ({
    ...r,
    clues: (r.clues || []).map((c, i) => ({ ...c, at: c.at || 'c' + i, id: c.id || r.id + '.' + (c.at || 'c' + i) })),
    locks: (r.locks || []).map((l, i) => ({ ...l, at: l.at || 'l' + i, id: l.id || r.id + '.' + (l.at || 'l' + i) })),
  }));

  await shot('시작 화면', true);
  await page.fill('#who', '테스트');
  await page.click('#f .go');
  await page.waitForTimeout(300);
  // 이 기기에서 처음 시작하면 ‘게임 방법’ 창이 먼저 나온다.
  if (await page.isVisible('#gs')) {
    await shot('게임 방법');
    await page.click('#gs');
    await page.waitForTimeout(300);
  }

  for (const room of rooms) {
    const label = room.short || room.name;
    await closeDialog(); // 장소 소개 창
    await shot(`${label}_장면`, true);
    const solved = new Set();
    const found = new Set();
    const lockOf = k => room.locks.find(l => l.id === k || l.at === k);
    const openable = c => !c.after || solved.has((lockOf(c.after) || {}).id);
    const ready = l => !l.needs || solved.has((lockOf(l.needs) || {}).id);

    while (solved.size < room.locks.length) {
      for (const c of room.clues) {
        if (found.has(c.id) || !openable(c)) continue;
        const hot = page.locator(`#scene [data-hot="${c.at}"] .hit`);
        if (await hot.count()) await hot.click({ force: true });
        else await page.click(`#acts [data-c="${c.id}"]`);
        await page.waitForTimeout(120);
        if (found.size === 0) await shot(`${label}_단서_${c.title}`);
        await closeDialog();
        found.add(c.id);
      }
      const lock = room.locks.find(l => !solved.has(l.id) && ready(l));
      if (!lock) throw new Error(`${label}: 열 수 있는 자물쇠가 없다. needs 설정을 확인할 것`);
      await page.click(`#acts [data-l="${lock.id}"]`);
      await page.waitForTimeout(150);
      if (game.guide && !(await page.locator('#box .how').count())) errors.push(`${label}: ${lock.title}에 ‘푸는 방법’이 없다. guide의 how에 ${lock.at}를 넣을 것`);
      await enter(page, lock);
      await shot(`${label}_${lock.title}_정답 입력`);
      await page.click('#try');
      await page.waitForTimeout(300);
      if (!(await page.isVisible('#box .pop'))) throw new Error(`${label}: ${lock.title} 자물쇠가 정답에 열리지 않았다`);
      if (game.guide && !(await page.locator('#box .why').count())) errors.push(`${label}: ${lock.title}에 ‘해설 보기’가 없다. guide의 why에 ${lock.at}를 넣을 것`);
      await shot(`${label}_${lock.title}_열림`);
      solved.add(lock.id);
      if (solved.size < room.locks.length) await closeDialog();
    }
    const left = room.clues.filter(c => !found.has(c.id));
    if (left.length) console.log(`${label}: 마지막 자물쇠 뒤에 열리는 단서는 확인하지 않음 (${left.map(c => c.title).join(', ')})`);
    await page.click('#nx');
    await page.waitForTimeout(400);
  }

  await shot('탈출 화면', true);
  const stats = await page.evaluate(() => [...document.querySelectorAll('#stats div')].map(d => d.innerText.replace(/\s*\n\s*/, ' ')).join(', '));
  console.log('탈출 화면 기록:', stats);
  if (sent) console.log(`기록 전송: ${sent}줄 (시험이라 폼에는 보내지 않음)`);
  if (game.report && !sent) errors.push('기록이 전송되지 않는다. report에 넣은 값이 구글 폼의 미리 채워진 링크인지 확인할 것');
  await browser.close();
  if (errors.length) {
    console.log('오류:\n' + errors.join('\n'));
    process.exit(1);
  }
  const locks = rooms.reduce((a, r) => a + r.locks.length, 0);
  console.log(`통과: 장소 ${rooms.length}곳, 자물쇠 ${locks}개를 모두 정답으로 열었다.`);
})().catch(e => {
  console.error('실패:', e.message);
  process.exit(1);
});
