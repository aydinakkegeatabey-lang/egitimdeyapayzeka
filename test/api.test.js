/* Yönetim paneli sunucu tarafı testleri.
   Çalıştırmak için:  node test/api.test.js
   Bağımlılık yok; gerçek GitHub'a ve gerçek veri/ klasörüne dokunmaz. */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { Readable } = require('stream');

const KOK = path.resolve(__dirname, '..');
const ortak = require(path.join(KOK, 'api', '_ortak.js'));
const yerel = require(path.join(KOK, 'yerel-sunucu.js'));

const ENV = { ADMIN_SIFRE: 'dogru-sifre', GITHUB_TOKEN: 'ghp_TESTANAHTARI123' };

/* ---------- küçük test altyapısı ---------- */

const testler = [];
function test(ad, fn) { testler.push({ ad: ad, fn: fn }); }

/* console.error çıktısını testler sırasında sustur (beklenen hata kayıtları). */
const asilHata = console.error;
let hataKayitlari = [];
function sessizHata() { hataKayitlari = []; console.error = function () { hataKayitlari.push([].slice.call(arguments).join(' ')); }; }
function hataAc() { console.error = asilHata; }

/* ---------- sahte istek / cevap ---------- */

function sahteIstek(yontem, secenek) {
  const s = secenek || {};
  const headers = Object.assign({ host: 'www.egitimdeyapayzeka.tr' }, s.headers || {});
  if (s.body !== undefined && !headers['content-type']) headers['content-type'] = 'application/json';
  if (s.cerez) headers.cookie = ortak.CEREZ_ADI + '=' + s.cerez;
  return { method: yontem, headers: headers, body: s.body };
}

function sahteCevap() {
  const c = {
    statusCode: 200,
    basliklar: {},
    govde: null,
    setHeader: function (k, v) { c.basliklar[k.toLowerCase()] = v; },
    end: function (g) { c.govde = g; c.json = g ? JSON.parse(g) : null; }
  };
  return c;
}

async function cagir(isleyici, req, ayar) {
  const res = sahteCevap();
  await isleyici(req, res, ayar);
  return res;
}

function anahtarOlustur(env) {
  return ortak.oturumAnahtari(env.ADMIN_SIFRE, env.GITHUB_TOKEN);
}

/* ---------- sahte GitHub ---------- */

function sha(metin) { return crypto.createHash('sha1').update(metin).digest('hex'); }

function sahteGithub(secenek) {
  const s = secenek || {};
  const g = {
    istekler: [],
    bloblar: {},
    agaclar: {},
    commitler: {},
    ref: null,
    refYazmaSayisi: 0
  };
  function agacEkle(girdiler) {
    const id = sha('agac' + JSON.stringify(girdiler));
    g.agaclar[id] = girdiler;
    return id;
  }
  const logoAgac = agacEkle([{ path: 'eski.png', type: 'blob', mode: '100644', sha: sha('eski') }]);
  const assetsAgac = agacEkle([{ path: 'logo', type: 'tree', mode: '040000', sha: logoAgac }]);
  const veriAgac = agacEkle([{ path: 'site.js', type: 'blob', mode: '100644', sha: sha('site') }]);
  const kokAgac = agacEkle([
    { path: 'assets', type: 'tree', mode: '040000', sha: assetsAgac },
    { path: 'veri', type: 'tree', mode: '040000', sha: veriAgac },
    { path: 'index.html', type: 'blob', mode: '100644', sha: sha('index') }
  ]);
  const ilkCommit = sha('ilk');
  g.commitler[ilkCommit] = { sha: ilkCommit, tree: { sha: kokAgac }, parents: [] };
  g.ref = ilkCommit;
  g.ilkCommit = ilkCommit;
  g.kokAgac = kokAgac;

  function cevap(durum, veri) {
    return { status: durum, ok: durum >= 200 && durum < 300, text: async function () { return JSON.stringify(veri); } };
  }

  g.fetch = async function (url, op) {
    const yontem = (op && op.method) || 'GET';
    const govde = op && op.body ? JSON.parse(op.body) : undefined;
    const u = new URL(url);
    g.istekler.push({ yontem: yontem, yol: u.pathname, govde: govde, basliklar: op.headers, url: url });
    if (s.hepsiHata) return cevap(s.hepsiHata, { message: 'hata' });
    if (s.agHatasi) throw new Error('ECONNRESET');
    const p = u.pathname.replace('/repos/sahip/depo', '');
    if (!u.pathname.startsWith('/repos/sahip/depo/')) return cevap(404, { message: 'Not Found' });

    if (yontem === 'GET' && p === '/git/ref/heads/main') return cevap(200, { object: { sha: g.ref, type: 'commit' } });
    let m = p.match(/^\/git\/commits\/([0-9a-f]+)$/);
    if (yontem === 'GET' && m) return g.commitler[m[1]] ? cevap(200, g.commitler[m[1]]) : cevap(404, {});
    m = p.match(/^\/git\/trees\/([0-9a-f]+)$/);
    if (yontem === 'GET' && m) return g.agaclar[m[1]] ? cevap(200, { sha: m[1], tree: g.agaclar[m[1]], truncated: false }) : cevap(404, {});
    if (yontem === 'POST' && p === '/git/blobs') {
      const id = sha('blob' + govde.encoding + govde.content);
      g.bloblar[id] = govde;
      return cevap(201, { sha: id });
    }
    if (yontem === 'POST' && p === '/git/trees') {
      if (!g.agaclar[govde.base_tree]) return cevap(422, { message: 'base_tree yok' });
      const id = sha('yeniagac' + JSON.stringify(govde) + Math.random());
      g.agaclar[id] = govde.tree;
      g.sonAgacIstegi = govde;
      return cevap(201, { sha: id });
    }
    if (yontem === 'POST' && p === '/git/commits') {
      const id = sha('commit' + JSON.stringify(govde) + Math.random());
      g.commitler[id] = { sha: id, tree: { sha: govde.tree }, parents: govde.parents, message: govde.message, author: govde.author };
      return cevap(201, { sha: id });
    }
    if (yontem === 'PATCH' && p === '/git/refs/heads/main') {
      g.refYazmaSayisi++;
      if (s.refHatasi && g.refYazmaSayisi <= s.refHatasi) {
        // Biri bu sırada main'e başka bir commit itmiş gibi yap
        const araya = sha('araya' + g.refYazmaSayisi);
        g.commitler[araya] = { sha: araya, tree: { sha: kokAgac }, parents: [g.ref] };
        g.ref = araya;
        return cevap(422, { message: 'Update is not a fast forward' });
      }
      if (govde.force) return cevap(400, { message: 'force kullanilmamali' });
      const yeni = g.commitler[govde.sha];
      if (!yeni || yeni.parents[0] !== g.ref) return cevap(422, { message: 'Update is not a fast forward' });
      g.ref = govde.sha;
      return cevap(200, { object: { sha: govde.sha } });
    }
    return cevap(404, { message: 'Not Found' });
  };
  return g;
}

