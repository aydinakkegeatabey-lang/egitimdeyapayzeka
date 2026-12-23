/* Yerel ÖNİZLEME sunucusu.

   Siteyi ve yönetim panelini bu bilgisayarda, canlı siteye hiçbir şey
   göndermeden denemek içindir. Canlı panel:
     https://www.egitimdeyapayzeka.tr/yonetim.html

   Başlatmak için:   node yerel-sunucu.js            (kapı 8731)
                     node yerel-sunucu.js 8732       (başka kapı)
                     node yerel-sunucu.js --ac       (açılınca paneli tarayıcıda aç)
                     node yerel-sunucu.js --kok=C:\baska\klasor
   Kök klasör REHBER_KOK ortam değişkeniyle de verilebilir.

   Şifre: ADMIN_SIFRE ortam değişkeni; tanımlı değilse "yerel".
   Panelde "Yayınla" dendiğinde dosyalar GitHub'a değil, bu klasöre yazılır
   (aynı doğrulama kurallarıyla). Değişen dosyaların önceki hâli önce
   yedek/<tarih-saat>/ klasörüne kopyalanır. Bu sunucu hiçbir git komutu çalıştırmaz.
   Yalnızca 127.0.0.1 adresini dinler; başka bilgisayarlardan erişilemez. */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ortak = require('./api/_ortak');

const VARSAYILAN_KAPI = 8731;
const CANLI_PANEL = 'https://www.egitimdeyapayzeka.tr/yonetim.html';

const TIPLER = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf'
};

/* Tarayıcıya hiç gösterilmeyen klasörler (ilk yol parçası). */
const ENGELLI_KLASOR = new Set(['api', 'test', 'yedek', 'node_modules']);

/* ---------- komut satırı ---------- */

function argumanlariOku(argv) {
  const sonuc = { kapi: VARSAYILAN_KAPI, kok: null, ac: false };
  argv.forEach(function (a) {
    if (/^\d+$/.test(a)) sonuc.kapi = Number(a);
    else if (a === '--ac') sonuc.ac = true;
    else if (a.indexOf('--kok=') === 0) sonuc.kok = a.slice(6);
  });
  return sonuc;
}

/* ---------- yardımcılar ---------- */

function zamanDamgasi(t) {
  const d = t || new Date();
  const iki = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + iki(d.getMonth() + 1) + '-' + iki(d.getDate()) + '_' +
    iki(d.getHours()) + '-' + iki(d.getMinutes()) + '-' + iki(d.getSeconds());
}

function guvenliYaz(tamYol, veri) {
  fs.mkdirSync(path.dirname(tamYol), { recursive: true });
  const gecici = tamYol + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(gecici, veri);
  fs.renameSync(gecici, tamYol);
}

function dosyaVarMi(tamYol) {
  try {
    return fs.statSync(tamYol).isFile();
  } catch (e) {
    return false;
  }
}

/* Panelin "Yayınla" isteğini yerel klasöre uygular. */
function yerelYayinci(kok, kayit) {
  let kuyruk = Promise.resolve();
  return function (plan) {
    const is = kuyruk.then(function () {
      const damga = zamanDamgasi(plan.tarih);
      let yedekDizin = path.join(kok, 'yedek', damga);
      for (let i = 2; fs.existsSync(yedekDizin); i++) yedekDizin = path.join(kok, 'yedek', damga + '_' + i);

      const yazilacak = plan.dosyalar.map(function (d) { return { yol: d.yol, veri: Buffer.from(d.metin, 'utf8') }; })
        .concat(plan.varliklar.map(function (v) { return { yol: v.yol, veri: v.icerik }; }));
      const dokunulan = yazilacak.map(function (y) { return y.yol; }).concat(plan.silinecek);

      // 1) Önceki sürümleri yedekle
      let yedeklenen = 0;
      dokunulan.forEach(function (yol) {
        const tam = path.join(kok, yol);
        if (!dosyaVarMi(tam)) return;
        const hedef = path.join(yedekDizin, yol);
        fs.mkdirSync(path.dirname(hedef), { recursive: true });
        fs.copyFileSync(tam, hedef);
        yedeklenen++;
      });

      // 2) Yeni dosyaları yaz
      yazilacak.forEach(function (y) { guvenliYaz(path.join(kok, y.yol), y.veri); });

      // 3) Silinecekleri sil (olmayan dosya atlanır)
      let silinen = 0;
      plan.silinecek.forEach(function (yol) {
        const tam = path.join(kok, yol);
        if (dosyaVarMi(tam)) {
          fs.unlinkSync(tam);
          silinen++;
        }
      });

      kayit('Yerel yayın: ' + yazilacak.length + ' dosya yazıldı, ' + silinen + ' dosya silindi' +
        (yedeklenen ? ', yedek: ' + path.relative(kok, yedekDizin) : '') + '. (Canlı siteye GÖNDERİLMEDİ.)');
      return { commit: 'yerel-' + path.basename(yedekDizin) };
    });
    kuyruk = is.catch(function () {});
    return is;
  };
}

