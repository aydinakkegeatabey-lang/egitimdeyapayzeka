/* Yönetim panelinin sunucu tarafı için ortak yardımcılar.

   Bu dosya hem Vercel sunucusuz fonksiyonları (api/giris.js, api/cikis.js,
   api/oturum.js, api/yayinla.js) hem de yerel önizleme sunucusu
   (yerel-sunucu.js) ve testler (test/api.test.js) tarafından kullanılır.
   Adı "_" ile başladığı için Vercel bu dosyayı adres olarak yayınlamaz.

   Yalnızca Node'un kendi modülleri kullanılır (crypto ve global fetch, Node 18+). */

'use strict';

const crypto = require('crypto');

/* ---------- sabitler ---------- */

const CEREZ_ADI = 'rehber_oturum';
const OTURUM_SURESI_SN = 43200; // 12 saat
const VARSAYILAN_DEPO = 'aydinakkegeatabey-lang/egitimdeyapayzeka';
const VARSAYILAN_DAL = 'main';
const EN_BUYUK_GOVDE = 4 * 1024 * 1024;   // istek gövdesi en fazla 4 MB
const EN_BUYUK_VARLIK = 3 * 1024 * 1024;  // tek görsel en fazla 3 MB
const EN_COK_VARLIK = 20;
const EN_COK_SILME = 50;
const VARLIK_YOLU = /^assets\/(logo|gorsel|kapak|marka)\/[a-z0-9][a-z0-9._-]{0,80}\.(png|jpe?g|webp|svg|gif)$/;
const GITHUB_API = 'https://api.github.com';
const YAZAR = { name: 'Yönetim Paneli', email: 'panel@egitimdeyapayzeka.tr' };
const VARSAYILAN_MESAJ = 'Panelden güncellendi';

const MESAJ = {
  kurulum: 'Kurulum tamamlanmamış: Vercel ayarlarında ADMIN_SIFRE ve GITHUB_TOKEN tanımlı olmalı.',
  sifreYanlis: 'Şifre yanlış.',
  oturumYok: 'Oturum süresi doldu, tekrar giriş yap.',
  yontem: 'Bu adres bu şekilde kullanılamaz.',
  icerikTuru: 'İstek JSON olarak gönderilmeli (content-type: application/json).',
  kaynak: 'Bu istek başka bir siteden geldiği için reddedildi.',
  govdeBuyuk: 'Gönderilen veri çok büyük (en fazla 4 MB). Görselleri küçültüp ya da birkaç seferde yükle.',
  govdeBozuk: 'Gönderilen veri okunamadı.',
  degisiklikYok: 'Gönderilecek bir değişiklik yok.',
  beklenmeyen: 'Beklenmeyen bir hata oluştu. Biraz sonra tekrar dene.',
  githubYetki: 'GitHub anahtarı geçersiz ya da yetkisi yok.',
  githubYok: 'GitHub deposu bulunamadı.',
  githubUlasilamadi: 'GitHub\'a ulaşılamadı. Biraz sonra tekrar dene.',
  depoAyari: 'Kurulum hatalı: GITHUB_DEPO "kullanici/depo", GITHUB_DAL ise geçerli bir dal adı olmalı.'
};

