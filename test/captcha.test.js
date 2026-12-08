const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meowis-captcha-test-'));
process.env.NODE_ENV = 'test';
process.env.MEOWIS_DB_PATH = path.join(tempDir, 'captcha.sqlite');
const { app, db, start, createUser, makeTestCaptcha } = require('../server');

test('MEOWKVIVERIFY gates login and access requests; application tracking and review work', async t => {
 await createUser({ username: 'captcha-owner', displayName: 'Testägare', role: 'owner', pin: '123456' });
 const server = start(0);
 await new Promise(resolve => server.once('listening', resolve));
 const base = `http://127.0.0.1:${server.address().port}`;
 t.after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
 });
 const send = async (pathname, body, { cookie, csrf, method = 'POST' } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  const response = await fetch(base + pathname, { method, headers, body: JSON.stringify(body) });
  return { response, data: await response.json() };
 };
 const config = await fetch(base + '/api/security-config');
 assert.deepEqual(await config.json(), { captchaEnabled: true, captchaProvider: 'meowkviverify', captchaName: 'MEOWKVIVERIFY' });
 assert.equal((await send('/api/login', { username: 'captcha-owner', pin: '123456', role: 'owner' })).response.status, 400);
 const bad = makeTestCaptcha();
 assert.equal((await send('/api/login', { username: 'captcha-owner', pin: '123456', captchaChallengeId: bad.id, captchaAnswer: '999999' })).response.status, 400);
 const challenge = makeTestCaptcha();
 const login = await send('/api/login', { username: 'captcha-owner', pin: '123456', role: 'owner', captchaChallengeId: challenge.id, captchaAnswer: challenge.answer });
 assert.equal(login.response.status, 200);
 const cookie = login.response.headers.get('set-cookie').split(';')[0];
 assert.match(login.response.headers.get('set-cookie'), /HttpOnly/);
 const request = { fullName: 'Testperson', username: 'testperson', accountType: 'municipality', organizationName: 'Testkommun', groupSize: 24, contactEmail: 'kontakt@example.com', contactOther: '', message: '' };
 assert.equal((await send('/api/access-requests', request)).response.status, 400);
 const requestCaptcha = makeTestCaptcha();
 const created = await send('/api/access-requests', { ...request, captchaChallengeId: requestCaptcha.id, captchaAnswer: requestCaptcha.answer });
 assert.equal(created.response.status, 201);
 assert.match(created.data.trackingCode, /^[A-F0-9]{24}$/);
 const tracking = await send('/api/access-requests/status', { trackingCode: created.data.trackingCode });
 assert.equal(tracking.data.decision, 'pending');
 const approval = await send(`/api/access-requests/${created.data.id}/review`, { decision: 'approved', responseNote: 'Vi kontaktar dig via e-post.' }, { cookie, csrf: login.data.csrfToken, method: 'PUT' });
 assert.equal(approval.response.status, 200);
 const decided = await send('/api/access-requests/status', { trackingCode: created.data.trackingCode });
 assert.equal(decided.data.decision, 'approved');
 assert.equal(decided.data.responseNote, 'Vi kontaktar dig via e-post.');
 assert.equal((await send('/api/access-requests/status', { trackingCode: '000000000000000000000000' })).response.status, 404);
});