function metinGonder(res, kod, metin) {
  res.statusCode = kod;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(metin);
}

/* Statik dosya sunumu: "..", gizli dosyalar ve engelli klasörler reddedilir. */
function statikSun(req, res, kok) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return metinGonder(res, 405, 'Izin verilmeyen yontem');
  let yol;
  try {
    yol = decodeURIComponent(new URL(req.url, 'http://yerel').pathname);
  } catch (e) {
    return metinGonder(res, 400, 'Gecersiz adres');
  }
  if (yol.indexOf('\0') >= 0 || yol.indexOf('\\') >= 0) return metinGonder(res, 400, 'Gecersiz adres');

  const parcalar = yol.split('/').filter(Boolean);
  const uygunsuz = parcalar.some(function (p) {
    return p.charAt(0) === '.' || /[:*?"<>|~]/.test(p) || /[. ]$/.test(p);
  });
  if (uygunsuz) return metinGonder(res, 404, 'Bulunamadi');
  if (parcalar.length && ENGELLI_KLASOR.has(parcalar[0].toLowerCase())) return metinGonder(res, 404, 'Bulunamadi');

  let tam = path.resolve(kok, parcalar.join(path.sep));
  if (tam !== kok && tam.indexOf(kok + path.sep) !== 0) return metinGonder(res, 404, 'Bulunamadi');

  fs.stat(tam, function (hata, bilgi) {
    if (!hata && bilgi.isDirectory()) {
      tam = path.join(tam, 'index.html');
      return fs.stat(tam, function (h2, b2) { gonder(h2, b2); });
    }
    gonder(hata, bilgi);
  });

  function gonder(hata, bilgi) {
    if (hata || !bilgi.isFile()) return metinGonder(res, 404, 'Bulunamadi');
    res.statusCode = 200;
    res.setHeader('content-type', TIPLER[path.extname(tam).toLowerCase()] || 'application/octet-stream');
    res.setHeader('content-length', bilgi.size);
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    if (req.method === 'HEAD') return res.end();
    const akis = fs.createReadStream(tam);
    akis.on('error', function () { res.destroy(); });
    akis.pipe(res);
  }
}

/* ---------- sunucu ---------- */

/* secenek: { kok, kapi, sifre, ac, sessiz, bekleme }
   Dinlemeye başlayınca http.Server ile çözülür. */