/* Panelin yazabileceği veri dosyaları. Listede olmayan hiçbir anahtar kabul edilmez. */
const DOSYALAR = {
  site: {
    yol: 'veri/site.js',
    degisken: 'SITE',
    tur: 'nesne',
    baslik: '/* Sitenin genel ayarları, menü yapısı, sayfa yerleşimleri, aç/kapa anahtarları ve metinleri.\n' +
      '   Yönetim panelinden (www.egitimdeyapayzeka.tr/yonetim.html) "Sayfalar ve yerleşim" ile\n' +
      '   "Site ayarları" bölümlerinden düzenlenir. Elle değiştirirsen anahtar adlarını bozma. */'
  },
  araclar: {
    yol: 'veri/araclar.js',
    degisken: 'ARACLAR',
    tur: 'dizi',
    baslik: '/* Araç listesi. Yönetim panelinden (www.egitimdeyapayzeka.tr/yonetim.html) "Araçlar"\n' +
      '   bölümünden düzenlenir. Elle düzenleyeceksen yapıyı (anahtar adlarını) bozmamaya dikkat et. */'
  },
  gorseller: {
    yol: 'veri/gorseller.js',
    degisken: 'GORSELLER',
    tur: 'nesne',
    baslik: '/* Araç logoları ve tanıtım görselleri. Dosyalar assets/logo ve assets/gorsel klasörlerindedir.\n' +
      '   Yönetim panelinden (www.egitimdeyapayzeka.tr/yonetim.html) "Görseller" bölümünden yüklenir.\n' +
      '   Logosu olmayan araç için site, araç adının baş harfinden otomatik bir rozet çizer. */'
  },
  gorevler: {
    yol: 'veri/gorevler.js',
    degisken: 'GOREVLER',
    tur: 'dizi',
    baslik: '/* Ana sayfadaki "Yapacağın işi seç" rehberleri. Yönetim panelinden\n' +
      '   (www.egitimdeyapayzeka.tr/yonetim.html) "Görev rehberleri" bölümünden düzenlenir.\n' +
      '   "araclar" içindeki id\'ler veri/araclar.js dosyasındaki araçları gösterir. */'
  },
  rehber: {
    yol: 'veri/rehber.js',
    degisken: 'REHBER',
    tur: 'nesne',
    baslik: '/* Prompt Atölyesi, Güvenli Kullanım ve Yeni Başlayanlar sayfalarının metinleri.\n' +
      '   Yönetim panelinden (www.egitimdeyapayzeka.tr/yonetim.html) "Rehber metinleri" bölümünden düzenlenir. */'
  },
  tema: {
    yol: 'veri/tema.js',
    degisken: 'TEMA',
    tur: 'nesne',
    baslik: '/* Sitenin renkleri, yazı tipi ve köşe yuvarlaklığı.\n' +
      '   Yönetim panelinden (www.egitimdeyapayzeka.tr/yonetim.html) "Tema ve renkler" bölümünden\n' +
      '   düzenlenir; css/site.css içindeki varsayılanların üzerine yazılır. */'
  }
};
const SURUM_YOLU = 'veri/surum.js';

/* ---------- hata ve cevap ---------- */

class IstekHatasi extends Error {
  constructor(kod, hata) {
    super(hata);
    this.kod = kod;
    this.hata = hata;
  }
}

function jsonGonder(res, kod, veri, cerez) {
  res.statusCode = kod;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  if (cerez) res.setHeader('set-cookie', cerez);
  res.end(JSON.stringify(veri));
}

function bekle(ms) {
  return new Promise(function (coz) { setTimeout(coz, ms); });
}

/* ---------- şifre ve oturum ---------- */

function ozet(metin) {
  return crypto.createHash('sha256').update(String(metin), 'utf8').digest();
}

function sifreDogruMu(girilen, gercek) {
  if (typeof girilen !== 'string' || typeof gercek !== 'string' || !gercek) return false;
  return crypto.timingSafeEqual(ozet(girilen), ozet(gercek));
}

function oturumAnahtari(sifre, token) {
  return ozet('rehber-oturum|' + sifre + '|' + token);
}

function b64url(veri) {
  return Buffer.from(veri).toString('base64url');
}

function imza(yuk, anahtar) {
  return crypto.createHmac('sha256', anahtar).update(yuk, 'utf8').digest();
}

function tokenUret(anahtar, simdi) {
  const exp = (typeof simdi === 'number' ? simdi : Date.now()) + OTURUM_SURESI_SN * 1000;
  const yuk = b64url(JSON.stringify({ exp: exp }));
  return yuk + '.' + b64url(imza(yuk, anahtar));
}

function tokenDogrula(token, anahtar, simdi) {
  if (typeof token !== 'string' || token.length > 512) return false;
  const parca = token.split('.');
  if (parca.length !== 2 || !parca[0] || !parca[1]) return false;
  const beklenen = imza(parca[0], anahtar);
  const gelen = Buffer.from(parca[1], 'base64url');
  if (gelen.length !== beklenen.length) return false;
  if (!crypto.timingSafeEqual(gelen, beklenen)) return false;
  let icerik;
  try {
    icerik = JSON.parse(Buffer.from(parca[0], 'base64url').toString('utf8'));
  } catch (e) {
    return false;
  }
  const an = typeof simdi === 'number' ? simdi : Date.now();
  return !!icerik && typeof icerik.exp === 'number' && icerik.exp > an;
}