function githubAyari(g, ek) {
  return ortak.vercelAyari(Object.assign({}, ENV, { GITHUB_DEPO: 'sahip/depo', GITHUB_DAL: 'main' }), Object.assign({ fetch: g.fetch }, ek || {}));
}

/* Küçük ama geçerli bir PNG başlığı + dolgu */
function pngVerisi(boyut) {
  const b = Buffer.alloc(boyut || 64, 1);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  return b;
}
function webpVerisi() {
  const b = Buffer.alloc(40, 2);
  b.write('RIFF', 0, 'latin1');
  b.write('WEBP', 8, 'latin1');
  return b;
}

function oturumCerezi(env) {
  return ortak.tokenUret(anahtarOlustur(env || ENV));
}

/* =====================================================================
   1) Giriş, çıkış, oturum
   ===================================================================== */

test('giris: dogru sifre 200 + guvenli cerez', async function () {
  const r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: { sifre: 'dogru-sifre' } }), ortak.vercelAyari(ENV));
  assert.strictEqual(r.statusCode, 200);
  assert.deepStrictEqual(r.json, { tamam: true });
  const c = r.basliklar['set-cookie'];
  assert.match(c, /^rehber_oturum=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=43200$/);
  assert.strictEqual(r.basliklar['cache-control'], 'no-store');
  const token = c.split(';')[0].split('=')[1];
  assert.ok(ortak.tokenDogrula(token, anahtarOlustur(ENV)));
});

test('giris: yanlis sifre ~800 ms bekler ve 401 doner', async function () {
  const bas = Date.now();
  const r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: { sifre: 'yanlis' } }), ortak.vercelAyari(ENV));
  const sure = Date.now() - bas;
  assert.strictEqual(r.statusCode, 401);
  assert.deepStrictEqual(r.json, { hata: 'Şifre yanlış.' });
  assert.ok(sure >= 700, 'bekleme cok kisa: ' + sure);
  assert.strictEqual(r.basliklar['set-cookie'], undefined);
});

test('giris: sifre metin degilse 401', async function () {
  const r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: { sifre: ['dogru-sifre'] } }), ortak.vercelAyari(ENV, { bekleme: 0 }));
  assert.strictEqual(r.statusCode, 401);
});

test('giris: ortam degiskeni eksikse 503', async function () {
  const beklenen = { hata: 'Kurulum tamamlanmamış: Vercel ayarlarında ADMIN_SIFRE ve GITHUB_TOKEN tanımlı olmalı.' };
  for (const env of [{}, { ADMIN_SIFRE: 'x' }, { GITHUB_TOKEN: 'y' }, { ADMIN_SIFRE: '  ', GITHUB_TOKEN: 'y' }]) {
    const r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: { sifre: 'x' } }), ortak.vercelAyari(env));
    assert.strictEqual(r.statusCode, 503);
    assert.deepStrictEqual(r.json, beklenen);
  }
});

test('giris: GET 405, JSON olmayan govde 415, baska site Origin 403', async function () {
  const ayar = ortak.vercelAyari(ENV);
  let r = await cagir(ortak.girisIsle, sahteIstek('GET'), ayar);
  assert.strictEqual(r.statusCode, 405);
  r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: 'sifre=dogru-sifre', headers: { 'content-type': 'application/x-www-form-urlencoded' } }), ayar);
  assert.strictEqual(r.statusCode, 415);
  assert.ok(r.json.hata);
  r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: { sifre: 'dogru-sifre' }, headers: { origin: 'https://kotu-site.example' } }), ayar);
  assert.strictEqual(r.statusCode, 403);
  r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: { sifre: 'dogru-sifre' }, headers: { origin: 'https://www.egitimdeyapayzeka.tr' } }), ayar);
  assert.strictEqual(r.statusCode, 200);
});

test('giris: govde metin ya da akis olarak da okunur', async function () {
  const ayar = ortak.vercelAyari(ENV);
  let r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: JSON.stringify({ sifre: 'dogru-sifre' }) }), ayar);
  assert.strictEqual(r.statusCode, 200);
  const akis = Readable.from([Buffer.from('{"sifre":"dogru-'), Buffer.from('sifre"}')]);
  akis.method = 'POST';
  akis.headers = { host: 'www.egitimdeyapayzeka.tr', 'content-type': 'application/json; charset=utf-8' };
  r = await cagir(ortak.girisIsle, akis, ayar);
  assert.strictEqual(r.statusCode, 200);
  r = await cagir(ortak.girisIsle, sahteIstek('POST', { body: '{bozuk' }), ayar);
  assert.strictEqual(r.statusCode, 400);
});