function baslat(secenek) {
  const s = secenek || {};
  const kok = path.resolve(s.kok || process.env.REHBER_KOK || __dirname);
  const kapi = typeof s.kapi === 'number' ? s.kapi : VARSAYILAN_KAPI;
  const ortamSifre = typeof process.env.ADMIN_SIFRE === 'string' ? process.env.ADMIN_SIFRE.trim() : '';
  const sifre = s.sifre || ortamSifre || 'yerel';
  const kayit = s.sessiz ? function () {} : function (m) { console.log('  ' + m); };

  const ayar = {
    sifre: sifre,
    token: 'yerel-onizleme-' + crypto.randomBytes(16).toString('hex'), // her açılışta oturumlar sıfırlanır
    kurulumTamam: true,
    kurulum: { sifre: true, token: true },
    depo: ortak.VARSAYILAN_DEPO,
    dal: ortak.VARSAYILAN_DAL,
    guvenli: false,
    bekleme: typeof s.bekleme === 'number' ? s.bekleme : 800,
    ek: { yerel: true },
    yayinci: yerelYayinci(kok, kayit)
  };

  let izinliHostlar = [];

  const sunucu = http.createServer(function (req, res) {
    // DNS yeniden bağlama saldırılarına karşı yalnızca yerel adresler kabul edilir.
    const host = String(req.headers.host || '').toLowerCase();
    if (izinliHostlar.indexOf(host) < 0) return metinGonder(res, 403, 'Yalnizca yerel adresten erisilebilir');

    const yol = (req.url || '/').split('?')[0];
    if (yol === '/api' || yol.indexOf('/api/') === 0) {
      if (req.method === 'POST' && !ortak.jsonIcerikMi(req)) {
        return ortak.jsonGonder(res, 415, { hata: ortak.MESAJ.icerikTuru });
      }
      if (yol === '/api/giris') return ortak.girisIsle(req, res, ayar);
      if (yol === '/api/cikis') return ortak.cikisIsle(req, res, ayar);
      if (yol === '/api/oturum') return ortak.oturumIsle(req, res, ayar);
      if (yol === '/api/yayinla') return ortak.yayinlaIsle(req, res, ayar);
      return ortak.jsonGonder(res, 404, { hata: 'Böyle bir adres yok.' });
    }
    return statikSun(req, res, kok);
  });

  return new Promise(function (coz, reddet) {
    sunucu.once('error', reddet);
    sunucu.listen(kapi, '127.0.0.1', function () {
      sunucu.removeListener('error', reddet);
      const gercekKapi = sunucu.address().port;
      izinliHostlar = ['localhost:' + gercekKapi, '127.0.0.1:' + gercekKapi];
      if (gercekKapi === 80) izinliHostlar.push('localhost', '127.0.0.1');
      sunucu.kok = kok;
      sunucu.kapi = gercekKapi;

      if (!s.sessiz) {
        console.log('');
        console.log('  Ogretmenin Yapay Zeka Rehberi - yerel onizleme');
        console.log('  -----------------------------------------------');
        console.log('  Bu sunucu yalnızca önizleme içindir; canlı siteye yayınlamaz. Canlı panel: ' + CANLI_PANEL);
        console.log('');
        console.log('  Site   : http://localhost:' + gercekKapi);
        console.log('  Panel  : http://localhost:' + gercekKapi + '/yonetim.html');
        console.log('  Klasor : ' + kok);
        if (!s.sifre && !ortamSifre) {
          console.log('');
          console.log('  Panel sifresi: yerel');
          console.log('  (Bu sifre yalnizca bu bilgisayardaki onizlemede gecerlidir; canli panelin');
          console.log('   sifresi Vercel ayarlarindaki ADMIN_SIFRE degeridir.)');
        }
        console.log('');
        console.log('  Kapatmak icin bu pencerede Ctrl + C yap.');
        console.log('');
      }

      if (s.ac) tarayicidaAc('http://localhost:' + gercekKapi + '/yonetim.html');
      coz(sunucu);
    });
  });
}

function tarayicidaAc(adres) {
  const { spawn } = require('child_process');
  let komut;
  let arg;
  if (process.platform === 'win32') { komut = 'cmd'; arg = ['/c', 'start', '', adres]; }
  else if (process.platform === 'darwin') { komut = 'open'; arg = [adres]; }
  else { komut = 'xdg-open'; arg = [adres]; }
  try {
    const c = spawn(komut, arg, { detached: true, stdio: 'ignore', windowsHide: true });
    c.on('error', function () {});
    c.unref();
  } catch (e) {
    console.log('  Tarayici acilamadi; adresi kendin ac: ' + adres);
  }
}

if (require.main === module) {
  const a = argumanlariOku(process.argv.slice(2));
  baslat({ kapi: a.kapi, kok: a.kok, ac: a.ac }).catch(function (e) {
    if (e && e.code === 'EADDRINUSE') {
      console.error('');
      console.error('  Kapi ' + a.kapi + ' kullanimda. Sunucu zaten acik olabilir; tarayicida');
      console.error('  http://localhost:' + a.kapi + '/yonetim.html adresini dene ya da baska bir kapi sec:');
      console.error('    node yerel-sunucu.js ' + (a.kapi + 1));
    } else {
      console.error('  Sunucu baslatilamadi:', e && e.message);
    }
    process.exitCode = 1;
  });
}

module.exports = { baslat, argumanlariOku, statikSun, yerelYayinci };