function cerezleriAyristir(baslik) {
  const sonuc = {};
  if (typeof baslik !== 'string') return sonuc;
  baslik.split(';').forEach(function (parca) {
    const i = parca.indexOf('=');
    if (i < 0) return;
    const ad = parca.slice(0, i).trim();
    let deger = parca.slice(i + 1).trim();
    if (!ad || Object.prototype.hasOwnProperty.call(sonuc, ad)) return;
    try { deger = decodeURIComponent(deger); } catch (e) { /* olduğu gibi kalsın */ }
    sonuc[ad] = deger;
  });
  return sonuc;
}

function cerezOlustur(token, guvenli) {
  return CEREZ_ADI + '=' + token + '; HttpOnly' + (guvenli ? '; Secure' : '') +
    '; SameSite=Strict; Path=/; Max-Age=' + OTURUM_SURESI_SN;
}

function cerezSil(guvenli) {
  return CEREZ_ADI + '=; HttpOnly' + (guvenli ? '; Secure' : '') + '; SameSite=Strict; Path=/; Max-Age=0';
}

function oturumAcikMi(req, ayar) {
  if (!ayar.kurulumTamam) return false;
  const cerezler = cerezleriAyristir(req.headers && req.headers.cookie);
  const token = cerezler[CEREZ_ADI];
  if (!token) return false;
  return tokenDogrula(token, oturumAnahtari(ayar.sifre, ayar.token), simdiAl(ayar));
}

function simdiAl(ayar) {
  return ayar && typeof ayar.simdi === 'function' ? ayar.simdi() : Date.now();
}

/* ---------- istek denetimleri ---------- */

function baslik(req, ad) {
  const d = req.headers ? req.headers[ad] : undefined;
  return Array.isArray(d) ? d[0] : d;
}

function jsonIcerikMi(req) {
  const tur = String(baslik(req, 'content-type') || '').split(';')[0].trim().toLowerCase();
  return tur === 'application/json';
}

/* Tarayıcı Origin başlığı gönderdiyse, isteğin geldiği adresin bu sunucu ile aynı olması gerekir. */
function kaynakUygunMu(req) {
  const kaynak = baslik(req, 'origin');
  if (!kaynak) return true;
  if (kaynak === 'null') return false;
  const sunucu = String(baslik(req, 'x-forwarded-host') || baslik(req, 'host') || '').split(',')[0].trim().toLowerCase();
  try {
    return new URL(kaynak).host.toLowerCase() === sunucu;
  } catch (e) {
    return false;
  }
}

function yontemDenetle(req, yontem) {
  if (req.method !== yontem) throw new IstekHatasi(405, MESAJ.yontem);
}

function postDenetle(req) {
  yontemDenetle(req, 'POST');
  if (!kaynakUygunMu(req)) throw new IstekHatasi(403, MESAJ.kaynak);
}

function jsonCoz(metin) {
  if (!metin || !metin.trim()) return {};
  try {
    return JSON.parse(metin);
  } catch (e) {
    throw new IstekHatasi(400, MESAJ.govdeBozuk);
  }
}

/* İstek gövdesini okur. Vercel JSON gövdeyi req.body içine hazır koyar; yerel sunucuda
   akıştan okunur. Gövde EN_BUYUK_GOVDE baytı geçerse 413 döner. */