test('cikis: cerezi siler', async function () {
  const r = await cagir(ortak.cikisIsle, sahteIstek('POST', { body: {} }), ortak.vercelAyari(ENV));
  assert.strictEqual(r.statusCode, 200);
  assert.deepStrictEqual(r.json, { tamam: true });
  assert.match(r.basliklar['set-cookie'], /^rehber_oturum=; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=0$/);
});

test('oturum: kurulum durumu, depo, dal; gizli bilgi yok', async function () {
  let r = await cagir(ortak.oturumIsle, sahteIstek('GET'), ortak.vercelAyari({ ADMIN_SIFRE: 'x' }));
  assert.deepStrictEqual(r.json, { giris: false, kurulum: { sifre: true, token: false }, depo: 'aydinakkegeatabey-lang/egitimdeyapayzeka', dal: 'main' });

  r = await cagir(ortak.oturumIsle, sahteIstek('GET'), ortak.vercelAyari(ENV));
  assert.strictEqual(r.json.giris, false);
  assert.deepStrictEqual(r.json.kurulum, { sifre: true, token: true });

  r = await cagir(ortak.oturumIsle, sahteIstek('GET', { cerez: oturumCerezi() }), ortak.vercelAyari(ENV));
  assert.strictEqual(r.json.giris, true);
  assert.ok(r.govde.indexOf(ENV.GITHUB_TOKEN) < 0 && r.govde.indexOf(ENV.ADMIN_SIFRE) < 0);
  assert.strictEqual(r.basliklar['cache-control'], 'no-store');

  r = await cagir(ortak.oturumIsle, sahteIstek('GET', { cerez: oturumCerezi() }), ortak.vercelAyari({ ADMIN_SIFRE: 'baska', GITHUB_TOKEN: ENV.GITHUB_TOKEN }));
  assert.strictEqual(r.json.giris, false, 'sifre degisince oturum gecersiz olmali');

  r = await cagir(ortak.oturumIsle, sahteIstek('GET', { cerez: oturumCerezi() }), ortak.vercelAyari({ ADMIN_SIFRE: ENV.ADMIN_SIFRE, GITHUB_TOKEN: 'baska' }));
  assert.strictEqual(r.json.giris, false, 'token degisince oturum gecersiz olmali');

  r = await cagir(ortak.oturumIsle, sahteIstek('GET'), ortak.vercelAyari(Object.assign({ GITHUB_DEPO: 'a/b', GITHUB_DAL: 'yayin' }, ENV)));
  assert.strictEqual(r.json.depo, 'a/b');
  assert.strictEqual(r.json.dal, 'yayin');
});

/* =====================================================================
   2) Oturum anahtarı
   ===================================================================== */

test('token: gecerli, oynanmis, suresi dolmus, bozuk', function () {
  const anahtar = anahtarOlustur(ENV);
  const t = ortak.tokenUret(anahtar);
  assert.ok(ortak.tokenDogrula(t, anahtar));

  const parca = t.split('.');
  const sahteYuk = Buffer.from(JSON.stringify({ exp: Date.now() + 999999999 })).toString('base64url');
  assert.strictEqual(ortak.tokenDogrula(sahteYuk + '.' + parca[1], anahtar), false, 'yuk degisti');
  const imzaBuf = Buffer.from(parca[1], 'base64url');
  imzaBuf[0] ^= 1;
  assert.strictEqual(ortak.tokenDogrula(parca[0] + '.' + imzaBuf.toString('base64url'), anahtar), false, 'imza degisti');
  assert.strictEqual(ortak.tokenDogrula(t, ortak.oturumAnahtari('x', 'y')), false, 'baska anahtar');

  const eski = ortak.tokenUret(anahtar, Date.now() - (ortak.OTURUM_SURESI_SN * 1000 + 1000));
  assert.strictEqual(ortak.tokenDogrula(eski, anahtar), false, 'suresi dolmus');
  assert.strictEqual(ortak.tokenDogrula(t, anahtar, Date.now() + ortak.OTURUM_SURESI_SN * 1000 + 1), false, '12 saat sonra');

  ['', 'abc', 'a.b.c', '.', null, 123, 'x'.repeat(2000)].forEach(function (k) {
    assert.strictEqual(ortak.tokenDogrula(k, anahtar), false, 'bozuk: ' + String(k).slice(0, 10));
  });
  // imzası doğru ama exp yok
  const yuk = Buffer.from('{"a":1}').toString('base64url');
  const imza = crypto.createHmac('sha256', anahtar).update(yuk).digest('base64url');
  assert.strictEqual(ortak.tokenDogrula(yuk + '.' + imza, anahtar), false, 'exp yok');
});

/* =====================================================================
   3) Yayınla: oturum ve doğrulama
   ===================================================================== */

test('yayinla: oturum yoksa 401', async function () {
  const g = sahteGithub();
  const ayar = githubAyari(g);
  let r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: {} } } }), ayar);
  assert.strictEqual(r.statusCode, 401);
  assert.deepStrictEqual(r.json, { hata: 'Oturum süresi doldu, tekrar giriş yap.' });
  const eski = ortak.tokenUret(anahtarOlustur(ENV), Date.now() - 50 * 3600 * 1000);
  r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: {} } }, cerez: eski }), ayar);
  assert.strictEqual(r.statusCode, 401);
  assert.strictEqual(g.istekler.length, 0, 'GitHub cagrilmamali');
});

