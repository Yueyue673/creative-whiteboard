const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

async function run() {
  const root = path.resolve(__dirname, '..');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'story-cancel-'));
  const port = await require('./browser-port.cjs')();
  const base = 'http://127.0.0.1:' + port;
  const api = base + '/api/boards/story-cancel';
  const server = spawn(process.env.PYTHON || 'python', ['server.py'], {
    cwd: root, windowsHide: true,
    env: { ...process.env, CREATIVE_BOARD_DATA_DIR: temp, CREATIVE_BOARD_PORT: String(port) }
  });
  let browser;
  try {
    for (let i = 0; ; i++) {
      try { if ((await fetch(base + '/api/health')).ok) break; } catch {}
      assert(i < 80, 'isolated test server started');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const sample = JSON.parse(await fs.readFile(path.join(root, 'examples/window-story-study.json'), 'utf8'));
    sample.nodes.find(n => n.id === 'story-open').title = '开头';
    sample.nodes.find(n => n.id === 'story-middle').title = '展开';
    sample.edges.push({ id: 'recall', from: 'story-light', to: 'story-end', label: '末尾回扣' });
    assert.equal((await fetch(api, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': 'new' }, body: JSON.stringify(sample)
    })).status, 200);
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.addInitScript(() => {
      if (window === top) window.reopenRecord = Object.keys(sessionStorage)
        .filter(key => key.startsWith('creative-board-refresh-redo:')).map(key => sessionStorage.getItem(key));
    });
    const waitForBoard = async activePage => {
      await activePage.waitForFunction(() => pane(current())?.state()?.boardId === 'story-cancel' && !pane(current()).state().loading);
      return (await activePage.locator('iframe:visible').elementHandle()).contentFrame();
    };
    await page.goto(base + '/?board=story-cancel');
    let frame = await waitForBoard(page);
    const part = id => frame.locator('#nodes > [data-id="' + id + '"] h3');
    const heading = async id => {
      const box = await part(id).boundingBox();
      return [box.x + box.width * .4, box.y + box.height / 2];
    };
    const writePart = async text => {
      await part('story-middle').dblclick();
      await frame.locator('#partBody').fill(text);
      await frame.locator('#dialogActions').getByRole('button', { name: '保存', exact: true }).click();
    };
    await frame.locator('#fit').click();
    await writePart('风穿过楼梯。');
    await writePart('在结尾听见同一阵风。');
    const start = await heading('story-light'), end = await heading('story-end');
    await page.mouse.move(...start);
    await frame.locator('#canvas').focus();
    await page.keyboard.press('Control+z');
    const expected = await frame.evaluate(() => {
      if (!dirty || future.length !== 1) throw Error('expected one undone edit, pending autosave');
      return { nodes: clone(board.nodes), edges: clone(board.edges), historyCount: history.length };
    });
    assert.equal(expected.nodes.find(n => n.id === 'story-middle').body, '风穿过楼梯。');
    await page.mouse.down();
    await page.mouse.move(...end, { steps: 12 });
    assert.equal(await frame.evaluate(() => gesture?.drop?.intent), 'order');
    await frame.waitForFunction(() => !dirty && !savePromise);
    const saved = await (await fetch(api)).json();
    assert.deepEqual(saved.nodes, expected.nodes, 'autosave includes the edit and no preview coordinates/order/ownership');
    assert.deepEqual(saved.edges, expected.edges);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    const cancelled = await frame.evaluate(() => ({
      nodes: clone(board.nodes), edges: clone(board.edges), historyCount: history.length
    }));
    assert.deepEqual(cancelled, expected, 'cancellation did not consume an undo checkpoint');
    assert.equal(await frame.evaluate(() => future.length), 1);
    // Interrupt an actual mouse drag by revoking capture, as a browser or OS may do.
    await page.mouse.move(...await heading('story-light'));
    await page.mouse.down();
    await page.mouse.move(...await heading('story-end'), { steps: 12 });
    await frame.evaluate(() => canvas.releasePointerCapture(gesture.pointerId));
    await page.mouse.move(end[0] + 2, end[1] + 1);
    await page.mouse.up();
    assert.deepEqual(await frame.evaluate(() => [!!gesture, future.length, history.length]), [false, 1, expected.historyCount]);
    assert.deepEqual(await frame.evaluate(() => clone(board.nodes)), expected.nodes);
    await page.reload();
    frame = await waitForBoard(page);
    assert.deepEqual(await frame.evaluate(() => clone({nodes: board.nodes, edges: board.edges})), {
      nodes: expected.nodes, edges: expected.edges
    }, 'reopening preserves saved geometry, identity and endpoints');
    assert.equal(await frame.evaluate(() => future.length), 1, 'refresh retained the pre-drag redo');
    const records = await page.evaluate(() => window.reopenRecord);
    assert.equal(records.length, 1);
    assert(!records[0].includes('data:image') && !records[0].includes(JSON.stringify(sample.nodes.find(n => n.id === 'story-end').title)),
      'restoring one edit stores only its changes, without unchanged pictures or other Parts');
    await frame.locator('#canvas').focus();
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await frame.evaluate(() => board.nodes.find(n => n.id === 'story-middle').body), '在结尾听见同一阵风。');
    await page.keyboard.press('Control+z');
    await frame.waitForFunction(() => !dirty && !savePromise);
    const historyBefore = await frame.evaluate(() => history.length);
    await page.mouse.move(...await heading('story-light'));
    await page.mouse.down();
    await page.mouse.move(...await heading('story-end'), { steps: 12 });
    await page.mouse.up();
    await frame.waitForFunction(() => !dirty && !savePromise);
    const moved = await frame.evaluate(() => clone(board.nodes));
    assert.equal(moved.find(n => n.id === 'story-light').storyParent ?? null, null);
    assert.equal(await frame.evaluate(() => history.length), historyBefore + 1);
    await writePart('旁边出现新的构图。');
    await frame.locator('#canvas').focus();
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await frame.waitForFunction(() => !dirty && !savePromise);
    assert.deepEqual(await frame.evaluate(() => clone(board.nodes)), expected.nodes, 'one undo for the text and one for the complete drop');
    await page.reload();
    frame = await waitForBoard(page);
    assert.equal(await frame.evaluate(() => future.length), 2);
    const otherTab = await page.context().newPage();
    await otherTab.goto(base + '/?board=story-cancel');
    const otherFrame = await waitForBoard(otherTab);
    assert.equal(await otherFrame.evaluate(() => future.length), 0, 'a second browser tab has its own redo');
    await otherTab.close();
    await frame.locator('#canvas').focus();
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual(await frame.evaluate(() => clone(board.nodes)), moved, 'first redo restores exact structural placement');
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await frame.evaluate(() => board.nodes.find(n => n.id === 'story-middle').body), '旁边出现新的构图。');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await frame.waitForFunction(() => !dirty && !savePromise);
    const previous = await fetch(api);
    const changed = await previous.json();
    changed.name = '另一位编辑保存的版本';
    assert.equal((await fetch(api, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': previous.headers.get('ETag') },
      body: JSON.stringify(changed)
    })).status, 200);
    await page.reload();
    frame = await waitForBoard(page);
    assert.equal(await frame.evaluate(() => future.length), 0, 'a different saved version cannot reuse prior redo');
    await writePart('另一句编辑');
    await frame.locator('#canvas').focus();
    await page.keyboard.press('Control+z');
    await frame.waitForFunction(() => !dirty && !savePromise);
    await frame.evaluate(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.startsWith('creative-board-refresh-redo:')) {
          setItem.call(this, 'qa-quota-reached', 'yes');
          throw new DOMException('Full', 'QuotaExceededError');
        }
        return setItem.call(this, key, value);
      };
    });
    await page.reload();
    frame = await waitForBoard(page);
    assert.equal(await frame.evaluate(() => sessionStorage.getItem('qa-quota-reached')), 'yes');
    assert.equal(await frame.evaluate(() => future.length), 0);
    assert.deepEqual((await (await fetch(api)).json()).nodes, expected.nodes, 'quota errors never affect the saved document');
    // Deleting an early item shifts the indices of later notes and images.
    // They already belong to the saved board and must not end up in session storage.
    await part('story-open').click();
    await page.keyboard.press('Delete');
    await frame.waitForFunction(() => !dirty && !savePromise);
    const deleted = await frame.evaluate(() => clone({nodes: board.nodes, edges: board.edges}));
    assert(!deleted.nodes.some(n => n.id === 'story-open'));
    await page.keyboard.press('Control+z');
    await frame.waitForFunction(() => !dirty && !savePromise);
    await page.reload();
    frame = await waitForBoard(page);
    const removalRecords = await page.evaluate(() => window.reopenRecord);
    assert.equal(removalRecords.length, 1);
    assert(!removalRecords[0].includes('data:image') && removalRecords[0].length < 6000,
      'unchanged images and other note contents do not get copied when indices shift');
    await frame.locator('#canvas').focus();
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual(await frame.evaluate(() => clone({nodes: board.nodes, edges: board.edges})), deleted);
    console.log('Held Part reorder, pending autosave, Escape, lost capture, one-step drop, two redos after reload, tab/version isolation and quota fallback passed.');
  } finally {
    if (browser) await browser.close();
    if (server.exitCode === null) { server.kill(); await new Promise(resolve => server.once('exit', resolve)); }
    if (path.dirname(await fs.realpath(temp)) === await fs.realpath(os.tmpdir())) await fs.rm(temp, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