async function govdeOku(req, sinir) {
  const enFazla = sinir || EN_BUYUK_GOVDE;
  const uzunluk = Number(baslik(req, 'content-length'));
  if (uzunluk > enFazla) throw new IstekHatasi(413, MESAJ.govdeBuyuk);

  let hazir;
  try {
    hazir = req.body;
  } catch (e) {
    throw new IstekHatasi(400, MESAJ.govdeBozuk);
  }

  if (hazir !== undefined && hazir !== null) {
    if (Buffer.isBuffer(hazir)) {
      if (hazir.length > enFazla) throw new IstekHatasi(413, MESAJ.govdeBuyuk);
      return jsonCoz(hazir.toString('utf8'));
    }
    if (typeof hazir === 'string') {
      if (Buffer.byteLength(hazir, 'utf8') > enFazla) throw new IstekHatasi(413, MESAJ.govdeBuyuk);
      return jsonCoz(hazir);
    }
    if (typeof hazir === 'object') {
      if (!uzunluk && Buffer.byteLength(JSON.stringify(hazir), 'utf8') > enFazla) {
        throw new IstekHatasi(413, MESAJ.govdeBuyuk);
      }
      return hazir;
    }
    throw new IstekHatasi(400, MESAJ.govdeBozuk);
  }

  if (req.readableEnded || typeof req.on !== 'function') return {};

  const metin = await new Promise(function (coz, reddet) {
    const parcalar = [];
    let toplam = 0;
    let bitti = false;
    const zamanlayici = setTimeout(function () {
      if (bitti) return;
      bitti = true;
      reddet(new IstekHatasi(400, MESAJ.govdeBozuk));
    }, 15000);
    req.on('data', function (p) {
      if (bitti) return;
      toplam += p.length;
      if (toplam > enFazla) {
        bitti = true;
        clearTimeout(zamanlayici);
        reddet(new IstekHatasi(413, MESAJ.govdeBuyuk));
        if (typeof req.resume === 'function') req.resume();
        return;
      }
      parcalar.push(p);
    });
    req.on('end', function () {
      if (bitti) return;
      bitti = true;
      clearTimeout(zamanlayici);
      coz(Buffer.concat(parcalar).toString('utf8'));
    });
    req.on('error', function () {
      if (bitti) return;
      bitti = true;
      clearTimeout(zamanlayici);
      reddet(new IstekHatasi(400, MESAJ.govdeBozuk));
    });
  });
  return jsonCoz(metin);
}

/* ---------- dosya metinleri ve doğrulama ---------- */

function dosyaMetni(anahtar, deger) {
  const bilgi = DOSYALAR[anahtar];
  if (!bilgi) throw new Error('Bilinmeyen dosya anahtarı: ' + anahtar);
  return bilgi.baslik + '\nwindow.' + bilgi.degisken + ' = ' + JSON.stringify(deger, null, 2) + ';\n';
}

function surumMetni(iso) {
  return 'window.SURUM = ' + JSON.stringify(iso) + ';\n';
}

function duzNesneMi(d) {
  return d !== null && typeof d === 'object' && !Array.isArray(d);
}

function icerikUzantiylaUyumluMu(yol, b) {
  const uzanti = yol.slice(yol.lastIndexOf('.') + 1);
  if (uzanti === 'png') return b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG';
  if (uzanti === 'jpg' || uzanti === 'jpeg') return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (uzanti === 'gif') return b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8';
  if (uzanti === 'webp') return b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';
  if (uzanti === 'svg') return /<svg[\s>]/i.test(b.toString('utf8'));
  return false;
}

/* SVG dosyaları sitenin kendi adresinden açılabildiği için içlerinde betik olmamalı. */
function svgGuvenliMi(b) {
  const metin = b.toString('utf8');
  return !/<script|<foreignobject|javascript:|\son[a-z]+\s*=/i.test(metin);
}

/* Paneldeki isteği doğrular ve yazılacak dosyaların listesini çıkarır.
   Hatalı istekte IstekHatasi(400) fırlatır. */
