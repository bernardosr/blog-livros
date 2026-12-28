'use strict';
// Servidor do blog de livros: serve o site, guarda o conteúdo e protege o backoffice
// com password + 2FA (TOTP). Sem base de dados: tudo em ficheiros em DATA_DIR,
// que no Railway deve ser um volume persistente.

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

let QRCode = null;
try { QRCode = require('qrcode'); } catch (e) { /* QR opcional: mostra-se a chave em texto */ }

const PORT = Number(process.env.PORT) || 3000;
const PERSISTENT = !!(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH);
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'storage');
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const SEED_FILE = path.join(__dirname, 'seed.json');

const ADMIN_USER = (process.env.ADMIN_USER || 'admin').trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.RAILWAY_ENVIRONMENT;
const SITE_NAME = process.env.SITE_NAME || 'Livros';

const SESSION_TTL = 12 * 60 * 60 * 1000;   // 12 h
const PREAUTH_TTL = 5 * 60 * 1000;         // 5 min entre password e código
const MAX_FAILS = 5;                        // tentativas falhadas antes de bloquear
const LOCK_TIME = 15 * 60 * 1000;           // bloqueio de 15 min
const MAX_BACKUPS = 50;

// ───────────────────────── armazenamento ─────────────────────────

let site = null;   // conteúdo publicado
let auth = null;   // { totpSecret, lastCounter, recovery: [sha256] }

function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest(); }
function safeEqual(a, b) { return crypto.timingSafeEqual(sha256(a), sha256(b)); }
function randomId(bytes = 8) { return crypto.randomBytes(bytes).toString('hex'); }

async function writeJson(file, obj) {
  const tmp = file + '.' + randomId(4) + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(obj, null, 2));
  await fsp.rename(tmp, file);
}

async function init() {
  await fsp.mkdir(UPLOAD_DIR, { recursive: true });
  await fsp.mkdir(BACKUP_DIR, { recursive: true });
  try {
    site = JSON.parse(await fsp.readFile(DATA_FILE, 'utf8'));
  } catch (e) {
    site = sanitizeSite(JSON.parse(await fsp.readFile(SEED_FILE, 'utf8')));
    site.version = 1;
    await writeJson(DATA_FILE, site);
    console.log('Conteúdo inicial criado a partir de seed.json');
  }
  try { auth = JSON.parse(await fsp.readFile(AUTH_FILE, 'utf8')); } catch (e) { auth = {}; }
  if (process.env.RESET_2FA === '1' && auth.totpSecret) {
    auth = {};
    await writeJson(AUTH_FILE, auth);
    console.warn('RESET_2FA=1: o 2FA foi apagado. Configura-o no próximo login e remove a variável.');
  }
  if (!PERSISTENT) console.warn('AVISO: sem volume persistente (DATA_DIR). As alterações perdem-se num novo deploy.');
  if (ADMIN_PASSWORD.length < 12) console.warn('AVISO: ADMIN_PASSWORD não definida ou com menos de 12 caracteres. O backoffice fica bloqueado.');
}

// ───────────────────────── validação do conteúdo ─────────────────────────

const ESTADOS = ['lido', 'ler', 'quero', 'parado'];
const CORES = ['azul', 'verde', 'vinho', 'ceu', 'ouro', 'noite', 'papel'];

