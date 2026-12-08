const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const OpenAI = require('openai');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = process.env.MEOWIS_DB_PATH || path.join(DATA_DIR, 'meowis.sqlite');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS organizations (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 city TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('municipality','region')),
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS organization_roles (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(organization_id,name)
);
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT NOT NULL UNIQUE COLLATE NOCASE,
 display_name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('owner','principal','boss','admin','planner','teacher','student','staff')),
 pin_hash TEXT NOT NULL,
 pin_salt TEXT NOT NULL,
 company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
 school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
 class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
 organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
 account_title TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS companies (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 city TEXT NOT NULL,
 organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS schools (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 city TEXT NOT NULL,
 organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS classes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 grade TEXT NOT NULL DEFAULT '',
 UNIQUE(school_id, name)
);
CREATE TABLE IF NOT EXISTS subjects (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 UNIQUE(school_id, name)
);
CREATE TABLE IF NOT EXISTS staff_profiles (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 city TEXT NOT NULL DEFAULT '',
 job_title TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS work_schedules (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 5),
 start_time TEXT NOT NULL,
 end_time TEXT NOT NULL,
 created_at TEXT NOT NULL,
 CHECK(start_time < end_time)
);
CREATE TABLE IF NOT EXISTS lessons (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
 subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
 teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 5),
 start_time TEXT NOT NULL,
 end_time TEXT NOT NULL,
 room TEXT NOT NULL DEFAULT '',
 CHECK(start_time < end_time)
);
CREATE TABLE IF NOT EXISTS school_info (
 school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
 content TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS school_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 created_by INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meal_plans (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 week_start TEXT NOT NULL,
 weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 5),
 description TEXT NOT NULL,
 published INTEGER NOT NULL DEFAULT 1,
 created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(school_id,week_start,weekday)
);
CREATE TABLE IF NOT EXISTS school_appointments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 professional_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
 requested_for TEXT NOT NULL CHECK(requested_for IN ('counselor','school_nurse')),
 visit_at TEXT,
 location TEXT NOT NULL DEFAULT '',
 note TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','scheduled','coming','cancelled')),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS school_appointments_student_idx ON school_appointments(school_id,student_id,status);