function planHazirla(govde, tarih) {
  if (!duzNesneMi(govde)) throw new IstekHatasi(400, MESAJ.govdeBozuk);
  const an = tarih instanceof Date ? tarih : new Date();
  const surum = an.toISOString();

  const izinliAlanlar = ['dosyalar', 'varliklar', 'silinecek', 'mesaj'];
  Object.keys(govde).forEach(function (k) {
    if (izinliAlanlar.indexOf(k) < 0) throw new IstekHatasi(400, 'Tanınmayan alan: "' + k + '".');
  });

  const dosyalar = [];
  if (govde.dosyalar !== undefined && govde.dosyalar !== null) {
    if (!duzNesneMi(govde.dosyalar)) throw new IstekHatasi(400, '"dosyalar" bir nesne olmalı.');
    Object.keys(govde.dosyalar).forEach(function (anahtar) {
      const bilgi = Object.prototype.hasOwnProperty.call(DOSYALAR, anahtar) ? DOSYALAR[anahtar] : null;
      if (!bilgi) throw new IstekHatasi(400, 'Bu dosya panelden değiştirilemez: "' + anahtar + '".');
      const deger = govde.dosyalar[anahtar];
      const uygun = bilgi.tur === 'dizi' ? Array.isArray(deger) : duzNesneMi(deger);
      if (!uygun) {
        throw new IstekHatasi(400, '"' + anahtar + '" verisi ' + (bilgi.tur === 'dizi' ? 'bir liste' : 'bir nesne') + ' olmalı.');
      }
      dosyalar.push({ anahtar: anahtar, yol: bilgi.yol, metin: dosyaMetni(anahtar, deger) });
    });
  }

  const varliklar = [];
  const gorulen = new Set();
  if (govde.varliklar !== undefined && govde.varliklar !== null) {
    if (!Array.isArray(govde.varliklar)) throw new IstekHatasi(400, '"varliklar" bir liste olmalı.');
    if (govde.varliklar.length > EN_COK_VARLIK) {
      throw new IstekHatasi(400, 'Tek seferde en fazla ' + EN_COK_VARLIK + ' görsel yüklenebilir.');
    }
    govde.varliklar.forEach(function (v) {
      if (!duzNesneMi(v) || typeof v.yol !== 'string' || typeof v.veri !== 'string') {
        throw new IstekHatasi(400, 'Görsel bilgisi eksik (yol ve veri gerekli).');
      }
      if (!VARLIK_YOLU.test(v.yol)) {
        throw new IstekHatasi(400, 'Görsel adı ya da klasörü uygun değil: "' + v.yol.slice(0, 120) +
          '". Dosya adı küçük harf, rakam, nokta, tire ve alt çizgiden oluşmalı.');
      }
      if (gorulen.has(v.yol)) throw new IstekHatasi(400, 'Aynı görsel iki kez gönderildi: "' + v.yol + '".');
      gorulen.add(v.yol);
      if (/^data:/i.test(v.veri)) {
        throw new IstekHatasi(400, 'Görsel verisi "data:" öneki olmadan gönderilmeli: "' + v.yol + '".');
      }
      const b64 = v.veri.replace(/\s+/g, '');
      if (!b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
        throw new IstekHatasi(400, 'Görsel verisi bozuk: "' + v.yol + '".');
      }
      if (Math.floor(b64.length / 4) * 3 > EN_BUYUK_VARLIK + 3) {
        throw new IstekHatasi(400, 'Görsel çok büyük (en fazla 3 MB): "' + v.yol + '".');
      }
      const icerik = Buffer.from(b64, 'base64');
      if (icerik.length > EN_BUYUK_VARLIK) {
        throw new IstekHatasi(400, 'Görsel çok büyük (en fazla 3 MB): "' + v.yol + '".');
      }
      if (!icerikUzantiylaUyumluMu(v.yol, icerik)) {
        throw new IstekHatasi(400, 'Dosyanın içeriği uzantısıyla uyuşmuyor: "' + v.yol + '".');
      }
      if (/\.svg$/.test(v.yol) && !svgGuvenliMi(icerik)) {
        throw new IstekHatasi(400, 'Bu SVG dosyası betik içerdiği için yüklenemez: "' + v.yol + '".');
      }
      varliklar.push({ yol: v.yol, b64: icerik.toString('base64'), icerik: icerik });
    });
  }

  const silinecek = [];
  if (govde.silinecek !== undefined && govde.silinecek !== null) {
    if (!Array.isArray(govde.silinecek)) throw new IstekHatasi(400, '"silinecek" bir liste olmalı.');
    if (govde.silinecek.length > EN_COK_SILME) {
      throw new IstekHatasi(400, 'Tek seferde en fazla ' + EN_COK_SILME + ' dosya silinebilir.');
    }
    govde.silinecek.forEach(function (yol) {
      if (typeof yol !== 'string' || !VARLIK_YOLU.test(yol)) {
        throw new IstekHatasi(400, 'Bu dosya silinemez: "' + String(yol).slice(0, 120) + '".');
      }
      if (gorulen.has(yol)) throw new IstekHatasi(400, 'Aynı dosya hem yükleniyor hem siliniyor: "' + yol + '".');
      if (silinecek.indexOf(yol) < 0) silinecek.push(yol);
    });
  }

  if (!dosyalar.length && !varliklar.length && !silinecek.length) {
    throw new IstekHatasi(400, MESAJ.degisiklikYok);
  }

  let mesaj = typeof govde.mesaj === 'string' ? govde.mesaj.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!mesaj) mesaj = VARSAYILAN_MESAJ;

  dosyalar.push({ anahtar: 'surum', yol: SURUM_YOLU, metin: surumMetni(surum) });

  return { dosyalar: dosyalar, varliklar: varliklar, silinecek: silinecek, mesaj: mesaj, surum: surum, tarih: an };
}