function str(v, max = 200) {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '';
}
function num(v, min, max) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}
function bool(v) { return v === true; }
function list(v, max) { return Array.isArray(v) ? v.slice(0, max) : []; }
function httpsUrl(v) {
  const s = str(v, 500);
  try { const u = new URL(s); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; }
}
function image(v) {
  const s = str(v, 500);
  if (/^\/uploads\/[a-f0-9]{32}\.(webp|jpg|png)$/.test(s)) return s;
  return httpsUrl(s);
}
function isoDate(v) {
  const s = str(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? s : '';
}
function itemId(v) {
  const s = str(v, 40);
  return /^[a-z0-9]{4,40}$/.test(s) ? s : randomId(6);
}

function int(v, min, max) { const n = num(v, min, max); return n == null ? null : Math.round(n); }
function sanitizeSite(d) {
  d = d && typeof d === 'object' ? d : {};
  const p = d.perfil && typeof d.perfil === 'object' ? d.perfil : {};
  const obj = v => (v && typeof v === 'object' ? v : {});
  return {
    perfil: {
      nome: str(p.nome, 60),
      sobre: str(p.sobre, 80),
      titulo: str(p.titulo, 120),
      bio: str(p.bio, 1000),
      tags: list(p.tags, 12).map(t => str(t, 30)).filter(Boolean),
      meta: int(p.meta, 0, 999) || 0,
      instagram: httpsUrl(p.instagram),
    },
    livros: list(d.livros, 5000).map(obj).map(b => ({
      id: itemId(b.id),
      titulo: str(b.titulo, 200),
      autor: str(b.autor, 140),
      genero: str(b.genero, 60),
      estado: ESTADOS.includes(b.estado) ? b.estado : 'quero',
      paginas: int(b.paginas, 1, 20000),
      pagina: int(b.pagina, 0, 20000),
      fim: b.estado === 'lido' ? isoDate(b.fim) : '',
      nota: num(b.nota, 0, 10),
      ano: int(b.ano, -3000, 2200),
      cor: CORES.includes(b.cor) ? b.cor : 'azul',
      capa: image(b.capa),
      critica: str(b.critica, 60000),
      citacoes: list(b.citacoes, 200).map(c => str(c, 2000)).filter(Boolean),
    })),
    posts: list(d.posts, 2000).map(obj).map(p => ({
      id: itemId(p.id),
      titulo: str(p.titulo, 200),
      etiqueta: str(p.etiqueta, 40),
      data: isoDate(p.data),
      livro: /^[a-z0-9]{4,40}$/.test(str(p.livro, 40)) ? str(p.livro, 40) : '',
      resumo: str(p.resumo, 600),
      texto: str(p.texto, 100000),
      rascunho: bool(p.rascunho),
    })),
  };
}
// O que os visitantes podem ver: os rascunhos nunca saem do servidor
function publicSite() {
  return Object.assign({}, site, { posts: site.posts.filter(p => !p.rascunho) });
}

async function saveSite(next) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await fsp.copyFile(DATA_FILE, path.join(BACKUP_DIR, 'data-' + stamp + '.json')).catch(() => {});
  next.version = (site.version || 0) + 1;
  next.updated = new Date().toISOString();
  await writeJson(DATA_FILE, next);
  site = next;
  const old = (await fsp.readdir(BACKUP_DIR)).filter(f => f.endsWith('.json')).sort();
  for (const f of old.slice(0, Math.max(0, old.length - MAX_BACKUPS))) await fsp.unlink(path.join(BACKUP_DIR, f)).catch(() => {});
}