test('yayinla: kurulum eksikse 503', async function () {
  const r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: {} }), ortak.vercelAyari({ ADMIN_SIFRE: 'x' }));
  assert.strictEqual(r.statusCode, 503);
});

async function hataliYayin(govde, kalip) {
  const g = sahteGithub();
  const r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: govde, cerez: oturumCerezi() }), githubAyari(g));
  assert.strictEqual(r.statusCode, 400, JSON.stringify(govde).slice(0, 80) + ' -> ' + r.statusCode + ' ' + r.govde);
  assert.ok(typeof r.json.hata === 'string' && r.json.hata.length > 0);
  if (kalip) assert.match(r.json.hata, kalip);
  assert.strictEqual(g.istekler.length, 0, 'GitHub cagrilmamali');
}

test('yayinla: bilinmeyen dosya anahtari reddedilir', async function () {
  await hataliYayin({ dosyalar: { yonetici: {} } }, /yonetici/);
  await hataliYayin({ dosyalar: { '__proto__': {} } });
  await hataliYayin({ dosyalar: { surum: '2020' } });
  await hataliYayin({ dosyalar: { site: {} }, kod: 'alert(1)' }, /kod/);
  await hataliYayin({ dosyalar: 'window.SITE = {}' });
});

test('yayinla: tur denetimi (nesne / liste)', async function () {
  await hataliYayin({ dosyalar: { araclar: {} } }, /liste/);
  await hataliYayin({ dosyalar: { site: [] } }, /nesne/);
  await hataliYayin({ dosyalar: { tema: 'window.TEMA={}' } });
  await hataliYayin({ dosyalar: { gorevler: null } });
});

test('yayinla: degisiklik yoksa 400', async function () {
  await hataliYayin({}, /değişiklik yok/);
  await hataliYayin({ dosyalar: {}, varliklar: [], silinecek: [] }, /değişiklik yok/);
  await hataliYayin({ mesaj: 'bos' }, /değişiklik yok/);
});

test('yayinla: kotu gorsel yollari reddedilir', async function () {
  const veri = pngVerisi().toString('base64');
  const kotuYollar = [
    'assets/gorsel/../../veri/site.js', '../assets/logo/a.png', 'assets/logo/../x.png', 'veri/site.js',
    'assets/logo/A.png', 'assets/logo/a.exe', 'assets/logo/a.png.js', 'assets/baska/a.png', 'assets/logo/.gizli.png',
    'assets/logo/alt/a.png', '/assets/logo/a.png', 'assets\\logo\\a.png', 'assets/logo/a b.png', 'index.html',
    'assets/logo/' + 'a'.repeat(90) + '.png', 'assets/logo/a.svg\u0000.png'
  ];
  for (const yol of kotuYollar) await hataliYayin({ varliklar: [{ yol: yol, veri: veri }] });
  for (const yol of kotuYollar) await hataliYayin({ silinecek: [yol] });
  await hataliYayin({ silinecek: 'assets/logo/a.png' });
});

test('yayinla: gorsel verisi denetimi (buyukluk, data:, bozuk, icerik)', async function () {
  // 3 MB üstü görsel base64 ile 4 MB gövde sınırını da aşar; görsel sınırını doğrudan planHazirla ile dene
  const buyuk = pngVerisi(3 * 1024 * 1024 + 10).toString('base64');
  assert.throws(function () { ortak.planHazirla({ varliklar: [{ yol: 'assets/gorsel/buyuk.png', veri: buyuk }] }); },
    function (e) { return e instanceof ortak.IstekHatasi && e.kod === 400 && /3 MB/.test(e.hata); });
  // 2.9 MB görsel (base64 ~3.9 MB) hem plan hem gövde sınırından geçer
  const plan = ortak.planHazirla({ varliklar: [{ yol: 'assets/gorsel/orta.png', veri: pngVerisi(2.9 * 1024 * 1024).toString('base64') }] });
  assert.strictEqual(plan.varliklar.length, 1);
  await hataliYayin({ varliklar: [{ yol: 'assets/gorsel/a.png', veri: 'data:image/png;base64,' + pngVerisi().toString('base64') }] }, /data:/);
  await hataliYayin({ varliklar: [{ yol: 'assets/gorsel/a.png', veri: '!!!bozuk!!!' }] }, /bozuk/);
  await hataliYayin({ varliklar: [{ yol: 'assets/gorsel/a.png', veri: '' }] });
  await hataliYayin({ varliklar: [{ yol: 'assets/gorsel/a.png', veri: Buffer.from('<html>').toString('base64') }] }, /uzantı/);
  await hataliYayin({ varliklar: [{ yol: 'assets/logo/a.svg', veri: Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64') }] }, /betik/);
  await hataliYayin({ varliklar: [{ yol: 'assets/logo/a.svg', veri: Buffer.from('<svg onload="x()"></svg>').toString('base64') }] }, /betik/);
  await hataliYayin({ varliklar: [{ yol: 'assets/gorsel/a.png' }] });
  const v = pngVerisi().toString('base64');
  await hataliYayin({ varliklar: [{ yol: 'assets/gorsel/a.png', veri: v }, { yol: 'assets/gorsel/a.png', veri: v }] }, /iki kez/);
  await hataliYayin({ varliklar: [{ yol: 'assets/gorsel/a.png', veri: v }], silinecek: ['assets/gorsel/a.png'] });
});

test('yayinla: adet sinirlari (20 gorsel, 50 silme)', async function () {
  const v = pngVerisi().toString('base64');
  const cok = [];
  for (let i = 0; i < 21; i++) cok.push({ yol: 'assets/gorsel/g' + i + '.png', veri: v });
  await hataliYayin({ varliklar: cok }, /20/);
  const sil = [];
  for (let i = 0; i < 51; i++) sil.push('assets/logo/s' + i + '.png');
  await hataliYayin({ silinecek: sil }, /50/);
});

test('yayinla: 4 MB ustu govde 413', async function () {
  const g = sahteGithub();
  const ayar = githubAyari(g);
  const iri = { dosyalar: { site: { metin: 'x'.repeat(4 * 1024 * 1024 + 10) } } };
  let r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: iri, cerez: oturumCerezi() }), ayar);
  assert.strictEqual(r.statusCode, 413);
  assert.match(r.json.hata, /4 MB/);
  r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: {}, cerez: oturumCerezi(), headers: { 'content-length': String(5 * 1024 * 1024) } }), ayar);
  assert.strictEqual(r.statusCode, 413);
  assert.strictEqual(g.istekler.length, 0);
});

