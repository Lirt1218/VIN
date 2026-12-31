/**
 * Optional local browser smoke test. Requires recent Chrome and Node.js.
 * Run after npm run build: node tests/browser-smoke.mjs
 * Uses a fresh temporary browser profile and synthetic image data only.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';

const temp = await mkdtemp(path.join(tmpdir(), 'vin-browser-smoke-'));
const downloadDir = path.join(temp, 'downloads');
await mkdir(downloadDir);
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const previewPort = process.env.VIN_TEST_PORT || '8797';
const origin = 'http://127.0.0.1:' + previewPort;
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', previewPort, '--strictPort'], {stdio: 'ignore'});
const browser = spawn(chrome, ['--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + path.join(temp, 'profile'), 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, what, ms = 12000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try { const result = await fn(); if (result) return result; } catch (error) { last = error; }
    await sleep(100);
  }
  throw new Error('Timed out: ' + what + (last ? ' (' + last + ')' : ''));
}
function cdp(socket) {
  const handlers = new Map();
  let id = 0;
  const events = [];
  socket.addEventListener('message', event => {
    const msg = JSON.parse(event.data);
    if (msg.id && handlers.has(msg.id)) {
      const [resolve, reject] = handlers.get(msg.id);
      handlers.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    } else if (msg.method) events.push(msg);
  });
  return {
    events,
    send(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const current = ++id;
        handlers.set(current, [resolve, reject]);
        socket.send(JSON.stringify({ id: current, method, params, ...(sessionId ? {sessionId} : {}) }));
      });
    }
  };
}
let socket;
try {
  await until(async () => (await fetch(origin)).ok, 'Vite preview');
  const debug = await until(() => readFile(path.join(temp, 'profile', 'DevToolsActivePort'), 'utf8'), 'Chrome DevTools', 45000);
  const [port, wsPath] = debug.trim().split('\n');
  socket = new WebSocket('ws://127.0.0.1:' + port + wsPath);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, {once: true});
    socket.addEventListener('error', reject, {once: true});
  });
  const {send, events} = cdp(socket);
  const {targetInfos} = await send('Target.getTargets');
  const targetId = targetInfos.find(t => t.type === 'page').targetId;
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten:true});
  const call = (method, params) => send(method, params, sessionId);
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');
  await send('Browser.setDownloadBehavior', {behavior:'allow', downloadPath:downloadDir, eventsEnabled:true});
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ': ' + result.result.description);
    return result.result.value;
  }
  async function waitEval(expression, description) { return until(() => evaluate(expression), description); }
  async function clickText(text) {
    const point = await evaluate('(() => { const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(' + JSON.stringify(text) + ')); if (!button || button.disabled) throw new Error("Missing or disabled button"); button.scrollIntoView({block:"center"}); const box=button.getBoundingClientRect(); return {x:box.x+box.width/2,y:box.y+box.height/2}; })()');
    await call('Input.dispatchMouseEvent', {...point,type:'mousePressed',button:'left',clickCount:1});
    await call('Input.dispatchMouseEvent', {...point,type:'mouseReleased',button:'left',clickCount:1});

  }
  async function viewport(width,height,mobile=false) {
    await call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile});
    await sleep(150);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'no horizontal viewport overflow');
  }
  async function capture(name) {
    if (!process.env.VIN_SCREENSHOT_DIR) return;
    await mkdir(process.env.VIN_SCREENSHOT_DIR, {recursive:true});
    const {data} = await call('Page.captureScreenshot', {format:'png',captureBeyondViewport:false});
    await writeFile(path.join(process.env.VIN_SCREENSHOT_DIR, name + '.png'), Buffer.from(data,'base64'));
  }
  await viewport(1440,900);
  await call('Page.navigate', {url:origin});
  await waitEval('document.body.innerText.includes("VIN 照片归档工具")','main app');
  await capture('vin-desktop-empty');
  await clickText('载入示例数据');
  await waitEval('document.querySelectorAll("input[placeholder=\'请输入17位 VIN\']").length===3','three demo cards');
  assert.equal(await evaluate('document.body.innerText.includes("校验位不符 (1)")'), true);
  assert.equal(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()'), '#e6c996');
  await capture('vin-desktop');
  await viewport(390,844,true);
  assert.equal(await evaluate('document.querySelectorAll(".card").length'),3);
  await capture('vin-mobile');
  await clickText('校验位不符 (1)');
  await waitEval('document.querySelectorAll(".card").length===1','mobile status filter');
  await clickText('全部 (3)');
  await waitEval('document.querySelectorAll(".card").length===3','mobile clear filter');
  await viewport(1440,900);

  await clickText('修正全部校验位');
  await waitEval('document.body.innerText.includes("校验通过 (3)")', 'batch check-digit correction');
  await clickText('生成汇总归档包');
  const groupedName = await until(async () => (await readdir(downloadDir)).find(name => /^VIN_ARCHIVE_.*\.zip$/.test(name)), 'consolidated ZIP').catch(async error => {
    console.error('Download diagnostic:', await evaluate('document.body.innerText'), events.filter(e => e.method.includes('download') || e.method==='Runtime.exceptionThrown'), await readdir(downloadDir));
    throw error;
  });
  const grouped = await JSZip.loadAsync(await readFile(path.join(downloadDir, groupedName)));
  assert.equal(Object.values(grouped.files).filter(file => !file.dir).length, 3);
  await clickText('导出独立页面');
  await until(async () => (await readdir(downloadDir)).includes('index.html'), 'standalone HTML download');
  const exportedPath = path.join(downloadDir, 'index.html');
  const exported = await until(async () => { const html = await readFile(exportedPath, 'utf8'); return html.includes('VIN_STANDALONE_READY') && html.includes('</html>') ? html : false; }, 'completed standalone HTML file');
  assert.ok(exported.includes('VIN_STANDALONE_READY'));
  assert.ok(!/<script[^>]+src=["']https?:/i.test(exported), 'no external script');
  // Simulate offline by loading the exported file directly, then block remote HTTP(S).
  await call('Network.setBlockedURLs', {urls:['http://*','https://*']});
  await call('Page.navigate', {url:pathToFileURL(exportedPath).href});
  await waitEval('typeof JSZip==="function" && typeof handleFiles==="function" && !!document.querySelector("#fileInput")?.onchange', 'offline standalone ready');
  const maliciousName = 'x"><img src=x onerror="window.injected=1">.png';
  // Correct real PNG header and safe synthetic image are enough for local UI.
  const fileBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
  await evaluate(`(() => {
    const input=document.querySelector('#fileInput');
    const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(fileBase64)}),c=>c.charCodeAt(0))], ${JSON.stringify(maliciousName)}, {type:'image/png'}));
    input.files=dt.files;
    input.dispatchEvent(new Event('change'));
    return true;
  })()`);
  await waitEval('document.querySelectorAll(".vin-input").length===1','standalone upload').catch(async err => { console.error('Upload diagnostic', await evaluate('document.body.innerText'), events.filter(e=>e.method==='Runtime.exceptionThrown')); throw err; });
  assert.equal(await evaluate('document.querySelector(".card-filename").textContent'), maliciousName);
  assert.equal(await evaluate('!!document.querySelector(".card-filename img") || !!window.injected'), false);
  const vin='1M8GDM9AXKP042788';
  await evaluate('document.querySelector(".vin-input").focus(); true');
  await call('Input.insertText', {text:vin});
  assert.equal(await evaluate('document.querySelector(".vin-input").value'), vin);
  assert.equal(await evaluate('document.activeElement===document.querySelector(".vin-input")'), true);
  assert.equal(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()'), '#e6c996');
  await capture('vin-standalone-desktop');
  await viewport(390,844,true);
  await capture('vin-standalone-mobile');
  assert.equal(await evaluate('document.querySelector(".vin-input").value'), vin);
  await viewport(1440,900);

  await evaluate('document.querySelector(".card-actions .btn").click(); true');
  const zipPath = path.join(downloadDir, vin + '.zip');
  await until(async () => (await readdir(downloadDir)).includes(vin + '.zip'), 'offline ZIP download');
  const standaloneZip = await JSZip.loadAsync(await readFile(zipPath));
  assert.ok(standaloneZip.file(vin + '/' + vin + '.png'));
  assert.ok(!events.some(event => event.method === 'Runtime.exceptionThrown'), 'no uncaught browser exceptions');
  console.log('Browser smoke passed: desktop/mobile workbench and filters, main demo/repair/ZIP, offline standalone export/upload/focus, safe filename and actual ZIP.');
} finally {
  socket?.close();
  browser.kill();
  preview.kill();
  await sleep(500);
  await rm(temp, {recursive:true, force:true, maxRetries:3});
}