/* ---------- GitHub'a tek commit ile yazma ---------- */

class GithubHatasi extends Error {
  constructor(durum, adim) {
    super('GitHub ' + adim + ' -> ' + durum);
    this.durum = durum;
    this.adim = adim;
  }
}

function githubMesaji(durum) {
  if (durum === 401 || durum === 403) return MESAJ.githubYetki;
  if (durum === 404) return MESAJ.githubYok;
  if (!durum) return MESAJ.githubUlasilamadi;
  return 'GitHub\'a yazılamadı (kod ' + durum + ').';
}

function depoGecerliMi(depo) {
  return typeof depo === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(depo) && depo.indexOf('..') < 0;
}

function dalGecerliMi(dal) {
  return typeof dal === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/.test(dal) &&
    dal.indexOf('..') < 0 && !/\/$|\.lock$/.test(dal);
}

async function havuz(isler, esZamanli, fn) {
  const sonuc = new Array(isler.length);
  let sira = 0;
  async function calis() {
    while (sira < isler.length) {
      const i = sira++;
      sonuc[i] = await fn(isler[i], i);
    }
  }
  const calisanlar = [];
  for (let k = 0; k < Math.min(esZamanli, isler.length); k++) calisanlar.push(calis());
  await Promise.all(calisanlar);
  return sonuc;
}

/* plan: planHazirla çıktısı. secenek: { token, depo, dal, fetch }.
   Tüm değişiklikleri Git Data API ile TEK commit olarak dala yazar. */