/* =====================================================================
   4) Yayınla: sahte GitHub'a tam yayın
   ===================================================================== */

test('dosyaMetni: baslik + window.AD = JSON', function () {
  const m = ortak.dosyaMetni('araclar', [{ id: 'a', ad: 'Ç</script>' }]);
  assert.ok(m.startsWith('/* Araç listesi.'));
  assert.ok(m.indexOf('www.egitimdeyapayzeka.tr/yonetim.html') > 0);
  assert.ok(m.endsWith('\nwindow.ARACLAR = [\n  {\n    "id": "a",\n    "ad": "Ç</script>"\n  }\n];\n'));
  const pencere = {};
  new Function('window', m)(pencere);
  assert.deepStrictEqual(pencere.ARACLAR, [{ id: 'a', ad: 'Ç</script>' }]);
  assert.strictEqual(ortak.surumMetni('2026-12-01T10:00:00.000Z'), 'window.SURUM = "2026-12-01T10:00:00.000Z";\n');
  for (const k of Object.keys(ortak.DOSYALAR)) {
    const d = ortak.DOSYALAR[k];
    const metin = ortak.dosyaMetni(k, d.tur === 'dizi' ? [] : {});
    const w = {};
    new Function('window', metin)(w);
    assert.ok(d.degisken in w, k);
  }
});

test('yayinla: tek commit, beklenen agac girdileri', async function () {
  const g = sahteGithub();
  const sabit = Date.parse('2026-12-01T09:30:00.000Z');
  const ayar = githubAyari(g, { simdi: function () { return sabit; } });
  const site = { ad: 'Öğretmenin Yapay Zekâ Rehberi', sayfalar: [1, 2] };
  const araclar = [{ id: 'napkin', ad: 'Napkin' }];
  const webp = webpVerisi();
  const govde = {
    dosyalar: { site: site, araclar: araclar },
    varliklar: [{ yol: 'assets/gorsel/napkin.webp', veri: webp.toString('base64') }],
    silinecek: ['assets/logo/eski.png', 'assets/logo/olmayan.png'],
    mesaj: 'Napkin eklendi'
  };
  const r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: govde, cerez: ortak.tokenUret(anahtarOlustur(ENV), sabit) }), ayar);
  assert.strictEqual(r.statusCode, 200, r.govde);
  assert.strictEqual(r.json.tamam, true);
  assert.strictEqual(r.json.surum, '2026-12-01T09:30:00.000Z');
  assert.strictEqual(r.json.commit, g.ref, 'donen commit dalin yeni ucu olmali');

  const commitIstekleri = g.istekler.filter(function (i) { return i.yontem === 'POST' && /\/git\/commits$/.test(i.yol); });
  const refIstekleri = g.istekler.filter(function (i) { return i.yontem === 'PATCH'; });
  assert.strictEqual(commitIstekleri.length, 1, 'tek commit');
  assert.strictEqual(refIstekleri.length, 1);
  assert.strictEqual(refIstekleri[0].govde.force, false);

  const c = commitIstekleri[0].govde;
  assert.strictEqual(c.message, 'Napkin eklendi');
  assert.deepStrictEqual(c.parents, [g.ilkCommit]);
  assert.strictEqual(c.author.name, 'Yönetim Paneli');
  assert.strictEqual(c.author.email, 'panel@egitimdeyapayzeka.tr');

  const agac = g.sonAgacIstegi;
  assert.strictEqual(agac.base_tree, g.kokAgac);
  const yollar = agac.tree.map(function (e) { return e.path; }).sort();
  assert.deepStrictEqual(yollar, ['assets/gorsel/napkin.webp', 'assets/logo/eski.png', 'veri/araclar.js', 'veri/site.js', 'veri/surum.js']);
  const girdi = function (p) { return agac.tree.find(function (e) { return e.path === p; }); };
  assert.strictEqual(girdi('assets/logo/eski.png').sha, null, 'silme sha:null');
  agac.tree.forEach(function (e) { assert.strictEqual(e.mode, '100644'); assert.strictEqual(e.type, 'blob'); });

  const siteBlob = g.bloblar[girdi('veri/site.js').sha];
  assert.strictEqual(siteBlob.encoding, 'utf-8');
  assert.strictEqual(siteBlob.content, ortak.dosyaMetni('site', site));
  const w = {};
  new Function('window', siteBlob.content)(w);
  assert.deepStrictEqual(w.SITE, site);
  assert.strictEqual(g.bloblar[girdi('veri/surum.js').sha].content, 'window.SURUM = "2026-12-01T09:30:00.000Z";\n');
  const varlikBlob = g.bloblar[girdi('assets/gorsel/napkin.webp').sha];
  assert.strictEqual(varlikBlob.encoding, 'base64');
  assert.ok(Buffer.from(varlikBlob.content, 'base64').equals(webp));

  g.istekler.forEach(function (i) {
    assert.strictEqual(i.basliklar.authorization, 'Bearer ' + ENV.GITHUB_TOKEN);
    assert.ok(i.url.indexOf(ENV.GITHUB_TOKEN) < 0, 'token adreste olmamali');
    assert.ok(i.url.startsWith('https://api.github.com/repos/sahip/depo/'));
  });
});