CREATE INDEX IF NOT EXISTS school_appointments_staff_idx ON school_appointments(school_id,professional_id,status);
CREATE TABLE IF NOT EXISTS mother_tongue_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 language TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','cancelled')),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(school_id,student_id)
);
CREATE TABLE IF NOT EXISTS counselor_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 starts_at TEXT NOT NULL,
 location TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS counselor_event_rsvps (
 event_id INTEGER NOT NULL REFERENCES counselor_events(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 response TEXT NOT NULL CHECK(response IN ('yes','no')),
 updated_at TEXT NOT NULL,
 PRIMARY KEY(event_id,student_id)
);
CREATE TABLE IF NOT EXISTS school_surveys (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS school_survey_responses (
 survey_id INTEGER NOT NULL REFERENCES school_surveys(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 contact_info TEXT NOT NULL DEFAULT '',
 dietary_info TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL,
 PRIMARY KEY(survey_id,student_id)
);
CREATE TABLE IF NOT EXISTS school_languages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 UNIQUE(school_id,name)
);
CREATE TABLE IF NOT EXISTS school_language_teachers (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 language_id INTEGER NOT NULL REFERENCES school_languages(id) ON DELETE CASCADE,
 PRIMARY KEY(user_id,language_id)
);
CREATE TABLE IF NOT EXISTS development_meetings (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 starts_at TEXT NOT NULL,
 location TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','confirmed','cancelled')),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS school_team_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 body TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS school_team_messages_school_idx ON school_team_messages(school_id,id);
CREATE TABLE IF NOT EXISTS attendance_records (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
 attendance_date TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('present','absent','sick')),
 note TEXT NOT NULL DEFAULT '',
 recorded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 updated_at TEXT NOT NULL,
 UNIQUE(student_id, attendance_date)
);
CREATE INDEX IF NOT EXISTS attendance_school_date_idx ON attendance_records(school_id,attendance_date,class_id);
CREATE TABLE IF NOT EXISTS leave_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 starts_on TEXT NOT NULL,
 ends_on TEXT NOT NULL,
 reason TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','denied','cancelled')),
 reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
 review_note TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leave_requests_school_status_idx ON leave_requests(school_id,status,starts_on);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY,
 csrf_token TEXT NOT NULL,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
 key TEXT PRIMARY KEY,
 failures INTEGER NOT NULL DEFAULT 0,
 window_started INTEGER NOT NULL,
 locked_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (
 key TEXT PRIMARY KEY,
 value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS access_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 full_name TEXT NOT NULL,
 username TEXT NOT NULL,
 account_type TEXT NOT NULL,
 organization_name TEXT NOT NULL DEFAULT '',
 message TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed')),
 created_at TEXT NOT NULL
);
`);

function ensureColumn(table, column, definition) {
 const columns = db.prepare(`PRAGMA table_info(${table})`).all();
 if (!columns.some(item => item.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
ensureColumn('users', 'organization_id', 'INTEGER REFERENCES organizations(id) ON DELETE SET NULL');
ensureColumn('users', 'account_title', "TEXT NOT NULL DEFAULT ''");
ensureColumn('companies', 'organization_id', 'INTEGER REFERENCES organizations(id) ON DELETE SET NULL');
ensureColumn('schools', 'organization_id', 'INTEGER REFERENCES organizations(id) ON DELETE SET NULL');
ensureColumn('classes', 'grade', "TEXT NOT NULL DEFAULT ''");
ensureColumn('access_requests', 'group_size', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('access_requests', 'contact_email', "TEXT NOT NULL DEFAULT ''");
ensureColumn('access_requests', 'contact_other', "TEXT NOT NULL DEFAULT ''");
ensureColumn('access_requests', 'tracking_hash', "TEXT NOT NULL DEFAULT ''");
ensureColumn('access_requests', 'decision', "TEXT NOT NULL DEFAULT 'pending'");
ensureColumn('access_requests', 'response_note', "TEXT NOT NULL DEFAULT ''");
ensureColumn('access_requests', 'reviewed_at', 'TEXT');
ensureColumn('school_messages', 'category', "TEXT NOT NULL DEFAULT 'announcement'");

const ROLE_LABEL = {
 owner: 'Ägare', principal: 'Rektor', boss: 'Chef', admin: 'Administratör',
 planner: 'Planerare', teacher: 'Lärare', student: 'Elev', staff: 'Personal'
};
function displayRole(user){
 if(user.organizationId&&user.accountTitle)return user.accountTitle;
 if(user.role==='staff'&&user.schoolId&&user.jobTitle)return user.jobTitle;
 return ROLE_LABEL[user.role]||'Personal';
}
const WEEKDAYS = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag'];
const SESSION_MS = 12 * 60 * 60 * 1000;
const COOKIE_NAME = 'meowis_sid';
const IS_HTTPS = process.env.NODE_ENV === 'production';
const CAPTCHA_PROVIDER = 'meowkviverify';
const CAPTCHA_ENABLED = true;
const captchaChallenges = new Map();
const captchaIssueWindows = new Map();
const legacySettingsPath = path.join(DATA_DIR, 'settings.json');
try {
 const legacySettings = JSON.parse(fs.readFileSync(legacySettingsPath, 'utf8'));
 if (typeof legacySettings.aiEnabled === 'boolean') db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run('aiEnabled', JSON.stringify(legacySettings.aiEnabled));
} catch {}
const scrypt = (pin, salt) => new Promise((resolve,reject) => crypto.scrypt(String(pin), salt, 64, (err,key) => err ? reject(err) : resolve(key.toString('hex'))));
const scryptSync = (pin, salt) => crypto.scryptSync(String(pin), salt, 64).toString('hex');
function captchaClientIp(req){return String(req.socket.remoteAddress||'unknown').replace(/^::ffff:/,'');}
function issueCaptcha(req){
 const ip=captchaClientIp(req),now=Date.now();const window=captchaIssueWindows.get(ip);
 if(!window||now-window.startedAt>5*60*1000)captchaIssueWindows.set(ip,{startedAt:now,count:1});
 else if(window.count>=12)return null;else window.count++;
 for(const [id,item] of captchaChallenges)if(item.expiresAt<=now)captchaChallenges.delete(id);
 const id=crypto.randomBytes(24).toString('base64url'),answer=Array.from({length:6},()=>String(crypto.randomInt(2,10))).join('');
 captchaChallenges.set(id,{answerHash:crypto.createHash('sha256').update(answer).digest('hex'),answer,ip,expiresAt:now+3*60*1000,attempts:0});
 return {id};
}
function makeTestCaptcha(ip='127.0.0.1',answer='246802') {const id=crypto.randomBytes(24).toString('base64url');captchaChallenges.set(id,{answerHash:crypto.createHash('sha256').update(answer).digest('hex'),answer,ip:String(ip).replace(/^::ffff:/,''),expiresAt:Date.now()+3*60*1000,attempts:0});return{id,answer};}
const captchaSegments={0:'abcdef',1:'bc',2:'abged',3:'abgcd',4:'fgbc',5:'afgcd',6:'afgecd',7:'abc',8:'abcdefg',9:'abfgcd'};
function captchaSvg(answer){const pos={a:[4,0,22,0],b:[26,4,26,22],c:[26,28,26,46],d:[4,50,22,50],e:[0,28,0,46],f:[0,4,0,22],g:[4,25,22,25]};let parts='';for(let i=0;i<answer.length;i++){const x=17+i*45,y=10;for(const seg of captchaSegments[answer[i]]){const [x1,y1,x2,y2]=pos[seg];parts+=`<line x1="${x+x1}" y1="${y+y1}" x2="${x+x2}" y2="${y+y2}"/>`;}}
 const noise=Array.from({length:9},(_,i)=>`<path d="M${crypto.randomInt(0,280)} ${crypto.randomInt(0,62)} Q${crypto.randomInt(30,250)} ${crypto.randomInt(0,62)} ${crypto.randomInt(0,280)} ${crypto.randomInt(0,62)}"/>`).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="70" viewBox="0 0 300 70"><rect width="300" height="70" rx="8" fill="#e9eef8"/><g fill="none" stroke="#314b70" stroke-width="5" stroke-linecap="round" transform="rotate(-2 150 35)">${parts}</g><g fill="none" stroke="#8795ad" stroke-width="1.5" opacity=".8">${noise}</g></svg>`;
}
const tokenDigest = token => crypto.createHash('sha256').update(token).digest('hex');
const nowISO = () => new Date().toISOString();
const getSetting = (key, fallback) => {
 const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
 if (!row) return fallback;
 try { return JSON.parse(row.value); } catch { return fallback; }
};
const setSetting = (key, value) => db.prepare(`INSERT INTO settings(key,value) VALUES(?,?)
 ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(key, JSON.stringify(value));
const DEFAULT_SCHOOL_SUBJECTS=['Bild','Biologi','Engelska','Fysik','Geografi','Gympa','Hem- och konsumentkunskap','Historia','Idrott och hälsa','Kemi','Matematik','Musik','Religionskunskap','Samhällskunskap','Slöjd','Svenska','Svenska som andraspråk','Teknik'];
function seedDefaultSchoolSubjects(schoolId){const insert=db.prepare('INSERT OR IGNORE INTO subjects(school_id,name) VALUES(?,?)');for(const subject of DEFAULT_SCHOOL_SUBJECTS)insert.run(Number(schoolId),subject);}
if(!getSetting('defaultSchoolSubjectsSeeded',false)){
 for(const school of db.prepare('SELECT id FROM schools').all())if(!db.prepare('SELECT id FROM subjects WHERE school_id=? LIMIT 1').get(school.id))seedDefaultSchoolSubjects(school.id);
 setSetting('defaultSchoolSubjectsSeeded',true);
}
if(!getSetting('gympaSubjectSeeded',false)){const addGympa=db.prepare("INSERT OR IGNORE INTO subjects(school_id,name) VALUES(?,'Gympa')");for(const school of db.prepare('SELECT id FROM schools').all())addGympa.run(school.id);setSetting('gympaSubjectSeeded',true);}
const aiEnabled = { value: getSetting('aiEnabled', String(process.env.AI_ENABLED || 'true').toLowerCase() !== 'false') };

const provider = String(process.env.AI_PROVIDER ||
 (process.env.OPENROUTER_API_KEY ? 'openrouter' : process.env.GROQ_API_KEY ? 'groq' : 'openai')).trim().toLowerCase();
const providerConfig = {
 groq: { key: process.env.GROQ_API_KEY, model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b', baseURL: 'https://api.groq.com/openai/v1' },
 openai: { key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL || 'gpt-4.1-mini' },
 openrouter: { key: process.env.OPENROUTER_API_KEY, model: process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini', baseURL: 'https://openrouter.ai/api/v1' }
}[provider];
const aiClient = providerConfig?.key ? new OpenAI({ apiKey: providerConfig.key, ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}) }) : null;

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use('/api', (req,res,next) => { res.setHeader('Cache-Control','no-store'); next(); });
app.use((req, res, next) => {
 res.setHeader('X-Content-Type-Options', 'nosniff');
 res.setHeader('Referrer-Policy', 'same-origin');
 res.setHeader('X-Frame-Options', 'DENY');
 next();
});

function parseCookies(header = '') {
 const out = {};
 for (const piece of header.split(';')) {
  const index = piece.indexOf('=');
  if (index > 0) out[piece.slice(0, index).trim()] = decodeURIComponent(piece.slice(index + 1).trim());
 }
 return out;
}
function safeEqual(a, b) {
 const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
 return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function sessionMiddleware(req, res, next) {
 const token = parseCookies(req.headers.cookie || '')[COOKIE_NAME];
 req.session = null;
 if (token) {
  const row = db.prepare(`SELECT s.token_hash,s.csrf_token,s.expires_at,u.id,u.username,u.display_name,u.role,
   u.company_id,u.school_id,u.class_id,u.organization_id,u.account_title,p.job_title FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN staff_profiles p ON p.user_id=u.id
   WHERE s.token_hash=? AND u.active=1`).get(tokenDigest(token));
  if (row && row.expires_at > Date.now()) {
   req.session = { tokenHash: row.token_hash, csrfToken: row.csrf_token, expiresAt: row.expires_at,
    user: { id: row.id, username: row.username, displayName: row.display_name, role: row.role,accountTitle:row.account_title,jobTitle:row.job_title,
     roleLabel: displayRole({role:row.role,organizationId:row.organization_id,accountTitle:row.account_title,schoolId:row.school_id,jobTitle:row.job_title}), companyId: row.company_id, schoolId: row.school_id, classId: row.class_id, organizationId: row.organization_id } };
  } else if (row) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(row.token_hash);
 }
 next();
}
app.use(sessionMiddleware);

function setSessionCookie(res, token) {
 res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${IS_HTTPS ? '; Secure' : ''}`);
}
function clearSessionCookie(res) {
 res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${IS_HTTPS ? '; Secure' : ''}`);
}
function requireAuth(req, res, next) {
 if (!req.session) return res.status(401).json({ error: 'Logga in för att fortsätta.' });
 next();
}
function requireRoles(...roles) {
 return (req, res, next) => {
  if (!req.session) return res.status(401).json({ error: 'Logga in för att fortsätta.' });
  if (!roles.includes(req.session.user.role) && !(isUnitChief(req.session.user) && roles.includes('principal'))) return res.status(403).json({ error: 'Du saknar behörighet.' });
  next();
 };
}
function requireCsrf(req, res, next) {
 if (!req.session) return res.status(401).json({ error: 'Logga in för att fortsätta.' });
 if (!safeEqual(req.get('x-csrf-token') || '', req.session.csrfToken)) return res.status(403).json({ error: 'Ogiltig CSRF-token.' });
 next();
}
function sameOrigin(req, res, next) {
 const origin = req.get('origin');
 if (origin) {
  try { if (new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'Otillåten webbadress.' }); }
  catch { return res.status(403).json({ error: 'Otillåten webbadress.' }); }
 }
 next();
}
function actor(req) { return req.session.user; }
function isOwner(user) { return user.role === 'owner'; }
function organizationAccount(user) { return Boolean(user.organizationId && (['boss','admin','planner'].includes(user.role)||user.role==='staff'&&Boolean(user.accountTitle))); }
function isUnitChief(user) { return user.role==='admin' && user.organizationId && user.accountTitle==='Enhetschef'; }
function isOrganizationReadOnly(user) { return user.role==='admin'&&user.organizationId&&['IT-HANDLEDARE','Seniorrådgivare'].includes(user.accountTitle); }
function companyScope(user) { return isOwner(user) ? null : user.companyId; }
function schoolScope(user, suppliedId) {
 if (isOwner(user)) return Number(suppliedId || user.schoolId || 0);
 if (organizationAccount(user)) return Number(suppliedId || 0);
 if (!user.schoolId || (suppliedId && Number(suppliedId) !== user.schoolId)) return 0;
 return user.schoolId;
}
function requireCompanyScope(req, res, companyId) {
 const u = actor(req);
 if (isOwner(u)) return true;
 if (!u.companyId || Number(companyId) !== u.companyId) { res.status(403).json({ error: 'Företaget ligger utanför ditt uppdrag.' }); return false; }
 return true;
}
function requireSchoolScope(req, res, schoolId) {
 const u = actor(req);
 if (isOwner(u)) return true;
 if (organizationAccount(u)) {
  const school = db.prepare('SELECT id FROM schools WHERE id=? AND organization_id=?').get(Number(schoolId), u.organizationId);
  if (!school) { res.status(403).json({ error: 'Skolan ligger utanför ditt uppdrag.' }); return false; }
  return true;
 }
 if (!u.schoolId || Number(schoolId) !== u.schoolId) { res.status(403).json({ error: 'Skolan ligger utanför ditt uppdrag.' }); return false; }
 return true;
}
const validPin = pin => typeof pin === 'string' && /^\d{4,12}$/.test(pin);
const clean = value => String(value ?? '').trim();
const requiredText = (value, max = 120) => { const s = clean(value); return s && s.length <= max ? s : null; };
const timeOK = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
async function createUser({ username, displayName, role, pin, companyId = null, schoolId = null, classId = null, organizationId = null, accountTitle = '' }) {
 const user = requiredText(username, 60); const name = requiredText(displayName, 100);
 if (!user || !name || !ROLE_LABEL[role] || !validPin(pin)) throw new Error('Ogiltiga kontouppgifter. PIN-koden ska vara 4–12 siffror.');
 const salt = crypto.randomBytes(16).toString('hex');
 const hash=await scrypt(pin,salt);
 if(role==='owner'&&db.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").get()) throw new Error('Ett ägarkonto finns redan.');
 const result = db.prepare(`INSERT INTO users(username,display_name,role,pin_hash,pin_salt,company_id,school_id,class_id,organization_id,account_title,created_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(user, name, role, hash, salt, companyId, schoolId, classId, organizationId, accountTitle, nowISO());
 return Number(result.lastInsertRowid);
}
function loginFailureKey(req, username) {
 const address = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
 return `${address}|${clean(username).toLowerCase().slice(0, 60)}`;
}

app.get('/api/health', (req, res) => res.json({ ok: true, sqlite: true }));
app.get('/api/security-config', (req,res) => res.json({captchaEnabled:CAPTCHA_ENABLED,captchaProvider:CAPTCHA_PROVIDER,captchaName:'MEOWKVIVERIFY'}));
app.get('/api/meowkvi-verify', (req,res)=>{const challenge=issueCaptcha(req);if(!challenge)return res.status(429).json({error:'För många captcha-bilder. Vänta några minuter.'});res.setHeader('Cache-Control','no-store');res.json({challengeId:challenge.id,imageUrl:`/api/meowkvi-verify/${challenge.id}.svg`,expiresIn:180});});
app.get('/api/meowkvi-verify/:id.svg', (req,res)=>{const id=String(req.params.id||'').replace(/\.svg$/,'');const item=captchaChallenges.get(id);if(!item||item.expiresAt<=Date.now()||item.ip!==captchaClientIp(req))return res.status(404).type('text').send('Captcha expired');res.setHeader('Cache-Control','no-store, no-cache, must-revalidate');res.type('image/svg+xml').send(captchaSvg(item.answer));});
async function validateCaptcha(req, challengeId, answer) {
 const item=captchaChallenges.get(String(challengeId||''));if(!item||item.expiresAt<=Date.now()||item.ip!==captchaClientIp(req))return false;
 item.attempts++;const submitted=crypto.createHash('sha256').update(String(answer||'').trim()).digest('hex');const ok=safeEqual(submitted,item.answerHash);
 if(ok||item.attempts>=5)captchaChallenges.delete(String(challengeId));return ok;
}
app.get('/api/version', requireAuth, (req,res) => res.json({version:'meowis-v2',provider,model:providerConfig?.model||null,keyLoaded:Boolean(aiClient),aiEnabled:aiEnabled.value}));
app.get('/api/setup-status',(req,res)=>{res.json({required:!db.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").get()});});
app.get('/api/organizations', requireAuth, (req,res) => {
 const u=actor(req);
 if (isOwner(u)) return res.json(db.prepare('SELECT * FROM organizations ORDER BY name').all());
 if (organizationAccount(u)) return res.json(db.prepare('SELECT * FROM organizations WHERE id=?').all(u.organizationId));
 res.status(403).json({error:'Du saknar behörighet.'});
});
app.get('/api/organization-role-options', (req,res)=>res.json(db.prepare('SELECT DISTINCT name FROM organization_roles ORDER BY name').all().map(row=>row.name)));
app.get('/api/organization-roles', requireAuth, (req,res)=>{const u=actor(req);if(isOwner(u))return res.json(db.prepare('SELECT r.id,r.organization_id,r.name,o.name organization_name FROM organization_roles r JOIN organizations o ON o.id=r.organization_id ORDER BY o.name,r.name').all());if(isUnitChief(u))return res.json(db.prepare('SELECT r.id,r.organization_id,r.name,o.name organization_name FROM organization_roles r JOIN organizations o ON o.id=r.organization_id WHERE r.organization_id=? ORDER BY r.name').all(u.organizationId));return res.status(403).json({error:'Du saknar behörighet.'});});
app.post('/api/organization-roles', requireRoles('owner'), requireCsrf, (req,res)=>{const organizationId=Number(req.body?.organizationId),name=requiredText(req.body?.name,80);if(!name||!db.prepare('SELECT id FROM organizations WHERE id=?').get(organizationId))return res.status(400).json({error:'Välj kommun/region och ange rollnamn.'});if(['ägare','rektor','elev','lärare','kurator','skolsköterska','enhetschef','administratör'].includes(name.toLocaleLowerCase('sv-SE')))return res.status(400).json({error:'Det namnet är reserverat för en inbyggd roll.'});try{const x=db.prepare('INSERT INTO organization_roles(organization_id,name,created_at) VALUES(?,?,?)').run(organizationId,name,nowISO());res.status(201).json({id:Number(x.lastInsertRowid),name,organizationId});}catch{return res.status(400).json({error:'Den rollen finns redan för kommunen eller regionen.'});}});
app.delete('/api/organization-roles/:id', requireRoles('owner'), requireCsrf, (req,res)=>{const id=Number(req.params.id);const role=db.prepare('SELECT organization_id,name FROM organization_roles WHERE id=?').get(id);if(!role)return res.status(404).json({error:'Rollen hittades inte.'});if(db.prepare('SELECT id FROM users WHERE organization_id=? AND account_title=? LIMIT 1').get(role.organization_id,role.name))return res.status(409).json({error:'Ta först bort konton som använder rollen.'});db.prepare('DELETE FROM organization_roles WHERE id=?').run(id);res.status(204).end();});
app.post('/api/organizations', requireRoles('owner'), requireCsrf, (req,res) => {
 const name=requiredText(req.body?.name); const city=requiredText(req.body?.city); const kind=String(req.body?.kind||'');
 if(!name||!city||!['municipality','region'].includes(kind))return res.status(400).json({error:'Fyll i namn, stad och välj kommun eller region.'});
 const x=db.prepare('INSERT INTO organizations(name,city,kind,created_at) VALUES(?,?,?,?)').run(name,city,kind,nowISO());
 res.status(201).json({id:Number(x.lastInsertRowid),name,city,kind});
});
app.get('/api/organization-accounts', requireAuth, (req,res) => {const u=actor(req);if(!isOwner(u)&&!isUnitChief(u))return res.status(403).json({error:'Du saknar behörighet.'});const rows=isOwner(u)?db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.account_title,u.active,o.name organization_name FROM users u JOIN organizations o ON o.id=u.organization_id WHERE u.role IN ('boss','admin','planner') OR (u.role='staff' AND u.account_title<>'') ORDER BY o.name,u.display_name`).all():db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.account_title,u.active,o.name organization_name FROM users u JOIN organizations o ON o.id=u.organization_id WHERE u.organization_id=? AND (u.role IN ('boss','admin','planner') OR (u.role='staff' AND u.account_title<>'')) ORDER BY o.name,u.display_name`).all(u.organizationId);res.json(rows.map(row=>({...row,roleLabel:row.account_title||ROLE_LABEL[row.role]})));});
app.post('/api/organization-accounts', requireAuth, requireCsrf, async (req,res) => {
 const organizationId=Number(req.body?.organizationId);
 const u=actor(req);if(!isOwner(u)&&(!isUnitChief(u)||u.organizationId!==organizationId))return res.status(403).json({error:'Enhetschefen kan bara skapa konton i sin egen kommun eller region.'});
 if(!db.prepare('SELECT id FROM organizations WHERE id=?').get(organizationId))return res.status(400).json({error:'Registrera kommunen eller regionen först.'});
 const type=String(req.body?.role||'');
 let roleInfo={boss:{role:'boss',accountTitle:'Chef'},unit_chief:{role:'admin',accountTitle:'Enhetschef'},planner:{role:'planner',accountTitle:'Planerare'},admin:{role:'admin',accountTitle:'Administratör'},it_support:{role:'admin',accountTitle:'IT-HANDLEDARE'},senior_advisor:{role:'admin',accountTitle:'Seniorrådgivare'}}[type];
 if(type==='custom'){const custom=db.prepare('SELECT name FROM organization_roles WHERE id=? AND organization_id=?').get(Number(req.body?.customRoleId),organizationId);if(custom)roleInfo={role:'staff',accountTitle:custom.name};}
 if(!roleInfo)return res.status(400).json({error:'Välj Chef, Enhetschef, Planerare, Administratör, IT-HANDLEDARE eller Seniorrådgivare.'});
 try { const id=await createUser({username:req.body?.username,displayName:req.body?.displayName,role:roleInfo.role,pin:String(req.body?.pin||''),organizationId,accountTitle:roleInfo.accountTitle});
  res.status(201).json({id,role:roleInfo.role,roleLabel:roleInfo.accountTitle,organizationId});
 } catch(e) { res.status(400).json({error:e.code==='SQLITE_CONSTRAINT_UNIQUE'?'Användarnamnet används redan.':e.message}); }
});
app.delete('/api/organization-accounts/:id', requireAuth, requireCsrf, (req,res)=>{const u=actor(req),id=Number(req.params.id);if(!isOwner(u)&&!isUnitChief(u))return res.status(403).json({error:'Du saknar behörighet.'});const x=isOwner(u)?db.prepare("DELETE FROM users WHERE id=? AND organization_id IS NOT NULL AND role<>'owner'").run(id):db.prepare("DELETE FROM users WHERE id=? AND organization_id=? AND role<>'owner'").run(id,u.organizationId);if(!x.changes)return res.status(404).json({error:'Organisationskontot hittades inte.'});res.status(204).end();});
app.post('/api/access-requests', sameOrigin, (req,res) => {
 const fullName=requiredText(req.body?.fullName,100), username=requiredText(req.body?.username,60), accountType=requiredText(req.body?.accountType,40), organizationName=requiredText(req.body?.organizationName,160), message=clean(req.body?.message).slice(0,1000),contactEmail=String(req.body?.contactEmail||'').trim(),contactOther=String(req.body?.contactOther||'').trim(),groupSize=Number(req.body?.groupSize),otherLooksLikePhone=/\+?\d[\d\s().-]{6,}\d/.test(contactOther);
 if(!fullName||!username||!organizationName||!['municipality','business','school','staff','student'].includes(accountType)||!Number.isInteger(groupSize)||groupSize<1||groupSize>100000||(!contactEmail&&!contactOther)||contactEmail.length>254||contactOther.length>160||otherLooksLikePhone||contactEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))return res.status(400).json({error:'Fyll i namn, användarnamn, organisation, antal personer och e-post eller annan kontakt. Ange inte telefonnummer.'});
 const save=()=>{const trackingCode=crypto.randomBytes(12).toString('hex').toUpperCase(),trackingHash=crypto.createHash('sha256').update(trackingCode).digest('hex');const result=db.prepare('INSERT INTO access_requests(full_name,username,account_type,organization_name,message,group_size,contact_email,contact_other,tracking_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(fullName,username,accountType,organizationName,message,groupSize,contactEmail,contactOther,trackingHash,nowISO());res.status(201).json({id:Number(result.lastInsertRowid),ok:true,trackingCode});};
 if(CAPTCHA_ENABLED) return validateCaptcha(req,req.body?.captchaChallengeId,req.body?.captchaAnswer).then(ok=>{if(!ok)return res.status(400).json({error:'Captcha-svaret är fel eller har gått ut. Försök igen.'});save();});
 save();
});
app.get('/api/access-requests', requireRoles('owner'), (req,res) => res.json(db.prepare('SELECT id,full_name,username,account_type,organization_name,message,group_size,contact_email,contact_other,status,decision,response_note,created_at,reviewed_at FROM access_requests ORDER BY id DESC').all()));
app.post('/api/access-requests/status', sameOrigin, (req,res)=>{const code=String(req.body?.trackingCode||'').trim().toUpperCase();if(!/^[A-F0-9]{24}$/.test(code))return res.status(400).json({error:'Kontrollera ansökningskoden.'});const hash=crypto.createHash('sha256').update(code).digest('hex');const row=db.prepare('SELECT decision,response_note,created_at,reviewed_at FROM access_requests WHERE tracking_hash=?').get(hash);if(!row)return res.status(404).json({error:'Ingen ansökan hittades med den koden.'});res.setHeader('Cache-Control','no-store');res.json({decision:row.decision,responseNote:row.response_note,createdAt:row.created_at,reviewedAt:row.reviewed_at});});
app.put('/api/access-requests/:id/review', requireRoles('owner'), requireCsrf, (req,res)=>{const id=Number(req.params.id),decision=String(req.body?.decision||''),responseNote=String(req.body?.responseNote||'').trim();if(!['approved','denied'].includes(decision)||responseNote.length>1000)return res.status(400).json({error:'Välj godkänn eller avslå och håll svaret under 1 000 tecken.'});const x=db.prepare("UPDATE access_requests SET decision=?,response_note=?,status='reviewed',reviewed_at=? WHERE id=?").run(decision,responseNote,nowISO(),id);if(!x.changes)return res.status(404).json({error:'Ansökan hittades inte.'});res.json({ok:true});});
app.post('/api/setup-owner',sameOrigin,async(req,res)=>{
 if(db.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").get())return res.status(409).json({error:'Ägarkontot är redan skapat. Logga in i stället.'});
 const username=requiredText(req.body?.username,60);const displayName=requiredText(req.body?.displayName,100);const pin=String(req.body?.pin||'');const pinConfirm=String(req.body?.pinConfirm||'');
 if(!username||!displayName||!validPin(pin)||pin!==pinConfirm)return res.status(400).json({error:'Fyll i namn och användarnamn. PIN-koderna ska matcha och vara 4–12 siffror.'});
 try{
  const id=await createUser({username,displayName,role:'owner',pin});const account=db.prepare('SELECT id,username,display_name,role,company_id,school_id,class_id FROM users WHERE id=?').get(id);
  const token=crypto.randomBytes(32).toString('base64url');const csrfToken=crypto.randomBytes(32).toString('base64url');const expiresAt=Date.now()+SESSION_MS;
  db.prepare('INSERT INTO sessions(token_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?)').run(tokenDigest(token),csrfToken,id,expiresAt,nowISO());setSessionCookie(res,token);res.setHeader('Cache-Control','no-store');
  res.status(201).json({user:{id:account.id,username:account.username,displayName:account.display_name,role:account.role,roleLabel:ROLE_LABEL[account.role],companyId:account.company_id,schoolId:account.school_id,classId:account.class_id},csrfToken});
 }catch(e){res.status(400).json({error:e.code==='SQLITE_CONSTRAINT_UNIQUE'?'Användarnamnet används redan.':e.message});}
});
app.get('/api/me', (req, res) => {
 if (!req.session) return res.json({ authenticated: false });
 res.setHeader('Cache-Control', 'no-store');
 res.json({ authenticated: true, user: req.session.user, csrfToken: req.session.csrfToken });
});
app.post('/api/login', sameOrigin, async (req, res) => {
 if(CAPTCHA_ENABLED && !await validateCaptcha(req,req.body?.captchaChallengeId,req.body?.captchaAnswer))return res.status(400).json({error:'Captcha-svaret är fel eller har gått ut. Försök igen.'});
 const username = clean(req.body?.username); const pin = String(req.body?.pin ?? '');
 const attemptKey = loginFailureKey(req, username); const now = Date.now();
 let attempts = db.prepare('SELECT * FROM login_attempts WHERE key=?').get(attemptKey);
 if (attempts?.locked_until > now) return res.status(429).json({ error: 'För många försök. Vänta 15 minuter.' });
 const user = db.prepare(`SELECT u.*,p.job_title FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE u.username=? COLLATE NOCASE AND u.active=1`).get(username);
 const salt = user?.pin_salt || 'unknown-account-salt';
 const candidate = await scrypt(pin, salt);
 attempts = db.prepare('SELECT * FROM login_attempts WHERE key=?').get(attemptKey);
 if (attempts?.locked_until > Date.now()) return res.status(429).json({ error: 'För många försök. Vänta 15 minuter.' });
 const requestedRole=String(req.body?.role||'');
 const requestedTitle=String(req.body?.accountTitle||'');
 const ok = user && safeEqual(candidate, user.pin_hash) && (!requestedRole || requestedRole===user.role) && (!requestedTitle || requestedTitle===(user.account_title||user.job_title||''));
 if (!ok) {
  const windowStarted = attempts && now - attempts.window_started < 15 * 60 * 1000 ? attempts.window_started : now;
  const failures = (attempts && windowStarted === attempts.window_started ? attempts.failures : 0) + 1;
  const lockedUntil = failures >= 5 ? now + 15 * 60 * 1000 : 0;
  db.prepare(`INSERT INTO login_attempts(key,failures,window_started,locked_until) VALUES(?,?,?,?)
   ON CONFLICT(key) DO UPDATE SET failures=excluded.failures,window_started=excluded.window_started,locked_until=excluded.locked_until`)
   .run(attemptKey, lockedUntil ? 0 : failures, windowStarted, lockedUntil);
  return res.status(401).json({ error: lockedUntil ? 'För många försök. Vänta 15 minuter.' : 'Fel användarnamn eller PIN-kod.' });
 }
 db.prepare('DELETE FROM login_attempts WHERE key=?').run(attemptKey);
 if (req.session) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.session.tokenHash);
 const token = crypto.randomBytes(32).toString('base64url');
 const csrfToken = crypto.randomBytes(32).toString('base64url');
 const expiresAt = now + SESSION_MS;
 db.prepare('INSERT INTO sessions(token_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?)')
  .run(tokenDigest(token), csrfToken, user.id, expiresAt, nowISO());
 setSessionCookie(res, token);
 res.setHeader('Cache-Control', 'no-store');
 res.json({ user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role,
  roleLabel: displayRole({role:user.role,organizationId:user.organization_id,accountTitle:user.account_title,schoolId:user.school_id,jobTitle:user.job_title}),accountTitle:user.account_title,jobTitle:user.job_title, companyId: user.company_id, schoolId: user.school_id, classId: user.class_id, organizationId:user.organization_id }, csrfToken });
});
app.post('/api/logout', requireAuth, requireCsrf, (req, res) => {
 db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.session.tokenHash);
 clearSessionCookie(res); res.status(204).end();
});

app.get('/api/companies', requireAuth, (req, res) => {
 const u = actor(req);
 if (!['owner','boss','admin','planner','staff'].includes(u.role)) return res.status(403).json({ error: 'Du saknar behörighet.' });
 const rows = isOwner(u) ? db.prepare('SELECT * FROM companies ORDER BY name').all()
  : db.prepare('SELECT * FROM companies WHERE id=?').all(u.companyId || -1);
 res.json(rows);
});
app.post('/api/companies', requireRoles('owner'), requireCsrf, (req, res) => {
 const name = requiredText(req.body?.name); const city = requiredText(req.body?.city);
 if (!name || !city) return res.status(400).json({ error: 'Fyll i företagsnamn och stad.' });
 const result = db.prepare('INSERT INTO companies(name,city,created_at) VALUES(?,?,?)').run(name, city, nowISO());
 res.status(201).json({ id: Number(result.lastInsertRowid), name, city });
});
app.get('/api/company-accounts', requireRoles('owner'), (req,res) => {
 res.json(db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.company_id,c.name company_name,u.active,p.job_title,COALESCE(p.job_title,CASE u.role WHEN 'boss' THEN 'Chef' WHEN 'admin' THEN 'Administratör' WHEN 'planner' THEN 'Planerare' ELSE 'Personal' END) roleLabel
  FROM users u LEFT JOIN companies c ON c.id=u.company_id LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE u.role IN ('boss','admin','planner') OR (u.role='staff' AND u.company_id IS NOT NULL AND p.job_title='IT-HANDLEDARE') ORDER BY u.display_name`).all());
});
app.post('/api/company-accounts', requireRoles('owner'), requireCsrf, async (req,res) => {
 const role=String(req.body?.role||''); const companyId=Number(req.body?.companyId);
 if(!['boss','admin','planner','it_support'].includes(role)||!db.prepare('SELECT id,city FROM companies WHERE id=?').get(companyId)) return res.status(400).json({error:'Välj en roll och ett giltigt företag.'});
 try { const company=db.prepare('SELECT city FROM companies WHERE id=?').get(companyId);const id=await createUser({username:req.body?.username,displayName:req.body?.displayName,role:role==='it_support'?'staff':role,pin:String(req.body?.pin||''),companyId});if(role==='it_support')db.prepare('INSERT INTO staff_profiles(user_id,city,job_title) VALUES(?,?,?)').run(id,company.city,'IT-HANDLEDARE');res.status(201).json({id,roleLabel:role==='it_support'?'IT-HANDLEDARE':ROLE_LABEL[role]}); }
 catch(e) { res.status(400).json({error:e.code==='SQLITE_CONSTRAINT_UNIQUE'?'Användarnamnet används redan.':e.message}); }
});
app.delete('/api/company-accounts/:id', requireRoles('owner'), requireCsrf, (req,res) => {
 const id=Number(req.params.id);const r=db.prepare(`DELETE FROM users WHERE id=? AND (role IN ('boss','admin','planner') OR (role='staff' AND id IN (SELECT user_id FROM staff_profiles WHERE job_title='IT-HANDLEDARE')))` ).run(id);
 if(!r.changes)return res.status(404).json({error:'Kontot hittades inte.'});res.status(204).end();
});
app.delete('/api/owner/accounts/:id', requireRoles('owner'), requireCsrf, (req,res)=>{const x=db.prepare("DELETE FROM users WHERE id=? AND role<>'owner'").run(Number(req.params.id));if(!x.changes)return res.status(404).json({error:'Kontot hittades inte eller är ett ägarkonto.'});res.status(204).end();});
app.put('/api/companies/:id', requireRoles('owner'), requireCsrf, (req, res) => {
 const name = requiredText(req.body?.name); const city = requiredText(req.body?.city);
 if (!name || !city) return res.status(400).json({ error: 'Fyll i företagsnamn och stad.' });
 const result = db.prepare('UPDATE companies SET name=?,city=? WHERE id=?').run(name, city, Number(req.params.id));
 if (!result.changes) return res.status(404).json({ error: 'Företaget hittades inte.' }); res.json({ ok: true });
});
app.delete('/api/companies/:id', requireRoles('owner'), requireCsrf, (req, res) => {
 const result = db.prepare('DELETE FROM companies WHERE id=?').run(Number(req.params.id));
 if (!result.changes) return res.status(404).json({ error: 'Företaget hittades inte.' }); res.status(204).end();
});

app.get('/api/staff', requireAuth, (req, res) => {
 const u = actor(req);
 if (u.role === 'staff') {
  return res.json(db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.company_id,u.active,p.city,p.job_title,c.name company_name
   FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id LEFT JOIN companies c ON c.id=u.company_id WHERE u.id=?`).all(u.id));
 }
 if (!['owner','boss','admin','planner'].includes(u.role)) return res.status(403).json({ error: 'Du saknar behörighet.' });
 const rows = isOwner(u) ? db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.company_id,u.active,p.city,p.job_title,c.name company_name
  FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id LEFT JOIN companies c ON c.id=u.company_id WHERE u.role='staff' AND u.company_id IS NOT NULL ORDER BY u.display_name`).all()
  : db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.company_id,u.active,p.city,p.job_title,c.name company_name
   FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id LEFT JOIN companies c ON c.id=u.company_id
   WHERE u.role='staff' AND u.company_id=? ORDER BY u.display_name`).all(u.companyId || -1);
 res.json(rows);
});
app.post('/api/staff', requireRoles('owner','boss','admin','planner'), requireCsrf, async (req, res) => {
 const u = actor(req); const companyId = isOwner(u) ? Number(req.body?.companyId) : u.companyId;
 if (!companyId || !db.prepare('SELECT id FROM companies WHERE id=?').get(companyId)) return res.status(400).json({ error: 'Välj ett giltigt företag.' });
 const displayName = requiredText(req.body?.displayName); const city = requiredText(req.body?.city); const jobTitle = requiredText(req.body?.jobTitle, 100);
 if (!displayName || !city || !jobTitle) return res.status(400).json({ error: 'Fyll i namn, stad och roll.' });
 try {
  const id = await createUser({ username: req.body?.username, displayName, role: 'staff', pin: String(req.body?.pin || ''), companyId });
  db.prepare('INSERT INTO staff_profiles(user_id,city,job_title) VALUES(?,?,?)').run(id, city, jobTitle);
  res.status(201).json({ id, username: clean(req.body.username), displayName, city, jobTitle, companyId });
 } catch (e) { res.status(400).json({ error: e.code === 'SQLITE_CONSTRAINT_UNIQUE' ? 'Användarnamnet används redan.' : e.message }); }
});
app.put('/api/staff/:id', requireRoles('owner','boss','admin'), requireCsrf, (req, res) => {
 const id = Number(req.params.id); const target = db.prepare('SELECT company_id FROM users WHERE id=? AND role=\'staff\'').get(id);
 if (!target) return res.status(404).json({ error: 'Personalen hittades inte.' });
 if (!requireCompanyScope(req,res,target.company_id)) return;
 const name = requiredText(req.body?.displayName); const city = requiredText(req.body?.city); const jobTitle = requiredText(req.body?.jobTitle,100);
 if (!name || !city || !jobTitle) return res.status(400).json({ error: 'Fyll i namn, stad och roll.' });
 db.prepare('UPDATE users SET display_name=? WHERE id=?').run(name,id);
 db.prepare('UPDATE staff_profiles SET city=?,job_title=? WHERE user_id=?').run(city,jobTitle,id);
 res.json({ ok:true });
});
app.delete('/api/staff/:id', requireRoles('owner','boss','admin'), requireCsrf, (req,res) => {
 const id=Number(req.params.id); const target=db.prepare('SELECT company_id FROM users WHERE id=? AND role=\'staff\'').get(id);
 if(!target) return res.status(404).json({error:'Personalen hittades inte.'}); if(!requireCompanyScope(req,res,target.company_id)) return;
 db.prepare('DELETE FROM users WHERE id=?').run(id); res.status(204).end();
});