// ───────────────────────── TOTP (RFC 6238) ─────────────────────────

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) {
    val = ((val << 8) | b) & 0xffff; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function base32Decode(s) {
  let bits = 0, val = 0; const out = [];
  for (const c of s.toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    val = ((val << 5) | B32.indexOf(c)) & 0xffff; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function hotp(key, counter) {
  const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(b).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}
// Devolve o contador aceite, ou null. Recusa códigos já usados (replay).
function verifyTotp(secret, code, lastCounter = 0) {
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secret);
  const now = Math.floor(Date.now() / 30000);
  for (let w = -1; w <= 1; w++) {
    const c = now + w;
    if (c > lastCounter && safeEqual(hotp(key, c), code)) return c;
  }
  return null;
}
function newRecoveryCodes() {
  const codes = Array.from({ length: 8 }, () => {
    const s = crypto.randomBytes(5).toString('hex').toUpperCase();
    return s.slice(0, 5) + '-' + s.slice(5);
  });
  return { codes, hashes: codes.map(c => sha256(c).toString('hex')) };
}

// ───────────────────────── sessões e limites ─────────────────────────

const sessions = new Map();  // token -> { expires }
const preauth = new Map();   // token -> { expires, pendingSecret }
const fails = new Map();     // ip -> { count, first, until }

// Atrás do proxy do Railway usa-se X-Real-IP. Não se usa o primeiro valor de X-Forwarded-For,
// porque pode ser escrito pelo próprio visitante para fugir ao bloqueio.
function clientIp(req) {
  const real = process.env.RAILWAY_ENVIRONMENT ? String(req.headers['x-real-ip'] || '').trim() : '';
  return real || req.socket.remoteAddress || '';
}
function isLocked(ip) {
  const f = fails.get(ip);
  return !!(f && f.until && f.until > Date.now());
}
function registerFail(ip) {
  const now = Date.now();
  let f = fails.get(ip);
  if (!f || now - f.first > LOCK_TIME) f = { count: 0, first: now, until: 0 };
  f.count++;
  if (f.count >= MAX_FAILS) f.until = now + LOCK_TIME;
  fails.set(ip, f);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions) if (v.expires < now) sessions.delete(k);
  for (const [k, v] of preauth) if (v.expires < now) preauth.delete(k);
  for (const [k, v] of fails) if (now - v.first > LOCK_TIME && (!v.until || v.until < now)) fails.delete(k);
}, 60 * 1000).unref();

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookie(name, value, maxAgeMs) {
  return name + '=' + encodeURIComponent(value) + '; Path=/; HttpOnly; SameSite=Strict' +
    (IS_PROD ? '; Secure' : '') + '; Max-Age=' + Math.floor(maxAgeMs / 1000);
}
function getSession(req) {
  const t = parseCookies(req).sid;
  const s = t && sessions.get(t);
  if (!s || s.expires < Date.now()) return null;
  return t;
}
function getPreauth(req) {
  const t = parseCookies(req).pa;
  const p = t && preauth.get(t);
  if (!p || p.expires < Date.now()) return null;
  return { token: t, data: p };
}
function startSession(res) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { expires: Date.now() + SESSION_TTL });
  return [cookie('sid', token, SESSION_TTL), cookie('pa', '', 0)];
}

// ───────────────────────── HTTP ─────────────────────────

const CSP_SITE = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "frame-src 'none'",
  "connect-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const CSP_ADMIN = [
  "default-src 'self'", "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:", "connect-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