test('yayinla: mesaj yoksa varsayilan mesaj, silme yoksa agac okunmaz', async function () {
  const g = sahteGithub();
  const r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: { renk: '#fff' } } }, cerez: oturumCerezi() }), githubAyari(g));
  assert.strictEqual(r.statusCode, 200, r.govde);
  const c = g.istekler.find(function (i) { return /\/git\/commits$/.test(i.yol); }).govde;
  assert.strictEqual(c.message, 'Panelden güncellendi');
  assert.ok(!g.istekler.some(function (i) { return /\/git\/trees\/[0-9a-f]+$/.test(i.yol); }));
  assert.deepStrictEqual(g.sonAgacIstegi.tree.map(function (e) { return e.path; }).sort(), ['veri/surum.js', 'veri/tema.js']);
});

test('yayinla: dal ilerlediyse (422) bir kez yeniden dener', async function () {
  const g = sahteGithub({ refHatasi: 1 });
  sessizHata();
  let r;
  try {
    r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: {} }, silinecek: ['assets/logo/eski.png'] }, cerez: oturumCerezi() }), githubAyari(g));
  } finally { hataAc(); }
  assert.strictEqual(r.statusCode, 200, r.govde);
  const commitler = g.istekler.filter(function (i) { return /\/git\/commits$/.test(i.yol); });
  assert.strictEqual(commitler.length, 2);
  assert.strictEqual(g.refYazmaSayisi, 2);
  assert.notStrictEqual(commitler[1].govde.parents[0], g.ilkCommit, 'ikinci deneme yeni uca dayanmali');
  assert.strictEqual(r.json.commit, g.ref);
  assert.strictEqual(g.istekler.filter(function (i) { return /\/git\/blobs$/.test(i.yol); }).length, 2, 'bloblar tekrar gonderilmez');
});

test('yayinla: iki kez 422 olursa hata', async function () {
  const g = sahteGithub({ refHatasi: 5 });
  sessizHata();
  let r;
  try {
    r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: {} } }, cerez: oturumCerezi() }), githubAyari(g));
  } finally { hataAc(); }
  assert.strictEqual(r.statusCode, 502);
  assert.deepStrictEqual(r.json, { hata: 'GitHub\'a yazılamadı (kod 422).' });
  assert.strictEqual(g.refYazmaSayisi, 2);
});

test('yayinla: GitHub hata kodlari Turkce mesaja cevrilir, token sizmaz', async function () {
  const durumlar = [
    [401, 'GitHub anahtarı geçersiz ya da yetkisi yok.'],
    [403, 'GitHub anahtarı geçersiz ya da yetkisi yok.'],
    [404, 'GitHub deposu bulunamadı.'],
    [500, 'GitHub\'a yazılamadı (kod 500).'],
    [409, 'GitHub\'a yazılamadı (kod 409).']
  ];
  for (const d of durumlar) {
    const g = sahteGithub({ hepsiHata: d[0] });
    sessizHata();
    let r;
    try {
      r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: {} } }, cerez: oturumCerezi() }), githubAyari(g));
    } finally { hataAc(); }
    assert.strictEqual(r.statusCode, 502);
    assert.deepStrictEqual(r.json, { hata: d[1] });
    assert.ok(r.govde.indexOf(ENV.GITHUB_TOKEN) < 0);
    assert.ok(hataKayitlari.length > 0, 'hata kaydi yazilmali');
    hataKayitlari.forEach(function (k) { assert.ok(k.indexOf(ENV.GITHUB_TOKEN) < 0, 'kayitta token var'); });
  }
  const g = sahteGithub({ agHatasi: true });
  sessizHata();
  let r;
  try {
    r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: {} } }, cerez: oturumCerezi() }), githubAyari(g));
  } finally { hataAc(); }
  assert.strictEqual(r.statusCode, 502);
  assert.match(r.json.hata, /ulaşılamadı/);
});

test('yayinla: gecersiz GITHUB_DEPO ayari', async function () {
  const g = sahteGithub();
  const ayar = ortak.vercelAyari(Object.assign({ GITHUB_DEPO: 'gecersiz depo/../x' }, ENV), { fetch: g.fetch });
  const r = await cagir(ortak.yayinlaIsle, sahteIstek('POST', { body: { dosyalar: { tema: {} } }, cerez: oturumCerezi() }), ayar);
  assert.strictEqual(r.statusCode, 500);
  assert.match(r.json.hata, /GITHUB_DEPO/);
  assert.strictEqual(g.istekler.length, 0);
});

/* =====================================================================
   5) Yerel önizleme sunucusu (geçici klasörde)
   ===================================================================== */