async function githubaYaz(plan, secenek) {
  const token = secenek.token;
  const depo = secenek.depo || VARSAYILAN_DEPO;
  const dal = secenek.dal || VARSAYILAN_DAL;
  const getir = secenek.fetch || (typeof fetch === 'function' ? fetch : null);
  if (!getir) throw new Error('fetch bulunamadı (Node 18+ gerekir).');
  if (!depoGecerliMi(depo) || !dalGecerliMi(dal)) throw new IstekHatasi(500, MESAJ.depoAyari);

  const kokYol = '/repos/' + depo;
  const dalYolu = dal.split('/').map(encodeURIComponent).join('/');

  function gizle(m) {
    return token ? m.split(token).join('***') : m;
  }

  async function istek(yontem, yol, govde, adim) {
    let cevap;
    try {
      cevap = await getir(GITHUB_API + yol, {
        method: yontem,
        headers: {
          authorization: 'Bearer ' + token,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'egitimdeyapayzeka-yonetim-paneli',
          'content-type': 'application/json'
        },
        body: govde === undefined ? undefined : JSON.stringify(govde)
      });
    } catch (e) {
      console.error('GitHub isteği gönderilemedi (' + yontem + ' ' + yol + '):', e && e.message);
      throw new GithubHatasi(0, adim);
    }
    const metin = await cevap.text();
    if (cevap.status < 200 || cevap.status >= 300) {
      console.error('GitHub hatası: ' + yontem + ' ' + yol + ' -> ' + cevap.status + ' ' +
        gizle(String(metin || '').slice(0, 300)));
      throw new GithubHatasi(cevap.status, adim);
    }
    try {
      return metin ? JSON.parse(metin) : {};
    } catch (e) {
      console.error('GitHub cevabı okunamadı: ' + yontem + ' ' + yol);
      throw new GithubHatasi(502, adim);
    }
  }

  /* Blob'lar içerikle adreslendiği için yeniden denemede tekrar oluşturulmaz. */
  const bloblar = await havuz(
    plan.dosyalar.map(function (d) { return { yol: d.yol, content: d.metin, encoding: 'utf-8' }; })
      .concat(plan.varliklar.map(function (v) { return { yol: v.yol, content: v.b64, encoding: 'base64' }; })),
    4,
    async function (b) {
      const c = await istek('POST', kokYol + '/git/blobs', { content: b.content, encoding: b.encoding }, 'blob');
      return { path: b.yol, mode: '100644', type: 'blob', sha: c.sha };
    }
  );

  /* Silinecek dosyalardan gerçekten var olanları bulur (eksik olan atlanır). */
  async function mevcutSilinecekler(agacSha) {
    if (!plan.silinecek.length) return [];
    const onbellek = {};
    async function agacGetir(sha) {
      if (!onbellek[sha]) onbellek[sha] = await istek('GET', kokYol + '/git/trees/' + sha, undefined, 'tree-oku');
      return onbellek[sha];
    }
    async function bul(yol) {
      const parcalar = yol.split('/');
      let sha = agacSha;
      for (let i = 0; i < parcalar.length; i++) {
        const agac = await agacGetir(sha);
        const girdi = (agac.tree || []).find(function (g) { return g.path === parcalar[i]; });
        if (!girdi) return false;
        const sonParca = i === parcalar.length - 1;
        if (sonParca) return girdi.type === 'blob';
        if (girdi.type !== 'tree') return false;
        sha = girdi.sha;
      }
      return false;
    }
    const sonuc = [];
    for (const yol of plan.silinecek) {
      if (await bul(yol)) sonuc.push(yol);
    }
    return sonuc;
  }

  async function dene() {
    const ref = await istek('GET', kokYol + '/git/ref/heads/' + dalYolu, undefined, 'ref-oku');
    const basSha = ref && ref.object && ref.object.sha;
    const basCommit = await istek('GET', kokYol + '/git/commits/' + basSha, undefined, 'commit-oku');
    const tabanAgac = basCommit && basCommit.tree && basCommit.tree.sha;
    const silinen = await mevcutSilinecekler(tabanAgac);
    const girdiler = bloblar.concat(silinen.map(function (yol) {
      return { path: yol, mode: '100644', type: 'blob', sha: null };
    }));
    const agac = await istek('POST', kokYol + '/git/trees', { base_tree: tabanAgac, tree: girdiler }, 'tree-yaz');
    const commit = await istek('POST', kokYol + '/git/commits', {
      message: plan.mesaj,
      tree: agac.sha,
      parents: [basSha],
      author: { name: YAZAR.name, email: YAZAR.email, date: plan.tarih.toISOString() }
    }, 'commit-yaz');
    await istek('PATCH', kokYol + '/git/refs/heads/' + dalYolu, { sha: commit.sha, force: false }, 'ref-yaz');
    return { commit: commit.sha };
  }

  try {
    return await dene();
  } catch (e) {
    if (e instanceof GithubHatasi && e.durum === 422 && e.adim === 'ref-yaz') {
      console.error('Dal bu sırada ilerlemiş; yayın bir kez daha deneniyor.');
      return await dene();
    }
    throw e;
  }
}

/* ---------- ayarlar ---------- */

function ortamDegeri(env, ad) {
  const d = env[ad];
  return typeof d === 'string' ? d.trim() : '';
}

/* Vercel ortam değişkenlerinden ayar nesnesi kurar. */
function vercelAyari(env, ekler) {
  const e = env || process.env;
  const sifre = ortamDegeri(e, 'ADMIN_SIFRE');
  const token = ortamDegeri(e, 'GITHUB_TOKEN');
  const depo = ortamDegeri(e, 'GITHUB_DEPO') || VARSAYILAN_DEPO;
  const dal = ortamDegeri(e, 'GITHUB_DAL') || VARSAYILAN_DAL;
  const getir = ekler && ekler.fetch;
  return Object.assign({
    sifre: sifre,
    token: token,
    kurulumTamam: !!(sifre && token),
    kurulum: { sifre: !!sifre, token: !!token },
    depo: depo,
    dal: dal,
    guvenli: true,
    bekleme: 800,
    yayinci: function (plan) {
      return githubaYaz(plan, { token: token, depo: depo, dal: dal, fetch: getir });
    }
  }, ekler || {});
}