app.get('/api/work-schedules', requireAuth, (req,res) => {
 const u=actor(req);
 if (!['owner','boss','admin','planner','staff'].includes(u.role)) return res.status(403).json({error:'Du saknar behörighet.'});
 const rows = u.role==='staff'
  ? db.prepare(`SELECT w.*,u.display_name FROM work_schedules w JOIN users u ON u.id=w.user_id WHERE w.user_id=? ORDER BY weekday,start_time`).all(u.id)
  : isOwner(u) ? db.prepare(`SELECT w.*,u.display_name,u.company_id FROM work_schedules w JOIN users u ON u.id=w.user_id ORDER BY weekday,start_time`).all()
  : db.prepare(`SELECT w.*,u.display_name,u.company_id FROM work_schedules w JOIN users u ON u.id=w.user_id WHERE u.company_id=? ORDER BY weekday,start_time`).all(u.companyId||-1);
 res.json(rows.map(r=>({...r,day:WEEKDAYS[r.weekday-1]})));
});
app.post('/api/work-schedules', requireRoles('owner','boss','admin','planner'), requireCsrf, (req,res) => {
 const userId=Number(req.body?.userId); const weekday=Number(req.body?.weekday); const start=String(req.body?.startTime||''); const end=String(req.body?.endTime||'');
 const target=db.prepare('SELECT id,company_id FROM users WHERE id=? AND role=\'staff\' AND active=1').get(userId);
 if(!target) return res.status(400).json({error:'Välj en giltig anställd.'}); if(!requireCompanyScope(req,res,target.company_id)) return;
 if(!Number.isInteger(weekday)||weekday<1||weekday>5||!timeOK(start)||!timeOK(end)||start>=end) return res.status(400).json({error:'Kontrollera veckodag och start- och sluttid.'});
 const result=db.prepare('INSERT INTO work_schedules(user_id,weekday,start_time,end_time,created_at) VALUES(?,?,?,?,?)').run(userId,weekday,start,end,nowISO());
 res.status(201).json({id:Number(result.lastInsertRowid),userId,weekday,startTime:start,endTime:end});
});
app.delete('/api/work-schedules/:id', requireRoles('owner','boss','admin','planner'), requireCsrf, (req,res) => {
 const row=db.prepare(`SELECT w.id,u.company_id FROM work_schedules w JOIN users u ON u.id=w.user_id WHERE w.id=?`).get(Number(req.params.id));
 if(!row) return res.status(404).json({error:'Arbetspasset hittades inte.'}); if(!requireCompanyScope(req,res,row.company_id)) return;
 db.prepare('DELETE FROM work_schedules WHERE id=?').run(row.id); res.status(204).end();
});