function istekAt(kapi, yontem, yol, secenek) {
  const s = secenek || {};
  return new Promise(function (coz, reddet) {
    const govde = s.govde === undefined ? null : (typeof s.govde === 'string' ? s.govde : JSON.stringify(s.govde));
    const basliklar = Object.assign({ host: '127.0.0.1:' + kapi }, s.basliklar || {});
    if (govde !== null && !basliklar['content-type']) basliklar['content-type'] = 'application/json';
    if (govde !== null) basliklar['content-length'] = Buffer.byteLength(govde);
    const r = http.request({ host: '127.0.0.1', port: kapi, method: yontem, path: yol, headers: basliklar }, function (c) {
      const parcalar = [];
      c.on('data', function (p) { parcalar.push(p); });
      c.on('end', function () {
        const metin = Buffer.concat(parcalar).toString('utf8');
        let json = null;
        try { json = JSON.parse(metin); } catch (e) { /* metin */ }
        coz({ durum: c.statusCode, basliklar: c.headers, metin: metin, json: json });
      });
    });
    r.on('error', reddet);
    if (govde !== null) r.write(govde);
    r.end();
  });
}

function dosyaOzeti(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }

test('yerel sunucu: gecici klasorde uctan uca', async function () {
  const gercekVeri = fs.readdirSync(path.join(KOK, 'veri')).filter(function (f) { return f.endsWith('.js'); });
  const onceki = {};
  gercekVeri.forEach(function (f) { onceki[f] = dosyaOzeti(path.join(KOK, 'veri', f)); });

  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'rehber-test-'));
  let sunucu;
  try {
    fs.mkdirSync(path.join(gecici, 'veri'));
    gercekVeri.forEach(function (f) { fs.copyFileSync(path.join(KOK, 'veri', f), path.join(gecici, 'veri', f)); });
    fs.writeFileSync(path.join(gecici, 'index.html'), '<!doctype html><title>t</title>');
    fs.mkdirSync(path.join(gecici, 'api'));
    fs.writeFileSync(path.join(gecici, 'api', 'gizli.js'), 'gizli');
    fs.mkdirSync(path.join(gecici, 'yedek'));
    fs.mkdirSync(path.join(gecici, '.git'));
    fs.writeFileSync(path.join(gecici, '.git', 'config'), 'gizli');
    fs.mkdirSync(path.join(gecici, 'assets', 'logo'), { recursive: true });
    fs.writeFileSync(path.join(gecici, 'assets', 'logo', 'eski.png'), pngVerisi());
    fs.writeFileSync(path.join(gecici, 'assets', 'logo', 'resim.webp'), webpVerisi());

    sunucu = await yerel.baslat({ kok: gecici, kapi: 0, sifre: 'yerel-test', sessiz: true, bekleme: 0 });
    const kapi = sunucu.kapi;
    assert.strictEqual(sunucu.address().address, '127.0.0.1');

    // statik dosyalar
    let r = await istekAt(kapi, 'GET', '/');
    assert.strictEqual(r.durum, 200);
    assert.match(r.basliklar['content-type'], /text\/html/);
    r = await istekAt(kapi, 'GET', '/veri/site.js');
    assert.strictEqual(r.durum, 200);
    assert.match(r.basliklar['content-type'], /text\/javascript/);
    r = await istekAt(kapi, 'GET', '/assets/logo/resim.webp');
    assert.strictEqual(r.basliklar['content-type'], 'image/webp');
    assert.strictEqual(r.basliklar['access-control-allow-origin'], undefined, 'CORS basligi olmamali');
    for (const y of ['/api/gizli.js', '/API/gizli.js', '/api./gizli.js', '/.git/config', '/%2e%2e/%2e%2e/Windows/win.ini',
      '/veri/..%2f..%2fyerel-sunucu.js', '/yedek/', '/test/api.test.js', '/veri/site.js%00.png', '/veri/site.js::$DATA']) {
      r = await istekAt(kapi, 'GET', y);
      assert.ok(r.durum === 404 || r.durum === 400, y + ' -> ' + r.durum);
    }

    // başka host (DNS rebinding) reddedilir
    r = await istekAt(kapi, 'GET', '/api/oturum', { basliklar: { host: 'kotu.example:' + kapi } });
    assert.strictEqual(r.durum, 403);

    // oturum
    r = await istekAt(kapi, 'GET', '/api/oturum');
    assert.strictEqual(r.durum, 200);
    assert.strictEqual(r.json.giris, false);
    assert.deepStrictEqual(r.json.kurulum, { sifre: true, token: true });
    assert.strictEqual(r.json.dal, 'main');
    assert.strictEqual(r.basliklar['cache-control'], 'no-store');

    // giriş: JSON olmayan, yanlış, başka site, doğru
    r = await istekAt(kapi, 'POST', '/api/giris', { govde: 'sifre=yerel-test', basliklar: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.strictEqual(r.durum, 415);
    r = await istekAt(kapi, 'POST', '/api/cikis', { govde: '', basliklar: { 'content-type': 'text/plain' } });
    assert.strictEqual(r.durum, 415);
    r = await istekAt(kapi, 'POST', '/api/giris', { govde: { sifre: 'yanlis' } });
    assert.strictEqual(r.durum, 401);
    assert.strictEqual(r.json.hata, 'Şifre yanlış.');
    r = await istekAt(kapi, 'POST', '/api/giris', { govde: { sifre: 'yerel-test' }, basliklar: { origin: 'https://kotu.example' } });
    assert.strictEqual(r.durum, 403);
    r = await istekAt(kapi, 'POST', '/api/giris', { govde: { sifre: 'yerel-test' }, basliklar: { origin: 'http://127.0.0.1:' + kapi } });
    assert.strictEqual(r.durum, 200);
    const cerez = r.basliklar['set-cookie'][0];
    assert.match(cerez, /^rehber_oturum=[^;]+; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200$/);
    assert.ok(cerez.indexOf('Secure') < 0, 'yerelde Secure olmamali');
    const cerezBasligi = cerez.split(';')[0];

    r = await istekAt(kapi, 'GET', '/api/oturum', { basliklar: { cookie: cerezBasligi } });
    assert.strictEqual(r.json.giris, true);
    assert.strictEqual(r.json.yerel, true);

    // yayınla: oturumsuz 401
    r = await istekAt(kapi, 'POST', '/api/yayinla', { govde: { dosyalar: { tema: {} } } });
    assert.strictEqual(r.durum, 401);
    // yayınla: hatalı yol 400
    r = await istekAt(kapi, 'POST', '/api/yayinla', { govde: { silinecek: ['../veri/site.js'] }, basliklar: { cookie: cerezBasligi } });
    assert.strictEqual(r.durum, 400);

    const eskiSite = fs.readFileSync(path.join(gecici, 'veri', 'site.js'), 'utf8');
    const yeniSite = { ad: 'Yerel Test', menü: ['a'] };
    r = await istekAt(kapi, 'POST', '/api/yayinla', {
      basliklar: { cookie: cerezBasligi },
      govde: {
        dosyalar: { site: yeniSite },
        varliklar: [{ yol: 'assets/gorsel/napkin.png', veri: pngVerisi(100).toString('base64') }],
        silinecek: ['assets/logo/eski.png', 'assets/logo/yok.png']
      }
    });
    assert.strictEqual(r.durum, 200, r.metin);
    assert.strictEqual(r.json.tamam, true);
    assert.match(r.json.commit, /^yerel-/);
    assert.ok(!isNaN(Date.parse(r.json.surum)));

    const yazilan = fs.readFileSync(path.join(gecici, 'veri', 'site.js'), 'utf8');
    assert.strictEqual(yazilan, ortak.dosyaMetni('site', yeniSite));
    assert.strictEqual(fs.readFileSync(path.join(gecici, 'veri', 'surum.js'), 'utf8'), 'window.SURUM = "' + r.json.surum + '";\n');
    assert.ok(fs.readFileSync(path.join(gecici, 'assets', 'gorsel', 'napkin.png')).equals(pngVerisi(100)));
    assert.ok(!fs.existsSync(path.join(gecici, 'assets', 'logo', 'eski.png')), 'silinmeli');

    const yedekler = fs.readdirSync(path.join(gecici, 'yedek'));
    assert.strictEqual(yedekler.length, 1);
    const yedekDizin = path.join(gecici, 'yedek', yedekler[0]);
    assert.strictEqual(fs.readFileSync(path.join(yedekDizin, 'veri', 'site.js'), 'utf8'), eskiSite);
    assert.ok(fs.existsSync(path.join(yedekDizin, 'assets', 'logo', 'eski.png')), 'silinen dosya yedeklenmeli');
    assert.ok(!fs.existsSync(path.join(yedekDizin, 'veri', 'surum.js')), 'olmayan dosya yedeklenmez');
    assert.ok(!fs.readdirSync(path.join(gecici, 'veri')).some(function (f) { return f.endsWith('.tmp'); }));

    r = await istekAt(kapi, 'GET', '/veri/surum.js');
    assert.strictEqual(r.durum, 200);

    // çıkış
    r = await istekAt(kapi, 'POST', '/api/cikis', { govde: {}, basliklar: { cookie: cerezBasligi } });
    assert.strictEqual(r.durum, 200);
    assert.match(r.basliklar['set-cookie'][0], /Max-Age=0/);

    r = await istekAt(kapi, 'GET', '/api/bilinmeyen');
    assert.strictEqual(r.durum, 404);
    assert.ok(r.json && r.json.hata);
  } finally {
    if (sunucu) await new Promise(function (c) { sunucu.close(c); });
    fs.rmSync(gecici, { recursive: true, force: true });
  }

  gercekVeri.forEach(function (f) {
    assert.strictEqual(dosyaOzeti(path.join(KOK, 'veri', f)), onceki[f], 'gercek veri/' + f + ' degismemeli');
  });
  assert.ok(!fs.existsSync(path.join(KOK, 'veri', 'surum.js')) || onceki['surum.js'], 'gercek veri/surum.js olusmamali');
});