/* ---------- uç noktalar ---------- */

function hataYonet(res, e) {
  if (e instanceof IstekHatasi) return jsonGonder(res, e.kod, { hata: e.hata });
  if (e instanceof GithubHatasi) return jsonGonder(res, 502, { hata: githubMesaji(e.durum) });
  console.error('Beklenmeyen hata:', e && e.stack ? e.stack : e);
  return jsonGonder(res, 500, { hata: MESAJ.beklenmeyen });
}

async function girisIsle(req, res, ayar) {
  try {
    postDenetle(req);
    if (!ayar.kurulumTamam) throw new IstekHatasi(503, MESAJ.kurulum);
    if (!jsonIcerikMi(req)) throw new IstekHatasi(415, MESAJ.icerikTuru);
    const govde = await govdeOku(req, 16 * 1024);
    const girilen = duzNesneMi(govde) ? govde.sifre : undefined;
    if (!sifreDogruMu(girilen, ayar.sifre)) {
      await bekle(typeof ayar.bekleme === 'number' ? ayar.bekleme : 800);
      throw new IstekHatasi(401, MESAJ.sifreYanlis);
    }
    const token = tokenUret(oturumAnahtari(ayar.sifre, ayar.token), simdiAl(ayar));
    return jsonGonder(res, 200, { tamam: true }, cerezOlustur(token, ayar.guvenli));
  } catch (e) {
    return hataYonet(res, e);
  }
}

async function cikisIsle(req, res, ayar) {
  try {
    postDenetle(req);
    return jsonGonder(res, 200, { tamam: true }, cerezSil(ayar.guvenli));
  } catch (e) {
    return hataYonet(res, e);
  }
}

async function oturumIsle(req, res, ayar) {
  try {
    yontemDenetle(req, 'GET');
    return jsonGonder(res, 200, Object.assign({
      giris: oturumAcikMi(req, ayar),
      kurulum: { sifre: !!ayar.kurulum.sifre, token: !!ayar.kurulum.token },
      depo: ayar.depo,
      dal: ayar.dal
    }, ayar.ek || {}));
  } catch (e) {
    return hataYonet(res, e);
  }
}

async function yayinlaIsle(req, res, ayar) {
  try {
    postDenetle(req);
    if (!ayar.kurulumTamam) throw new IstekHatasi(503, MESAJ.kurulum);
    if (!oturumAcikMi(req, ayar)) throw new IstekHatasi(401, MESAJ.oturumYok);
    if (!jsonIcerikMi(req)) throw new IstekHatasi(415, MESAJ.icerikTuru);
    const govde = await govdeOku(req, EN_BUYUK_GOVDE);
    const plan = planHazirla(govde, new Date(simdiAl(ayar)));
    const sonuc = await ayar.yayinci(plan);
    return jsonGonder(res, 200, { tamam: true, commit: sonuc.commit, surum: plan.surum });
  } catch (e) {
    return hataYonet(res, e);
  }
}

module.exports = {
  CEREZ_ADI, OTURUM_SURESI_SN, VARSAYILAN_DEPO, VARSAYILAN_DAL, EN_BUYUK_GOVDE, EN_BUYUK_VARLIK,
  EN_COK_VARLIK, EN_COK_SILME, VARLIK_YOLU, DOSYALAR, SURUM_YOLU, MESAJ, YAZAR, VARSAYILAN_MESAJ,
  IstekHatasi, GithubHatasi,
  jsonGonder, ozet, sifreDogruMu, oturumAnahtari, tokenUret, tokenDogrula, cerezleriAyristir,
  cerezOlustur, cerezSil, oturumAcikMi, jsonIcerikMi, kaynakUygunMu, govdeOku,
  dosyaMetni, surumMetni, planHazirla, githubaYaz, githubMesaji, vercelAyari,
  girisIsle, cikisIsle, oturumIsle, yayinlaIsle
};