function baseHeaders(admin) {
  const h = {
    'Content-Security-Policy': admin ? CSP_ADMIN : CSP_SITE,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  if (IS_PROD) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (admin) h['X-Robots-Tag'] = 'noindex, nofollow';
  return h;
}
function send(res, status, body, headers = {}, admin = false) {
  res.writeHead(status, Object.assign(baseHeaders(admin), headers));
  res.end(body);
}
function json(res, status, obj, headers = {}) {
  send(res, status, JSON.stringify(obj), Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers), true);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(Object.assign(new Error('bad json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

// Pedidos que alteram algo têm de vir do próprio site (proteção CSRF extra ao SameSite=Strict).
function sameOrigin(req) {
  if (req.headers['x-requested-with'] !== 'fetch') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

async function serveFile(req, res, root, rel, opts = {}) {
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root + path.sep)) return send(res, 404, 'Não encontrado');
  let st;
  try { st = await fsp.stat(file); } catch (e) { st = null; }
  if (!st || !st.isFile()) return send(res, 404, 'Não encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
  const etag = '"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
  const headers = {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': opts.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: etag,
  };
  if (req.headers['if-none-match'] === etag) return send(res, 304, '', headers, opts.admin);
  res.writeHead(200, Object.assign(baseHeaders(opts.admin), headers, { 'Content-Length': st.size }));
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

// ───────────────────────── API ─────────────────────────

async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;
  const ip = clientIp(req);

  if (route === 'GET /api/data') {
    const etag = '"v' + site.version + '"';
    if (req.headers['if-none-match'] === etag) return send(res, 304, '', { ETag: etag, 'Cache-Control': 'no-cache' });
    return send(res, 200, JSON.stringify(publicSite()), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag });
  }

  if (route === 'GET /api/session') {
    const pa = getPreauth(req);
    return json(res, 200, {
      authenticated: !!getSession(req),
      stage: pa ? (auth.totpSecret ? 'totp' : 'enroll') : null,
      persistent: PERSISTENT,
      configured: ADMIN_PASSWORD.length >= 12,
    });
  }

  if (req.method !== 'GET' && !sameOrigin(req)) return json(res, 403, { error: 'Pedido recusado.' });

  if (route === 'POST /api/login') {
    if (ADMIN_PASSWORD.length < 12) return json(res, 503, { error: 'O backoffice não está configurado (falta ADMIN_PASSWORD com 12+ caracteres).' });
    if (isLocked(ip)) return json(res, 429, { error: 'Demasiadas tentativas. Tenta de novo daqui a 15 minutos.' });
    const b = await readBody(req, 4096);
    const okUser = safeEqual(String(b.user || '').trim().toLowerCase(), ADMIN_USER.toLowerCase());
    const okPass = safeEqual(String(b.password || ''), ADMIN_PASSWORD);
    if (!okUser || !okPass) {
      registerFail(ip);
      await new Promise(r => setTimeout(r, 400));
      return json(res, 401, { error: 'Utilizador ou password errados.' });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    preauth.set(token, { expires: Date.now() + PREAUTH_TTL });
    return json(res, 200, { stage: auth.totpSecret ? 'totp' : 'enroll' }, { 'Set-Cookie': cookie('pa', token, PREAUTH_TTL) });
  }

  if (route === 'POST /api/login/totp') {
    const pa = getPreauth(req);
    if (!pa || !auth.totpSecret) return json(res, 401, { error: 'A sessão expirou. Volta a introduzir a password.' });
    if (isLocked(ip)) return json(res, 429, { error: 'Demasiadas tentativas. Tenta de novo daqui a 15 minutos.' });
    const b = await readBody(req, 4096);
    const code = String(b.code || '').trim().toUpperCase();
    const counter = verifyTotp(auth.totpSecret, code, auth.lastCounter || 0);
    let ok = false;
    if (counter) {
      auth.lastCounter = counter; ok = true;
    } else if (/^[0-9A-F]{5}-?[0-9A-F]{5}$/.test(code)) {
      const h = sha256(code.replace('-', '').replace(/^(.{5})/, '$1-')).toString('hex');
      const i = (auth.recovery || []).indexOf(h);
      if (i >= 0) { auth.recovery.splice(i, 1); ok = true; }
    }
    if (!ok) { registerFail(ip); return json(res, 401, { error: 'Código inválido.' }); }
    await writeJson(AUTH_FILE, auth);
    preauth.delete(pa.token);
    fails.delete(ip);
    return json(res, 200, { ok: true, recoveryLeft: (auth.recovery || []).length }, { 'Set-Cookie': startSession(res) });
  }

  if (route === 'POST /api/2fa/setup') {
    const pa = getPreauth(req);
    if (!pa || auth.totpSecret) return json(res, 401, { error: 'A sessão expirou. Volta a introduzir a password.' });
    const secret = base32Encode(crypto.randomBytes(20));
    pa.data.pendingSecret = secret;
    const label = encodeURIComponent(SITE_NAME + ':' + ADMIN_USER);
    const uri = 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=' + encodeURIComponent(SITE_NAME) + '&algorithm=SHA1&digits=6&period=30';
    let qr = null;
    if (QRCode) qr = await QRCode.toString(uri, { type: 'svg', margin: 1, color: { dark: '#101419', light: '#ffffff' } });
    return json(res, 200, { secret, uri, qr });
  }

  if (route === 'POST /api/2fa/confirm') {
    const pa = getPreauth(req);
    if (!pa || !pa.data.pendingSecret || auth.totpSecret) return json(res, 401, { error: 'A sessão expirou. Volta a introduzir a password.' });
    if (isLocked(ip)) return json(res, 429, { error: 'Demasiadas tentativas. Tenta de novo daqui a 15 minutos.' });
    const b = await readBody(req, 4096);
    const counter = verifyTotp(pa.data.pendingSecret, b.code, 0);
    if (!counter) { registerFail(ip); return json(res, 401, { error: 'Código inválido. Confirma a hora do telemóvel e tenta de novo.' }); }
    const rc = newRecoveryCodes();
    auth = { totpSecret: pa.data.pendingSecret, lastCounter: counter, recovery: rc.hashes, created: new Date().toISOString() };
    await writeJson(AUTH_FILE, auth);
    preauth.delete(pa.token);
    return json(res, 200, { recovery: rc.codes }, { 'Set-Cookie': startSession(res) });
  }

  if (route === 'POST /api/logout') {
    const t = getSession(req);
    if (t) sessions.delete(t);
    return json(res, 200, { ok: true }, { 'Set-Cookie': [cookie('sid', '', 0), cookie('pa', '', 0)] });
  }

  // ── a partir daqui é preciso sessão ──
  const sid = getSession(req);
  if (!sid) return json(res, 401, { error: 'Sessão terminada. Entra de novo.' });
  sessions.get(sid).expires = Date.now() + SESSION_TTL; // renova enquanto se usa

  if (route === 'GET /api/admin/data') return json(res, 200, site);

  if (route === 'PUT /api/data') {
    const b = await readBody(req, 5 * 1024 * 1024);
    if (b.version !== site.version) return json(res, 409, { error: 'O conteúdo mudou noutra janela. Recarrega a página.', version: site.version });
    await saveSite(sanitizeSite(b.data));
    return json(res, 200, { version: site.version, data: site });
  }

  if (route === 'POST /api/upload') {
    const b = await readBody(req, 12 * 1024 * 1024);
    const m = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ''));
    if (!m) return json(res, 400, { error: 'Formato de imagem não suportado.' });
    const buf = Buffer.from(m[2], 'base64');
    const isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const ext = isWebp ? 'webp' : isJpeg ? 'jpg' : isPng ? 'png' : null;
    if (!ext || buf.length > 8 * 1024 * 1024) return json(res, 400, { error: 'Imagem inválida ou demasiado grande.' });
    const name = crypto.randomBytes(16).toString('hex') + '.' + ext;
    await fsp.writeFile(path.join(UPLOAD_DIR, name), buf);
    return json(res, 200, { url: '/uploads/' + name });
  }

  if (route === 'GET /api/backups') {
    const files = (await fsp.readdir(BACKUP_DIR)).filter(f => /^data-[\w-]+\.json$/.test(f)).sort().reverse();
    return json(res, 200, { backups: files });
  }

  if (route === 'POST /api/backups/restore') {
    const b = await readBody(req, 4096);
    const name = String(b.name || '');
    if (!/^data-[\w-]+\.json$/.test(name)) return json(res, 400, { error: 'Cópia inválida.' });
    const old = JSON.parse(await fsp.readFile(path.join(BACKUP_DIR, name), 'utf8'));
    await saveSite(sanitizeSite(old));
    return json(res, 200, { version: site.version, data: site });
  }

  if (route === 'POST /api/recovery') {
    const b = await readBody(req, 4096);
    const counter = verifyTotp(auth.totpSecret, b.code, auth.lastCounter || 0);
    if (!counter) { registerFail(ip); return json(res, 401, { error: 'Código inválido.' }); }
    const rc = newRecoveryCodes();
    auth.lastCounter = counter; auth.recovery = rc.hashes;
    await writeJson(AUTH_FILE, auth);
    return json(res, 200, { recovery: rc.codes });
  }

  if (route === 'POST /api/logout-all') {
    sessions.clear();
    return json(res, 200, { ok: true }, { 'Set-Cookie': cookie('sid', '', 0) });
  }

  if (route === 'GET /api/account') {
    return json(res, 200, { user: ADMIN_USER, recoveryLeft: (auth.recovery || []).length, since: auth.created || null, persistent: PERSISTENT });
  }

  return json(res, 404, { error: 'Não encontrado.' });
}

// ───────────────────────── páginas públicas ─────────────────────────

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const PAGES = { livros: 'Livros', citacoes: 'Citações', posts: 'Posts', ano: 'O meu ano' };
const INDEX = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');

// index.html com o título, a descrição e a imagem da página pedida (Google, WhatsApp, etc.)
function page(req, res, route) {
  const base = 'Livros do ' + (site.perfil.nome || 'um leitor');
  const cut = t => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 160 ? t.slice(0, 157) + '…' : t; };
  let title = base, desc = site.perfil.bio, img = '', status = 200, type = 'website';
  const m = /^(livro|post)-([a-z0-9]{4,40})$/.exec(route);
  if (m) {
    const it = (m[1] === 'livro' ? site.livros : publicSite().posts).find(x => x.id === m[2]);
    if (!it) { status = 404; title = 'Não encontrado · ' + base; }
    else {
      title = it.titulo + (it.autor ? ', ' + it.autor : '') + ' · ' + base;
      desc = it.critica || it.resumo || it.texto || desc;
      const b = m[1] === 'livro' ? it : site.livros.find(x => x.id === it.livro);
      img = (b && b.capa) || '';
      type = 'article';
    }
  } else if (route) {
    if (Object.prototype.hasOwnProperty.call(PAGES, route)) title = PAGES[route] + ' · ' + base;
    else { status = 404; title = 'Não encontrado · ' + base; }
  }
  const origin = (IS_PROD ? 'https://' : 'http://') + (req.headers.host || 'localhost');
  if (img.startsWith('/')) img = origin + img;
  const head = '<title>' + esc(title) + '</title>\n<meta name="description" content="' + esc(cut(desc)) + '"/>\n' +
    '<meta property="og:title" content="' + esc(title) + '"/>\n<meta property="og:description" content="' + esc(cut(desc)) + '"/>\n' +
    '<meta property="og:type" content="' + type + '"/>\n<meta property="og:url" content="' + esc(origin + '/' + route) + '"/>' +
    (img ? '\n<meta property="og:image" content="' + esc(img) + '"/>' : '');
  return send(res, status, req.method === 'HEAD' ? '' : INDEX.replace('<!--HEAD-->', () => head), { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
}

// ───────────────────────── router ─────────────────────────

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);

    if (p.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '');

    if (p === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain' });
    if (p.startsWith('/uploads/')) return await serveFile(req, res, UPLOAD_DIR, p.slice('/uploads/'.length), { immutable: true });
    if (p === '/admin' || p === '/admin/') return await serveFile(req, res, PUBLIC_DIR, 'admin.html', { admin: true });
    if (p === '/index.html') { res.writeHead(301, { Location: '/' }); return res.end(); }
    if (p === '/admin.html') { res.writeHead(301, { Location: '/admin' }); return res.end(); }
    if (!p.slice(1).includes('.')) return page(req, res, p.slice(1).replace(/\/$/, ''));
    return await serveFile(req, res, PUBLIC_DIR, p.slice(1), { admin: p.includes('admin') });
  } catch (e) {
    if (e instanceof URIError) return json(res, 400, { error: 'Pedido inválido.' });
    if (e.status) return json(res, e.status, { error: e.status === 413 ? 'Pedido demasiado grande.' : 'Pedido inválido.' });
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'Erro no servidor.' });
  }
});

init().then(() => {
  server.listen(PORT, () => console.log('Blog a correr na porta ' + PORT + ' · dados em ' + DATA_DIR));
}).catch(e => { console.error(e); process.exit(1); });