test('yerel sunucu: arguman okuma', function () {
  assert.deepStrictEqual(yerel.argumanlariOku([]), { kapi: 8731, kok: null, ac: false });
  assert.deepStrictEqual(yerel.argumanlariOku(['8800', '--ac', '--kok=C:\\x']), { kapi: 8800, kok: 'C:\\x', ac: true });
});

test('yerel sunucu ve api dosyalari git komutu calistirmaz', function () {
  for (const f of ['yerel-sunucu.js', 'api/_ortak.js', 'api/giris.js', 'api/cikis.js', 'api/oturum.js', 'api/yayinla.js']) {
    const m = fs.readFileSync(path.join(KOK, f), 'utf8');
    assert.ok(!/\bexec(Sync)?\(|git (add|commit|push|pull)/.test(m), f);
    assert.ok(!/access-control-allow/i.test(m), f + ' CORS basligi icermemeli');
  }
  for (const f of ['giris', 'cikis', 'oturum', 'yayinla']) {
    const mod = require(path.join(KOK, 'api', f + '.js'));
    assert.strictEqual(typeof mod, 'function', f);
  }
});

/* ---------- çalıştır ---------- */

(async function () {
  let basarisiz = 0;
  for (const t of testler) {
    try {
      await t.fn();
      console.log('PASS  ' + t.ad);
    } catch (e) {
      hataAc();
      basarisiz++;
      console.log('FAIL  ' + t.ad);
      console.log('      ' + String(e && e.stack ? e.stack : e).split('\n').slice(0, 6).join('\n      '));
    }
  }
  console.log('');
  console.log((testler.length - basarisiz) + '/' + testler.length + ' test gecti.');
  process.exit(basarisiz ? 1 : 0);
})();