app.get('/api/schools', requireAuth, (req,res) => {
 const u=actor(req); if(!['owner','principal','teacher','student','staff','admin'].includes(u.role)) return res.status(403).json({error:'Du saknar behörighet.'});
 if(isOwner(u)) return res.json(db.prepare('SELECT * FROM schools ORDER BY name').all());
 if(organizationAccount(u)) return res.json(db.prepare('SELECT * FROM schools WHERE organization_id=? ORDER BY name').all(u.organizationId));
 if(!u.schoolId) return res.json([]);
 res.json(db.prepare('SELECT * FROM schools WHERE id=?').all(u.schoolId));
});
app.post('/api/schools', requireRoles('owner','admin'), requireCsrf, (req,res) => {
 if(isOrganizationReadOnly(actor(req)))return res.status(403).json({error:'IT-HANDLEDARE har läsbehörighet till skolregistret.'});
 const name=requiredText(req.body?.name); const city=requiredText(req.body?.city);
 if(!name||!city) return res.status(400).json({error:'Fyll i skolans namn och stad.'});
 const u=actor(req); const organizationId=u.role==='admin'?u.organizationId:Number(req.body?.organizationId);
 if(!organizationId||!db.prepare('SELECT id FROM organizations WHERE id=?').get(organizationId))return res.status(400).json({error:'Registrera eller välj en kommun/region innan du lägger till en skola.'});
 const result=db.prepare('INSERT INTO schools(name,city,organization_id,created_at) VALUES(?,?,?,?)').run(name,city,organizationId,nowISO());
 seedDefaultSchoolSubjects(Number(result.lastInsertRowid));
 res.status(201).json({id:Number(result.lastInsertRowid),name,city});
});
app.put('/api/schools/:id/organization', requireRoles('owner'), requireCsrf, (req,res) => {
 const schoolId=Number(req.params.id), organizationId=Number(req.body?.organizationId);
 if(!db.prepare('SELECT id FROM schools WHERE id=?').get(schoolId))return res.status(404).json({error:'Skolan hittades inte.'});
 if(!db.prepare('SELECT id FROM organizations WHERE id=?').get(organizationId))return res.status(400).json({error:'Välj en registrerad kommun eller region.'});
 db.prepare('UPDATE schools SET organization_id=? WHERE id=?').run(organizationId,schoolId);res.json({ok:true});
});
app.delete('/api/schools/:id', requireRoles('owner'), requireCsrf, (req,res)=>{const schoolId=Number(req.params.id);if(!db.prepare('SELECT id FROM schools WHERE id=?').get(schoolId))return res.status(404).json({error:'Skolan hittades inte.'});try{db.exec('BEGIN IMMEDIATE');db.prepare('DELETE FROM users WHERE school_id=?').run(schoolId);db.prepare('DELETE FROM schools WHERE id=?').run(schoolId);db.exec('COMMIT');res.status(204).end();}catch(e){try{db.exec('ROLLBACK');}catch{}res.status(400).json({error:'Skolan kunde inte tas bort.'});}});
app.post('/api/schools/:id/users', requireRoles('owner','principal','admin'), requireCsrf, async (req,res) => {
 if(isOrganizationReadOnly(actor(req)))return res.status(403).json({error:'IT-HANDLEDARE kan inte skapa skolkonton.'});
 const schoolId=Number(req.params.id); if(!requireSchoolScope(req,res,schoolId)) return;
 const schoolRow=db.prepare('SELECT id,organization_id FROM schools WHERE id=?').get(schoolId);
 if(!schoolRow) return res.status(404).json({error:'Skolan hittades inte.'});
 const requestedRole=String(req.body?.role||''); const schoolJobTitle=requestedRole==='counselor'?'Kurator':requestedRole==='school_nurse'?'Skolsköterska':requestedRole==='meal_publisher'?'Matsedelsutgivare':requestedRole==='language_teacher'?'Modersmålslärare':requestedRole==='it_support'?'IT-HANDLEDARE':'';
 const role=schoolJobTitle?'staff':requestedRole;
 if(!['principal','teacher','student','staff'].includes(role)||(role==='staff'&&!schoolJobTitle)) return res.status(400).json({error:'Ogiltig skolroll.'});
 if(role==='principal'&&!schoolRow.organization_id)return res.status(400).json({error:'Koppla skolan till en registrerad kommun eller region först.'});
 if(actor(req).role==='principal' && role==='principal') return res.status(403).json({error:'Endast ägaren eller enhetschefen kan skapa en rektor.'});
 if(actor(req).role==='admin' && !isUnitChief(actor(req)) && role!=='principal') return res.status(403).json({error:'Administratören kan endast skapa rektorskonton.'});
 const classId=req.body?.classId?Number(req.body.classId):null;
 if(role==='student' && !classId) return res.status(400).json({error:'Välj en klass för eleven.'});
 if(role==='student' && !db.prepare('SELECT id FROM classes WHERE id=? AND school_id=?').get(classId,schoolId)) return res.status(400).json({error:'Klassen hör inte till skolan.'});
 const languageId=schoolJobTitle==='Modersmålslärare'?Number(req.body?.languageId):null;
 if(schoolJobTitle==='Modersmålslärare'&&!db.prepare('SELECT id FROM school_languages WHERE id=? AND school_id=?').get(languageId,schoolId))return res.status(400).json({error:'Välj ett språk som skolan erbjuder.'});
 try { const schoolOrg=schoolRow.organization_id||null; const id=await createUser({username:req.body?.username,displayName:req.body?.displayName,role,pin:String(req.body?.pin||''),schoolId,classId,organizationId:role==='principal'?schoolOrg:null});
  if(schoolJobTitle){const city=db.prepare('SELECT city FROM schools WHERE id=?').get(schoolId)?.city||'';db.prepare('INSERT INTO staff_profiles(user_id,city,job_title) VALUES(?,?,?)').run(id,city,schoolJobTitle);}
  if(languageId)db.prepare('INSERT INTO school_language_teachers(user_id,language_id) VALUES(?,?)').run(id,languageId);
  res.status(201).json({id,username:clean(req.body.username),displayName:clean(req.body.displayName),role,roleLabel:schoolJobTitle||ROLE_LABEL[role],schoolId,classId});
 } catch(e) { res.status(400).json({error:e.code==='SQLITE_CONSTRAINT_UNIQUE'?'Användarnamnet används redan.':e.message}); }
});
app.get('/api/schools/:id/users', requireRoles('owner','principal','teacher','admin','staff'), (req,res) => {
 const sid=Number(req.params.id); if(!requireSchoolScope(req,res,sid)) return;
 const role=actor(req).role;
 const rows=role==='teacher'
  ? db.prepare(`SELECT id,username,display_name,role,class_id,active FROM users WHERE school_id=? AND role='student' ORDER BY display_name`).all(sid)
  : role==='staff'&&schoolProfessional(actor(req))
   ? db.prepare(`SELECT id,username,display_name,role,class_id,active FROM users WHERE school_id=? AND role='student' AND active=1 ORDER BY display_name`).all(sid)
  : role==='principal'||isUnitChief(actor(req))
   ? db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.class_id,u.active,p.job_title,(SELECT GROUP_CONCAT(l.name, ', ') FROM school_language_teachers lt JOIN school_languages l ON l.id=lt.language_id WHERE lt.user_id=u.id) language_names FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE u.school_id=? AND u.role IN ('teacher','student','staff') ORDER BY u.role,p.job_title,u.display_name`).all(sid)
   : role==='admin'
    ? db.prepare(`SELECT id,username,display_name,role,class_id,active FROM users WHERE school_id=? AND role='principal' ORDER BY display_name`).all(sid)
   : db.prepare(`SELECT u.id,u.username,u.display_name,u.role,u.class_id,u.active,p.job_title,(SELECT GROUP_CONCAT(l.name, ', ') FROM school_language_teachers lt JOIN school_languages l ON l.id=lt.language_id WHERE lt.user_id=u.id) language_names FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE u.school_id=? AND u.role IN ('principal','teacher','student','staff') ORDER BY u.role,p.job_title,u.display_name`).all(sid);
 res.json(rows.map(x=>({...x,displayName:x.display_name,roleLabel:x.job_title?`${x.job_title}${x.language_names?` · ${x.language_names}`:''}`:ROLE_LABEL[x.role]})));
});
app.put('/api/users/:id/pin', requireRoles('owner','principal'), requireCsrf, async (req,res) => {
 const u=actor(req),id=Number(req.params.id); const target=db.prepare('SELECT u.id,u.role,u.school_id,u.organization_id,s.organization_id school_organization_id FROM users u LEFT JOIN schools s ON s.id=u.school_id WHERE u.id=?').get(id);
 if(!target) return res.status(404).json({error:'Kontot hittades inte.'});
 if(u.role==='principal' && (target.school_id!==u.schoolId || !['teacher','student','staff'].includes(target.role))) return res.status(403).json({error:'Du saknar behörighet för kontot.'});
 if(isUnitChief(u) && (target.role==='owner'||(target.organization_id!==u.organizationId&&target.school_organization_id!==u.organizationId))) return res.status(403).json({error:'Enhetschefen kan bara ändra PIN för konton i sin egen kommun eller region.'});
 if(!validPin(String(req.body?.pin||''))) return res.status(400).json({error:'PIN-koden ska vara 4–12 siffror.'});
 const salt=crypto.randomBytes(16).toString('hex'); const hash=await scrypt(String(req.body.pin),salt); db.prepare('UPDATE users SET pin_hash=?,pin_salt=?,active=1 WHERE id=?').run(hash,salt,id);
 db.prepare('DELETE FROM sessions WHERE user_id=?').run(id); res.json({ok:true});
});
app.delete('/api/schools/:schoolId/users/:userId', requireRoles('owner','principal'), requireCsrf, (req,res) => {
 const sid=schoolIdFor(req,res);if(!sid)return;const id=Number(req.params.userId);const target=db.prepare('SELECT role,school_id FROM users WHERE id=?').get(id);
 const allowed=target&&target.school_id===sid&&(actor(req).role==='owner'?['principal','teacher','student','staff'].includes(target.role):['teacher','student','staff'].includes(target.role));
 if(!allowed)return res.status(404).json({error:'Kontot hittades inte.'});
 db.prepare('DELETE FROM users WHERE id=?').run(id);res.status(204).end();
});

function schoolIdFor(req,res) {
 const sid=schoolScope(actor(req), req.params.schoolId || req.params.id || req.query.schoolId);
 if(!sid) { res.status(403).json({error:'Skolan ligger utanför ditt uppdrag.'}); return null; }
 if(!requireSchoolScope(req,res,sid)) return null;
 return sid;
}
app.get('/api/schools/:schoolId/attendance', requireAuth, (req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),date=String(req.query.date||new Date().toISOString().slice(0,10));
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:'Ogiltigt datum.'});
 if(u.role==='student')return res.json(db.prepare('SELECT attendance_date,status,note,updated_at FROM attendance_records WHERE school_id=? AND student_id=? AND attendance_date=?').all(sid,u.id,date));
 if(!['owner','principal','teacher'].includes(u.role)&&!isUnitChief(u))return res.status(403).json({error:'Du saknar behörighet.'});
 let classSql=`SELECT c.id,c.name,c.grade,u.id student_id,u.display_name student_name FROM classes c JOIN users u ON u.class_id=c.id AND u.school_id=c.school_id AND u.role='student' AND u.active=1 WHERE c.school_id=?`,classArgs=[sid];
 if(u.role==='teacher'){classSql+=' AND EXISTS(SELECT 1 FROM lessons l WHERE l.school_id=c.school_id AND l.class_id=c.id AND l.teacher_id=?)';classArgs.push(u.id);}
 const students=db.prepare(classSql+' ORDER BY c.grade,c.name,u.display_name').all(...classArgs);
 const records=db.prepare('SELECT student_id,status,note,recorded_by,updated_at FROM attendance_records WHERE school_id=? AND attendance_date=?').all(sid,date).filter(r=>u.role!=='teacher'||students.some(s=>s.student_id===r.student_id));
 res.json({date,students,records});
});
app.put('/api/schools/:schoolId/attendance/:studentId', requireRoles('owner','principal','teacher'), requireCsrf,(req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),studentId=Number(req.params.studentId),date=String(req.body?.date||new Date().toISOString().slice(0,10)),status=String(req.body?.status||''),note=String(req.body?.note||'').trim();
 const student=db.prepare("SELECT id,class_id FROM users WHERE id=? AND school_id=? AND role='student' AND active=1").get(studentId,sid);
 if(!student||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!['present','absent'].includes(status)||note.length>500)return res.status(400).json({error:'Kontrollera elev, datum och närvarostatus.'});
 if(u.role==='teacher'&&!db.prepare('SELECT id FROM lessons WHERE school_id=? AND class_id=? AND teacher_id=? LIMIT 1').get(sid,student.class_id,u.id))return res.status(403).json({error:'Du kan bara registrera närvaro i dina undervisningsklasser.'});
 db.prepare(`INSERT INTO attendance_records(school_id,student_id,class_id,attendance_date,status,note,recorded_by,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(student_id,attendance_date) DO UPDATE SET class_id=excluded.class_id,status=excluded.status,note=excluded.note,recorded_by=excluded.recorded_by,updated_at=excluded.updated_at`).run(sid,studentId,student.class_id,date,status,note,u.id,nowISO());res.json({ok:true});
});
app.post('/api/schools/:schoolId/absence', requireRoles('student'), requireCsrf,(req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),date=String(req.body?.date||new Date().toISOString().slice(0,10)),note=String(req.body?.note||'').trim();if(!u.classId||!/^\d{4}-\d{2}-\d{2}$/.test(date)||note.length>500)return res.status(400).json({error:'Kontrollera datum och meddelande.'});
 db.prepare(`INSERT INTO attendance_records(school_id,student_id,class_id,attendance_date,status,note,recorded_by,updated_at) VALUES(?,?,?,?, 'sick',?,?,?) ON CONFLICT(student_id,attendance_date) DO UPDATE SET status='sick',note=excluded.note,recorded_by=excluded.recorded_by,updated_at=excluded.updated_at`).run(sid,u.id,u.classId,date,note,u.id,nowISO());res.status(201).json({ok:true});
});
app.get('/api/schools/:schoolId/leave-requests', requireAuth,(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(u.role==='student')return res.json(db.prepare('SELECT * FROM leave_requests WHERE school_id=? AND student_id=? ORDER BY created_at DESC').all(sid,u.id));if(u.role==='principal'||u.role==='owner'||isUnitChief(u))return res.json(db.prepare(`SELECT r.*,s.display_name student_name,c.name class_name,c.grade class_grade FROM leave_requests r JOIN users s ON s.id=r.student_id LEFT JOIN classes c ON c.id=s.class_id WHERE r.school_id=? ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.starts_on`).all(sid));return res.status(403).json({error:'Du saknar behörighet.'});});
app.post('/api/schools/:schoolId/leave-requests', requireRoles('student'), requireCsrf,(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),starts=String(req.body?.startsOn||''),ends=String(req.body?.endsOn||''),reason=requiredText(req.body?.reason,1000);if(!/^\d{4}-\d{2}-\d{2}$/.test(starts)||!/^\d{4}-\d{2}-\d{2}$/.test(ends)||starts>ends||!reason)return res.status(400).json({error:'Fyll i giltigt datumintervall och anledning.'});const x=db.prepare("INSERT INTO leave_requests(school_id,student_id,starts_on,ends_on,reason,status,created_at,updated_at) VALUES(?,?,?,?,?,'pending',?,?)").run(sid,u.id,starts,ends,reason,nowISO(),nowISO());res.status(201).json({id:Number(x.lastInsertRowid)});});
app.put('/api/schools/:schoolId/leave-requests/:id', requireRoles('principal','owner'), requireCsrf,(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const status=String(req.body?.status||''),note=String(req.body?.reviewNote||'').trim();if(!['approved','denied'].includes(status)||note.length>1000)return res.status(400).json({error:'Ogiltigt beslut.'});const x=db.prepare("UPDATE leave_requests SET status=?,reviewed_by=?,review_note=?,updated_at=? WHERE id=? AND school_id=? AND status='pending'").run(status,actor(req).id,note,nowISO(),Number(req.params.id),sid);if(!x.changes)return res.status(404).json({error:'Ansökan hittades inte eller är redan hanterad.'});res.json({ok:true});});
app.get('/api/schools/:schoolId/languages', requireRoles('owner','principal','teacher','student','staff'), (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;res.json(db.prepare('SELECT id,name FROM school_languages WHERE school_id=? ORDER BY name').all(sid));});
app.post('/api/schools/:schoolId/languages', requireRoles('owner','principal'), requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const name=requiredText(req.body?.name,80);if(!name)return res.status(400).json({error:'Ange ett språk.'});try{const x=db.prepare('INSERT INTO school_languages(school_id,name) VALUES(?,?)').run(sid,name);res.status(201).json({id:Number(x.lastInsertRowid),name});}catch{return res.status(400).json({error:'Språket finns redan på skolan.'});}});
app.delete('/api/schools/:schoolId/languages/:id', requireRoles('owner','principal'), requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const x=db.prepare('DELETE FROM school_languages WHERE id=? AND school_id=?').run(Number(req.params.id),sid);if(!x.changes)return res.status(404).json({error:'Språket hittades inte.'});res.status(204).end();});
function schoolProfessional(user) {
 const profile=user&&user.role==='staff'&&user.schoolId
  ? db.prepare('SELECT job_title FROM staff_profiles WHERE user_id=?').get(user.id)
  : null;
 return profile&&profile.job_title?profile.job_title:null;
}
function schoolTeamAccess(user,sid) {
 return Boolean(user&&(isOwner(user)||user.schoolId===sid&&(['principal','teacher','student'].includes(user.role)||user.role==='staff')));
}
function professionalType(title) { return title==='Kurator'?'counselor':title==='Skolsköterska'?'school_nurse':null; }
app.get('/api/schools/:schoolId/appointments', requireAuth, (req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);const title=schoolProfessional(u);
 if(u.role==='owner'||u.role==='principal'){
  return res.json(db.prepare(`SELECT a.*,s.display_name student_name,c.name class_name,c.grade class_grade,p.display_name professional_name FROM school_appointments a JOIN users s ON s.id=a.student_id LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN users p ON p.id=a.professional_id WHERE a.school_id=? ORDER BY CASE a.status WHEN 'requested' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,a.visit_at,a.id DESC`).all(sid));
 }
 if(u.role==='student') return res.json(db.prepare(`SELECT a.id,a.requested_for,a.visit_at,a.location,a.note,a.status,a.created_at,a.updated_at,p.display_name professional_name FROM school_appointments a LEFT JOIN users p ON p.id=a.professional_id WHERE a.school_id=? AND a.student_id=? ORDER BY a.id DESC`).all(sid,u.id));
 if(title) return res.json(db.prepare(`SELECT a.*,s.display_name student_name,c.name class_name,c.grade class_grade FROM school_appointments a JOIN users s ON s.id=a.student_id LEFT JOIN classes c ON c.id=s.class_id WHERE a.school_id=? AND a.requested_for=? ORDER BY CASE a.status WHEN 'requested' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,a.visit_at,a.id DESC`).all(sid,professionalType(title)));
 return res.status(403).json({error:'Du saknar behörighet.'});
});
app.post('/api/schools/:schoolId/appointments', requireAuth, requireCsrf, (req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);const title=schoolProfessional(u);const data=req.body||{};const note=String(data.note||'').trim();
 if(u.role==='student'){
  const requestedFor=String(data.requestedFor||'');if(!['counselor','school_nurse'].includes(requestedFor))return res.status(400).json({error:'Välj kurator eller skolsköterska.'});
  if(note.length>1000)return res.status(400).json({error:'Meddelandet får vara högst 1 000 tecken.'});
  const x=db.prepare(`INSERT INTO school_appointments(school_id,student_id,requested_for,note,status,created_at,updated_at) VALUES(?,?,?,?,'requested',?,?)`).run(sid,u.id,requestedFor,note,nowISO(),nowISO());return res.status(201).json({id:Number(x.lastInsertRowid),status:'requested'});
 }
 if(!title&&u.role!=='principal'&&u.role!=='owner')return res.status(403).json({error:'Du saknar behörighet.'});
 const studentId=Number(data.studentId),student=db.prepare('SELECT id FROM users WHERE id=? AND school_id=? AND role=\'student\' AND active=1').get(studentId,sid);
 const requestedFor=String(data.requestedFor||professionalType(title)||'');const visitAt=String(data.visitAt||'');const location=String(data.location||'').trim();
 if(!student||!['counselor','school_nurse'].includes(requestedFor)||(title&&professionalType(title)!==requestedFor)||!visitAt||Number.isNaN(Date.parse(visitAt))||!location||location.length>120||note.length>1000)return res.status(400).json({error:'Kontrollera elev, tid, plats och meddelande.'});
 const x=db.prepare(`INSERT INTO school_appointments(school_id,student_id,professional_id,requested_for,visit_at,location,note,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'scheduled',?,?)`).run(sid,studentId,u.id,requestedFor,visitAt,location,note,nowISO(),nowISO());res.status(201).json({id:Number(x.lastInsertRowid),status:'scheduled'});
});
app.put('/api/schools/:schoolId/appointments/:id', requireAuth, requireCsrf, (req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);const title=schoolProfessional(u);const row=db.prepare('SELECT * FROM school_appointments WHERE id=? AND school_id=?').get(Number(req.params.id),sid);if(!row)return res.status(404).json({error:'Besöket hittades inte.'});
 if(u.role==='student'){
  if(row.student_id!==u.id)return res.status(404).json({error:'Besöket hittades inte.'});const status=String(req.body?.status||'');const note=String(req.body?.note??row.note).trim();if(!['coming','cancelled'].includes(status)||note.length>1000)return res.status(400).json({error:'Välj att du kommer eller avanmäler dig.'});db.prepare('UPDATE school_appointments SET status=?,note=?,updated_at=? WHERE id=?').run(status,note,nowISO(),row.id);return res.json({ok:true,status});
 }
 if((!title&&u.role!=='principal'&&u.role!=='owner')||(title&&professionalType(title)!==row.requested_for))return res.status(403).json({error:'Du saknar behörighet.'});
 const visitAt=String(req.body?.visitAt||'');const location=String(req.body?.location||'').trim();const note=String(req.body?.note??row.note).trim();const status=String(req.body?.status||'scheduled');if(!visitAt||Number.isNaN(Date.parse(visitAt))||!location||location.length>120||note.length>1000||!['scheduled','cancelled'].includes(status))return res.status(400).json({error:'Kontrollera tid, plats och status.'});db.prepare('UPDATE school_appointments SET professional_id=?,visit_at=?,location=?,note=?,status=?,updated_at=? WHERE id=?').run(u.id,visitAt,location,note,status,nowISO(),row.id);res.json({ok:true,status});
});
app.get('/api/schools/:schoolId/mother-tongue', requireAuth, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(u.role==='student')return res.json(db.prepare('SELECT id,language,note,status,created_at,updated_at FROM mother_tongue_requests WHERE school_id=? AND student_id=?').all(sid,u.id));if(u.role==='principal'||u.role==='owner'||isUnitChief(u))return res.json(db.prepare(`SELECT r.*,u.display_name student_name,c.name class_name,c.grade class_grade FROM mother_tongue_requests r JOIN users u ON u.id=r.student_id LEFT JOIN classes c ON c.id=u.class_id WHERE r.school_id=? ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.created_at DESC`).all(sid));return res.status(403).json({error:'Du saknar behörighet.'});});
app.post('/api/schools/:schoolId/mother-tongue', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(u.role!=='student')return res.status(403).json({error:'Endast elev/målsman kan skicka en anmälan.'});const languageId=Number(req.body?.languageId),language=db.prepare('SELECT name FROM school_languages WHERE id=? AND school_id=?').get(languageId,sid),note=String(req.body?.note||'').trim();if(!language||note.length>1000)return res.status(400).json({error:'Välj ett språk som skolan erbjuder och kontrollera meddelandet.'});const now=nowISO();db.prepare(`INSERT INTO mother_tongue_requests(school_id,student_id,language,note,status,created_at,updated_at) VALUES(?,?,?,?,'pending',?,?) ON CONFLICT(school_id,student_id) DO UPDATE SET language=excluded.language,note=excluded.note,status='pending',updated_at=excluded.updated_at`).run(sid,u.id,language.name,note,now,now);res.status(201).json({ok:true});});
app.put('/api/schools/:schoolId/mother-tongue/:id', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),id=Number(req.params.id),row=db.prepare('SELECT * FROM mother_tongue_requests WHERE id=? AND school_id=?').get(id,sid);if(!row)return res.status(404).json({error:'Anmälan hittades inte.'});const status=String(req.body?.status||'');if(u.role==='student'&&row.student_id===u.id&&status==='cancelled'){db.prepare('UPDATE mother_tongue_requests SET status=?,updated_at=? WHERE id=?').run(status,nowISO(),id);return res.json({ok:true});}if((u.role==='principal'||u.role==='owner'||isUnitChief(u))&&['approved','cancelled'].includes(status)){db.prepare('UPDATE mother_tongue_requests SET status=?,updated_at=? WHERE id=?').run(status,nowISO(),id);return res.json({ok:true});}return res.status(403).json({error:'Du saknar behörighet.'});});
app.get('/api/schools/:schoolId/counselor-events', requireAuth, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(u.role==='student')return res.json(db.prepare(`SELECT e.*,p.display_name counselor_name,r.response FROM counselor_events e JOIN users p ON p.id=e.created_by LEFT JOIN counselor_event_rsvps r ON r.event_id=e.id AND r.student_id=? WHERE e.school_id=? ORDER BY e.starts_at`).all(u.id,sid));if(u.role==='principal'||u.role==='owner'||schoolProfessional(u)==='Kurator')return res.json(db.prepare(`SELECT e.*,p.display_name counselor_name,(SELECT COUNT(*) FROM counselor_event_rsvps r WHERE r.event_id=e.id AND r.response='yes') attending_count,(SELECT COUNT(*) FROM counselor_event_rsvps r WHERE r.event_id=e.id AND r.response='no') declined_count FROM counselor_events e JOIN users p ON p.id=e.created_by WHERE e.school_id=? ORDER BY e.starts_at`).all(sid));return res.status(403).json({error:'Du saknar behörighet.'});});
app.post('/api/schools/:schoolId/counselor-events', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(schoolProfessional(u)!=='Kurator')return res.status(403).json({error:'Endast kuratorn kan skicka kuratorevent.'});const title=requiredText(req.body?.title,120),description=String(req.body?.description||'').trim(),startsAt=String(req.body?.startsAt||''),location=requiredText(req.body?.location,120);if(!title||!startsAt||Number.isNaN(Date.parse(startsAt))||!location||description.length>2000)return res.status(400).json({error:'Kontrollera rubrik, tid, plats och beskrivning.'});const x=db.prepare('INSERT INTO counselor_events(school_id,created_by,title,description,starts_at,location,created_at) VALUES(?,?,?,?,?,?,?)').run(sid,u.id,title,description,startsAt,location,nowISO());res.status(201).json({id:Number(x.lastInsertRowid)});});
app.put('/api/schools/:schoolId/counselor-events/:id/rsvp', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),eventId=Number(req.params.id),event=db.prepare('SELECT id FROM counselor_events WHERE id=? AND school_id=?').get(eventId,sid),response=String(req.body?.response||'');if(u.role!=='student'||!event||!['yes','no'].includes(response))return res.status(403).json({error:'Du kan inte svara på den här inbjudan.'});db.prepare(`INSERT INTO counselor_event_rsvps(event_id,student_id,response,updated_at) VALUES(?,?,?,?) ON CONFLICT(event_id,student_id) DO UPDATE SET response=excluded.response,updated_at=excluded.updated_at`).run(eventId,u.id,response,nowISO());res.json({ok:true});});
app.get('/api/schools/:schoolId/surveys', requireAuth, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(u.role==='student')return res.json(db.prepare(`SELECT s.id,s.title,s.description,s.created_at,r.contact_info,r.dietary_info,r.updated_at response_updated_at FROM school_surveys s LEFT JOIN school_survey_responses r ON r.survey_id=s.id AND r.student_id=? WHERE s.school_id=? AND s.active=1 ORDER BY s.id DESC`).all(u.id,sid));if(u.role==='principal'||u.role==='owner'||isUnitChief(u))return res.json(db.prepare(`SELECT s.id,s.title,s.description,s.active,s.created_at,COUNT(r.student_id) response_count FROM school_surveys s LEFT JOIN school_survey_responses r ON r.survey_id=s.id WHERE s.school_id=? GROUP BY s.id ORDER BY s.id DESC`).all(sid));return res.status(403).json({error:'Du saknar behörighet.'});});
app.post('/api/schools/:schoolId/surveys', requireRoles('principal'), requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const title=requiredText(req.body?.title,120),description=String(req.body?.description||'').trim();if(!title||description.length>2000)return res.status(400).json({error:'Ange en rubrik och kontrollera beskrivningen.'});const x=db.prepare('INSERT INTO school_surveys(school_id,created_by,title,description,created_at) VALUES(?,?,?,?,?)').run(sid,actor(req).id,title,description,nowISO());res.status(201).json({id:Number(x.lastInsertRowid)});});
app.get('/api/schools/:schoolId/surveys/:id/responses', requireRoles('principal'), (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const surveyId=Number(req.params.id);if(!db.prepare('SELECT id FROM school_surveys WHERE id=? AND school_id=?').get(surveyId,sid))return res.status(404).json({error:'Enkäten hittades inte.'});res.json(db.prepare(`SELECT r.student_id,r.contact_info,r.dietary_info,r.updated_at,u.display_name,c.name class_name,c.grade class_grade FROM school_survey_responses r JOIN users u ON u.id=r.student_id LEFT JOIN classes c ON c.id=u.class_id WHERE r.survey_id=? ORDER BY u.display_name`).all(surveyId));});
app.put('/api/schools/:schoolId/surveys/:id/response', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),surveyId=Number(req.params.id);if(u.role!=='student')return res.status(403).json({error:'Endast elev/målsman kan svara på enkäten.'});if(!db.prepare('SELECT id FROM school_surveys WHERE id=? AND school_id=? AND active=1').get(surveyId,sid))return res.status(404).json({error:'Enkäten är inte tillgänglig.'});const contactInfo=String(req.body?.contactInfo||'').trim(),dietaryInfo=String(req.body?.dietaryInfo||'').trim();if(contactInfo.length>300||dietaryInfo.length>1000)return res.status(400).json({error:'Kontrollera att svaren inte är för långa.'});db.prepare(`INSERT INTO school_survey_responses(survey_id,student_id,contact_info,dietary_info,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(survey_id,student_id) DO UPDATE SET contact_info=excluded.contact_info,dietary_info=excluded.dietary_info,updated_at=excluded.updated_at`).run(surveyId,u.id,contactInfo,dietaryInfo,nowISO());res.json({ok:true});});
app.get('/api/schools/:schoolId/development-meetings', requireAuth, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);let sql=`SELECT m.*,s.display_name student_name,c.name class_name,c.grade class_grade,t.display_name teacher_name FROM development_meetings m JOIN users s ON s.id=m.student_id LEFT JOIN classes c ON c.id=s.class_id JOIN users t ON t.id=m.teacher_id WHERE m.school_id=?`;const args=[sid];if(u.role==='student'){sql+=' AND m.student_id=?';args.push(u.id);}else if(u.role==='teacher'){sql+=' AND m.teacher_id=?';args.push(u.id);}else if(!['owner','principal'].includes(u.role)&&!isUnitChief(u))return res.status(403).json({error:'Du saknar behörighet.'});sql+=' ORDER BY m.starts_at';res.json(db.prepare(sql).all(...args));});
app.post('/api/schools/:schoolId/development-meetings', requireRoles('owner','principal','teacher'), requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),studentId=Number(req.body?.studentId),student=db.prepare("SELECT id,class_id FROM users WHERE id=? AND school_id=? AND role='student' AND active=1").get(studentId,sid),teacherId=u.role==='teacher'?u.id:Number(req.body?.teacherId),teacher=db.prepare("SELECT id FROM users WHERE id=? AND school_id=? AND role='teacher' AND active=1").get(teacherId,sid),startsAt=String(req.body?.startsAt||''),location=requiredText(req.body?.location,120),note=String(req.body?.note||'').trim();if(!student||!teacher||!startsAt||Number.isNaN(Date.parse(startsAt))||!location||note.length>1000)return res.status(400).json({error:'Kontrollera elev, lärare, datum, tid och plats.'});if(u.role==='teacher'&&!db.prepare('SELECT id FROM lessons WHERE school_id=? AND class_id=? AND teacher_id=? LIMIT 1').get(sid,student.class_id,u.id))return res.status(403).json({error:'Du kan bara boka utvecklingssamtal för elever i dina undervisningsklasser.'});const x=db.prepare(`INSERT INTO development_meetings(school_id,student_id,teacher_id,starts_at,location,note,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'scheduled',?,?)`).run(sid,studentId,teacherId,startsAt,location,note,nowISO(),nowISO());res.status(201).json({id:Number(x.lastInsertRowid)});});
app.put('/api/schools/:schoolId/development-meetings/:id', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),id=Number(req.params.id),row=db.prepare('SELECT * FROM development_meetings WHERE id=? AND school_id=?').get(id,sid);if(!row)return res.status(404).json({error:'Mötet hittades inte.'});const status=String(req.body?.status||'');if(u.role==='student'){if(row.student_id!==u.id||!['confirmed','cancelled'].includes(status))return res.status(403).json({error:'Du kan inte ändra det här mötet.'});db.prepare('UPDATE development_meetings SET status=?,updated_at=? WHERE id=?').run(status,nowISO(),id);return res.json({ok:true});}if(!['owner','principal','teacher'].includes(u.role)&&!isUnitChief(u)||(u.role==='teacher'&&row.teacher_id!==u.id))return res.status(403).json({error:'Du saknar behörighet.'});const startsAt=String(req.body?.startsAt||row.starts_at),location=String(req.body?.location||row.location),note=String(req.body?.note??row.note).trim();if(!['scheduled','cancelled'].includes(status)||Number.isNaN(Date.parse(startsAt))||!requiredText(location,120)||note.length>1000)return res.status(400).json({error:'Kontrollera mötestid, plats och status.'});db.prepare('UPDATE development_meetings SET starts_at=?,location=?,note=?,status=?,updated_at=? WHERE id=?').run(startsAt,location,note,status,nowISO(),id);res.json({ok:true});});
function validMonday(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(`${value}T00:00:00Z`);return !Number.isNaN(date.valueOf())&&date.toISOString().slice(0,10)===value&&date.getUTCDay()===1;}
function mayEditMeals(user){return isOwner(user)||user.role==='principal'||isUnitChief(user)||user.role==='staff'&&schoolProfessional(user)==='Matsedelsutgivare';}
app.get('/api/schools/:schoolId/meals', requireRoles('owner','principal','teacher','student','staff'), (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(u.role==='staff'&&u.jobTitle!=='Matsedelsutgivare'&&!schoolProfessional(u))return res.status(403).json({error:'Du saknar behörighet.'});const rows=u.role==='student'?db.prepare('SELECT * FROM meal_plans WHERE school_id=? AND published=1 ORDER BY week_start,weekday').all(sid):db.prepare('SELECT * FROM meal_plans WHERE school_id=? ORDER BY week_start,weekday').all(sid);res.json(rows.map(x=>({...x,day:WEEKDAYS[x.weekday-1]})));});
app.post('/api/schools/:schoolId/meals', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(!mayEditMeals(u))return res.status(403).json({error:'Endast rektor eller matsedelsutgivare kan ändra matsedeln.'});const weekStart=String(req.body?.weekStart||''),weekday=Number(req.body?.weekday),description=String(req.body?.description||'').trim();if(!validMonday(weekStart)||!Number.isInteger(weekday)||weekday<1||weekday>5||!description||description.length>1200)return res.status(400).json({error:'Ange måndagens datum, veckodag och en matsedel på högst 1 200 tecken.'});db.prepare(`INSERT INTO meal_plans(school_id,week_start,weekday,description,published,created_by,updated_at) VALUES(?,?,?,?,1,?,?) ON CONFLICT(school_id,week_start,weekday) DO UPDATE SET description=excluded.description,published=1,created_by=excluded.created_by,updated_at=excluded.updated_at`).run(sid,weekStart,weekday,description,u.id,nowISO());res.status(201).json({ok:true});});
app.delete('/api/schools/:schoolId/meals/:id', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;if(!mayEditMeals(actor(req)))return res.status(403).json({error:'Endast rektor eller matsedelsutgivare kan ändra matsedeln.'});const x=db.prepare('DELETE FROM meal_plans WHERE id=? AND school_id=?').run(Number(req.params.id),sid);if(!x.changes)return res.status(404).json({error:'Maträtten hittades inte.'});res.status(204).end();});
app.get('/api/schools/:schoolId/team', requireAuth, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;if(!schoolTeamAccess(actor(req),sid))return res.status(403).json({error:'Du saknar behörighet.'});res.json(db.prepare(`SELECT m.id,m.body,m.created_at,u.id user_id,u.display_name author FROM school_team_messages m JOIN users u ON u.id=m.user_id WHERE m.school_id=? ORDER BY m.id DESC LIMIT 200`).all(sid).reverse());});
app.post('/api/schools/:schoolId/team', requireAuth, requireCsrf, (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(!schoolTeamAccess(u,sid))return res.status(403).json({error:'Du saknar behörighet.'});const body=String(req.body?.body||'').trim();if(!body||body.length>2000)return res.status(400).json({error:'Skriv ett meddelande på högst 2 000 tecken.'});const x=db.prepare('INSERT INTO school_team_messages(school_id,user_id,body,created_at) VALUES(?,?,?,?)').run(sid,u.id,body,nowISO());res.status(201).json({id:Number(x.lastInsertRowid)});});
app.get('/api/schools/:schoolId/classes', requireRoles('owner','principal','teacher','student','staff','admin'), (req,res)=>{
 const sid=schoolIdFor(req,res); if(!sid)return;
 let rows;
 if(actor(req).role==='student' && actor(req).classId) rows=db.prepare('SELECT * FROM classes WHERE id=? AND school_id=?').all(actor(req).classId,sid);
 else rows=db.prepare('SELECT * FROM classes WHERE school_id=? ORDER BY name').all(sid);
 res.json(rows);
});
app.post('/api/schools/:schoolId/classes', requireRoles('owner','principal','admin'), requireCsrf, (req,res)=>{
 if(isOrganizationReadOnly(actor(req)))return res.status(403).json({error:'IT-HANDLEDARE har endast läsbehörighet till skolregistret.'});
 const sid=schoolIdFor(req,res); if(!sid)return; const name=requiredText(req.body?.name,80); const grade=String(req.body?.grade||'').trim(); if(!name||!/^F$|^[1-9]$/.test(grade))return res.status(400).json({error:'Ange klassnamn och årskurs F eller 1–9.'});
 try {const x=db.prepare('INSERT INTO classes(school_id,name,grade) VALUES(?,?,?)').run(sid,name,grade);res.status(201).json({id:Number(x.lastInsertRowid),school_id:sid,name,grade});}
 catch(e){res.status(400).json({error:'Klassen finns redan eller kunde inte skapas.'});}
});
app.put('/api/schools/:schoolId/classes/:id', requireRoles('owner','principal','admin'), requireCsrf, (req,res)=>{
 if(isOrganizationReadOnly(actor(req)))return res.status(403).json({error:'IT-HANDLEDARE har endast läsbehörighet till skolregistret.'});
 const sid=schoolIdFor(req,res);if(!sid)return;const id=Number(req.params.id),name=requiredText(req.body?.name,80),grade=String(req.body?.grade||'').trim();
 if(!name||!/^F$|^[1-9]$/.test(grade))return res.status(400).json({error:'Ange klassnamn och årskurs F eller 1–9.'});
 try{const result=db.prepare('UPDATE classes SET name=?,grade=? WHERE id=? AND school_id=?').run(name,grade,id,sid);if(!result.changes)return res.status(404).json({error:'Klassen hittades inte.'});res.json({ok:true});}
 catch{return res.status(400).json({error:'Klassen finns redan eller kunde inte ändras.'});}
});
app.delete('/api/schools/:schoolId/classes/:id', requireRoles('owner','principal','admin'), requireCsrf,(req,res)=>{
 if(isOrganizationReadOnly(actor(req)))return res.status(403).json({error:'IT-HANDLEDARE har endast läsbehörighet till skolregistret.'});
 const sid=schoolIdFor(req,res);if(!sid)return;const x=db.prepare('DELETE FROM classes WHERE id=? AND school_id=?').run(Number(req.params.id),sid);if(!x.changes)return res.status(404).json({error:'Klassen hittades inte.'});res.status(204).end();
});
app.get('/api/schools/:schoolId/subjects', requireRoles('owner','principal','teacher','student','staff'), (req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;if(actor(req).role==='staff'&&schoolProfessional(actor(req))!=='Modersmålslärare')return res.status(403).json({error:'Du saknar behörighet.'});res.json(db.prepare('SELECT * FROM subjects WHERE school_id=? ORDER BY name').all(sid));});
app.post('/api/schools/:schoolId/subjects', requireRoles('owner','principal','teacher'), requireCsrf,(req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const name=requiredText(req.body?.name,80);if(!name)return res.status(400).json({error:'Ange ämnets namn.'});
 try{const x=db.prepare('INSERT INTO subjects(school_id,name) VALUES(?,?)').run(sid,name);res.status(201).json({id:Number(x.lastInsertRowid),school_id:sid,name});}catch(e){res.status(400).json({error:'Ämnet finns redan eller kunde inte skapas.'});}
});
app.delete('/api/schools/:schoolId/subjects/:id', requireRoles('owner','principal'), requireCsrf,(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const x=db.prepare('DELETE FROM subjects WHERE id=? AND school_id=?').run(Number(req.params.id),sid);if(!x.changes)return res.status(404).json({error:'Ämnet hittades inte.'});res.status(204).end();});
app.get('/api/schools/:schoolId/lessons', requireRoles('owner','principal','teacher','student','staff'),(req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return; const u=actor(req); let sql=`SELECT l.*,c.name class_name,c.grade class_grade,s.name subject_name,t.display_name teacher_name FROM lessons l JOIN classes c ON c.id=l.class_id JOIN subjects s ON s.id=l.subject_id JOIN users t ON t.id=l.teacher_id WHERE l.school_id=?`;const args=[sid];
 if(u.role==='student'){sql+=' AND l.class_id=?';args.push(u.classId||-1);} else if(u.role==='teacher'||u.role==='staff'&&schoolProfessional(u)==='Modersmålslärare'){sql+=' AND l.teacher_id=?';args.push(u.id);}else if(u.role==='staff')return res.status(403).json({error:'Du saknar behörighet.'});
 sql+=' ORDER BY l.weekday,l.start_time';res.json(db.prepare(sql).all(...args).map(l=>({...l,day:WEEKDAYS[l.weekday-1],className:l.class_name,classGrade:l.class_grade,subjectName:l.subject_name,teacherName:l.teacher_name})));
});
app.post('/api/schools/:schoolId/lessons', requireRoles('owner','principal','teacher','staff'), requireCsrf,(req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req),cls=Number(req.body?.classId),sub=Number(req.body?.subjectId),teacher=Number(req.body?.teacherId),weekday=Number(req.body?.weekday),start=String(req.body?.startTime||''),end=String(req.body?.endTime||'');
 const allowedStaff=u.role==='staff'&&schoolProfessional(u)==='Modersmålslärare';if(u.role==='staff'&&!allowedStaff)return res.status(403).json({error:'Du saknar behörighet.'});
 const valid= db.prepare('SELECT id FROM classes WHERE id=? AND school_id=?').get(cls,sid)&&db.prepare('SELECT id FROM subjects WHERE id=? AND school_id=?').get(sub,sid)&&db.prepare("SELECT id FROM users WHERE id=? AND school_id=? AND active=1 AND (role='teacher' OR role='staff' AND id IN (SELECT user_id FROM staff_profiles WHERE job_title='Modersmålslärare'))").get(teacher,sid);
 if((actor(req).role==='teacher'||allowedStaff) && teacher!==actor(req).id) return res.status(403).json({error:'Lärare kan endast skapa egna lektioner.'});
 if(!valid||!Number.isInteger(weekday)||weekday<1||weekday>5||!timeOK(start)||!timeOK(end)||start>=end)return res.status(400).json({error:'Kontrollera klass, ämne, lärare, veckodag och tider.'});
 const room=requiredText(req.body?.room||'',40)||'';const x=db.prepare('INSERT INTO lessons(school_id,class_id,subject_id,teacher_id,weekday,start_time,end_time,room) VALUES(?,?,?,?,?,?,?,?)').run(sid,cls,sub,teacher,weekday,start,end,room);res.status(201).json({id:Number(x.lastInsertRowid)});
});
app.delete('/api/schools/:schoolId/lessons/:id', requireRoles('owner','principal','teacher','staff'), requireCsrf,(req,res)=>{
 const sid=schoolIdFor(req,res);if(!sid)return;const u=actor(req);if(u.role==='staff'&&schoolProfessional(u)!=='Modersmålslärare')return res.status(403).json({error:'Du saknar behörighet.'});let sql='DELETE FROM lessons WHERE id=? AND school_id=?';const args=[Number(req.params.id),sid];if(u.role==='teacher'||u.role==='staff'){sql+=' AND teacher_id=?';args.push(u.id);}const x=db.prepare(sql).run(...args);if(!x.changes)return res.status(404).json({error:'Lektionen hittades inte.'});res.status(204).end();
});
app.get('/api/schools/:schoolId/info', requireRoles('owner','principal','teacher','student'),(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const row=db.prepare('SELECT content,updated_at FROM school_info WHERE school_id=?').get(sid);res.json(row||{content:'',updated_at:null});});
app.put('/api/schools/:schoolId/info', requireRoles('owner','principal'), requireCsrf,(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const content=String(req.body?.content||'').trim();if(content.length>12000)return res.status(400).json({error:'Texten är för lång.'});db.prepare(`INSERT INTO school_info(school_id,content,updated_at) VALUES(?,?,?) ON CONFLICT(school_id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at`).run(sid,content,nowISO());res.json({ok:true});});
app.get('/api/schools/:schoolId/messages', requireRoles('owner','principal','teacher','student'),(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;res.json(db.prepare(`SELECT m.id,m.title,m.body,m.created_at,u.display_name author FROM school_messages m JOIN users u ON u.id=m.created_by WHERE m.school_id=? ORDER BY m.id DESC`).all(sid));});
app.post('/api/schools/:schoolId/messages', requireRoles('owner','principal'), requireCsrf,(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;const title=requiredText(req.body?.title,120),body=requiredText(req.body?.body,4000);if(!title||!body)return res.status(400).json({error:'Fyll i rubrik och meddelande.'});const x=db.prepare('INSERT INTO school_messages(school_id,title,body,created_by,created_at) VALUES(?,?,?,?,?)').run(sid,title,body,actor(req).id,nowISO());res.status(201).json({id:Number(x.lastInsertRowid)});});
app.get('/api/schools/:schoolId/reports', requireRoles('owner','principal'),(req,res)=>{const sid=schoolIdFor(req,res);if(!sid)return;res.json({teachers:db.prepare(`SELECT COUNT(*) n FROM users WHERE school_id=? AND role='teacher' AND active=1`).get(sid).n,students:db.prepare(`SELECT COUNT(*) n FROM users WHERE school_id=? AND role='student' AND active=1`).get(sid).n,classes:db.prepare('SELECT COUNT(*) n FROM classes WHERE school_id=?').get(sid).n,subjects:db.prepare('SELECT COUNT(*) n FROM subjects WHERE school_id=?').get(sid).n,lessons:db.prepare('SELECT COUNT(*) n FROM lessons WHERE school_id=?').get(sid).n});});

app.post('/api/migrate-legacy', requireRoles('owner'), requireCsrf, (req,res) => {
 if(getSetting('legacyLocalDataImported',false)) return res.status(409).json({error:'Den gamla webbläsardatan har redan importerats.'});
 const data=req.body||{};const companies=Array.isArray(data.companies)?data.companies.slice(0,500):[];const staff=Array.isArray(data.staff)?data.staff.slice(0,2000):[];const schedules=Array.isArray(data.schedules)?data.schedules.slice(0,5000):[];
 const oldCompanyIds=[];const staffIds=[];const insertCompany=db.prepare('INSERT INTO companies(name,city,created_at) VALUES(?,?,?)');
 const createProfile=db.prepare('INSERT INTO staff_profiles(user_id,city,job_title) VALUES(?,?,?)');
 const createSchedule=db.prepare('INSERT INTO work_schedules(user_id,weekday,start_time,end_time,created_at) VALUES(?,?,?,?,?)');
 const tx=()=>{
  for(const c of companies){const name=requiredText(c?.name);const city=requiredText(c?.city);if(!name||!city) {oldCompanyIds.push(null);continue;}const r=insertCompany.run(name,city,nowISO());oldCompanyIds.push(Number(r.lastInsertRowid));}
  for(let i=0;i<staff.length;i++){
   const s=staff[i]||{};const display=requiredText(s.name||s.displayName);if(!display){staffIds.push(null);continue;}
   const base=display.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,35)||`personal-${i+1}`;
   let username=`legacy-${base}-${i+1}`;let n=1;while(db.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE').get(username)){username=`legacy-${base}-${i+1}-${n++}`;}
   const salt=crypto.randomBytes(16).toString('hex');const randomPin=crypto.randomBytes(18).toString('hex');
   const oldCompany=companies.findIndex(c=>String(c?.name||'')===String(s.company||''));const companyId=oldCompany>=0?oldCompanyIds[oldCompany]:null;
   const r=db.prepare(`INSERT INTO users(username,display_name,role,pin_hash,pin_salt,company_id,active,created_at) VALUES(?,?,'staff',?,?,?,0,?)`).run(username,display,scryptSync(randomPin,salt),salt,companyId,nowISO());
   const id=Number(r.lastInsertRowid);createProfile.run(id,requiredText(s.city)||'',requiredText(s.role)||'Personal');staffIds.push(id);
  }
  for(const x of schedules){const id=staffIds[Number(x?.employee)];const weekday=typeof x?.day==='number'?x.day+1:WEEKDAYS.indexOf(String(x?.day))+1;const start=String(x?.start||'');const end=String(x?.end||'');if(id&&weekday>=1&&weekday<=5&&timeOK(start)&&timeOK(end)&&start<end)createSchedule.run(id,weekday,start,end,nowISO());}
  setSetting('legacyLocalDataImported',true);
 };
 let migratedSchedules=0;
 try{const before=db.prepare('SELECT COUNT(*) n FROM work_schedules').get().n;db.exec('BEGIN IMMEDIATE');tx();db.exec('COMMIT');migratedSchedules=db.prepare('SELECT COUNT(*) n FROM work_schedules').get().n-before;res.json({companies:oldCompanyIds.filter(Boolean).length,staff:staffIds.filter(Boolean).length,migratedSchedules});}
 catch(e){try{db.exec('ROLLBACK');}catch{}res.status(400).json({error:'Den gamla datan kunde inte importeras.'});}
});

app.get('/api/ai-status', requireAuth,(req,res)=>res.json({enabled:aiEnabled.value}));
app.post('/api/ai-status', requireRoles('owner'), requireCsrf,(req,res)=>{if(typeof req.body?.enabled!=='boolean')return res.status(400).json({error:'Ogiltig förfrågan.'});aiEnabled.value=req.body.enabled;setSetting('aiEnabled',aiEnabled.value);res.json({enabled:aiEnabled.value});});
app.post('/api/chat', requireAuth, requireCsrf, async (req,res)=>{
 if(!aiEnabled.value)return res.json({disabled:true,error:'Meowis AI är avstängd av ägaren.'});
 const question=typeof req.body?.question==='string'?req.body.question.trim():'';if(!question)return res.status(400).json({error:'Frågan saknas.'});if(question.length>4000)return res.status(400).json({error:'Frågan är för lång.'});
 if(!aiClient)return res.status(503).json({error:'AI-tjänsten saknar giltig konfiguration.'});
 try{const completion=await aiClient.chat.completions.create({model:providerConfig.model,messages:[{role:'user',content:question}]});res.json({answer:completion.choices?.[0]?.message?.content||'Inget svar.'});}
 catch(e){const status=e?.status;const providerName=provider[0].toUpperCase()+provider.slice(1);res.status(status===429?429:502).json({error:status===401?`${providerName} avvisade API-konfigurationen.`:status===429?`${providerName} har tillfälligt nått sin användningsgräns.`:'Meowis AI kunde inte svara just nu.'});}
});

app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use(express.static(path.join(__dirname,'public'),{index:false, dotfiles:'deny'}));
app.use((err,req,res,next)=>{console.error('Request error:',err.message);if(res.headersSent)return next(err);res.status(500).json({error:'Ett oväntat serverfel inträffade.'});});

function start(port=PORT) { let server; server=app.listen(port,'0.0.0.0',()=>console.log(`MEOWIS V2 körs på http://localhost:${server.address().port}`)); return server; }
if (require.main === module) start();
module.exports = { app, db, start, hashPin: scrypt, createUser, WEEKDAYS, ROLE_LABEL,...(process.env.NODE_ENV==='test'?{makeTestCaptcha}: {}) };
