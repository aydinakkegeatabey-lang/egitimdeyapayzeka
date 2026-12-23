/* Yönetim paneli.
   Değişiklikler önce bu tarayıcıda taslak olarak tutulur; "Yayınla" ile /api/yayinla üzerinden
   GitHub'a tek commit olarak gönderilir ve Vercel siteyi yeniden yayınlar. */
(function () {
  'use strict';

  var TASLAK = 'rehber-panel-taslak-v2';
  var SITE_ADRESI = 'https://www.egitimdeyapayzeka.tr/';
  var DOSYALAR = { site: 'Site ayarları', araclar: 'Araçlar', gorseller: 'Görseller', gorevler: 'Görevler', rehber: 'Rehber metinleri', tema: 'Tema' };
  var HAZIR_RENKLER = ['#1f5fa8', '#b0541f', '#76398a', '#11796a', '#8a6414', '#475a6b', '#c0392b', '#2b8a3e'];
  var BOLUMLER = { defter: 'Kapak (başlık ve arama)', vitrin: 'Kayan vitrin', gorevler: 'Görev kutucukları', aliskanliklar: 'Üç alışkanlık' };
  var GORSEL_KLASOR = /^assets\/(logo|gorsel|kapak|marka)\//;
  var PARTI_SINIRI = 3000000; // tek istekte gönderilecek en fazla base64 karakter (Vercel 4,5 MB sınırının altında)

  function kopya(x) { return JSON.parse(JSON.stringify(x == null ? null : x)); }
  var D = {
    site: kopya(window.SITE || {}),
    araclar: kopya(window.ARACLAR || []),
    gorseller: kopya(window.GORSELLER || {}),
    gorevler: kopya(window.GOREVLER || []),
    rehber: kopya(window.REHBER || {}),
    tema: kopya(window.TEMA || {})
  };
  var degisen = {};
  var varliklar = [];   // { yol, veri (base64), onizleme (data URL) } — yayınlanmayı bekleyen görseller
  var silinecek = [];   // yayınla dendiğinde depodan silinecek görsel yolları
  var sunucuSurum = '';
  var bekleyenTaslak = null;
  var oturum = null;
  var gorunum = 'baslangic';
  var F = null;         // açık formdaki araç ya da görevin çalışma kopyası
  var formHatalari = {};
  var aracFiltre = { q: '', kat: '', ozel: '' };
  var katSilinecek = null;
  var acikKatlanir = {};
  var sonKategori = '';
  var kok = document.getElementById('kok');

  /* ---------- Yardımcılar ---------- */

  function esc(m) {
    return String(m == null ? '' : m).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sade(m) {
    return String(m || '').toLocaleLowerCase('tr')
      .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
      .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
      .normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
  function kimlik(ad, mevcutlar) {
    var temel = sade(ad).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'yeni';
    var id = temel, n = 2;
    while (mevcutlar.indexOf(id) !== -1) id = temel + '-' + (n++);
    return id;
  }
  function iki(n) { return (n < 10 ? '0' : '') + n; }
  function bugun() { var d = new Date(); return d.getFullYear() + '-' + iki(d.getMonth() + 1) + '-' + iki(d.getDate()); }
  function buAy() { return bugun().slice(0, 7); }
  function damga() { var d = new Date(); return '' + d.getFullYear() + iki(d.getMonth() + 1) + iki(d.getDate()) + iki(d.getHours()) + iki(d.getMinutes()) + iki(d.getSeconds()); }
  function aracBul(id) { return D.araclar.find(function (a) { return a.id === id; }); }
  function gorevBul(id) { return D.gorevler.find(function (g) { return g.id === id; }); }
  function katlar() { return D.site.kategoriler || (D.site.kategoriler = {}); }
  function katAd(id) { return (katlar()[id] || {}).ad || id; }
  function katRenk(id) { return (katlar()[id] || {}).renk || '#5a6775'; }
  function vitrin() {
    var A = D.site.anasayfa || (D.site.anasayfa = {});
    if (!A.vitrin) A.vitrin = { acik: true, etiket: 'Vitrin & Yeni Araçlar', mod: 'secili', adet: 10, araclar: [] };
    if (!Array.isArray(A.vitrin.araclar)) A.vitrin.araclar = [];
    return A.vitrin;
  }
  function kapak() {
    var A = D.site.anasayfa || (D.site.anasayfa = {});
    if (!A.kapak) A.kapak = { gorsel: '', perde: 55, odak: 'center', yazi: 'koyu' };
    return A.kapak;
  }
  function degisiklikSayisi() { return Object.keys(degisen).length + varliklar.length + silinecek.length; }
  function onizleme(yol) {
    var v = varliklar.find(function (x) { return x.yol === yol; });
    return v ? v.onizleme : yol;
  }

  var bildirimEl = document.getElementById('bildirim');
  var bildirimZaman;
  function bildir(m) {
    bildirimEl.textContent = m;
    bildirimEl.classList.add('acik');
    clearTimeout(bildirimZaman);
    bildirimZaman = setTimeout(function () { bildirimEl.classList.remove('acik'); }, 3200);
  }

  function yolAl(kokNesne, yol) {
    return yol.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, kokNesne);
  }
  function yolYaz(kokNesne, yol, deger) {
    var p = yol.split('.');
    var o = kokNesne;
    for (var i = 0; i < p.length - 1; i++) {
      if (o[p[i]] == null) o[p[i]] = /^\d+$/.test(p[i + 1]) ? [] : {};
      o = o[p[i]];
    }
    o[p[p.length - 1]] = deger;
  }

  /* ---------- Taslak ---------- */

  function taslakYaz() {
    var kayit = { D: D, degisen: degisen, varliklar: varliklar, silinecek: silinecek, zaman: Date.now(), temel: sunucuSurum };
    try {
      localStorage.setItem(TASLAK, JSON.stringify(kayit));
    } catch (e) {
      try {
        kayit.varliklar = [];
        localStorage.setItem(TASLAK, JSON.stringify(kayit));
        bildir('Görseller tarayıcıya sığmadı; sayfayı kapatmadan önce Yayınla.');
      } catch (e2) { /* tarayıcı depolaması kapalı: taslak yalnızca açık sayfada kalır */ }
    }
  }
  function taslakSil() { try { localStorage.removeItem(TASLAK); } catch (e) { /* yok say */ } }
  function taslakOku() {
    try {
      var t = JSON.parse(localStorage.getItem(TASLAK) || 'null');
      return t && t.D ? t : null;
    } catch (e) { return null; }
  }

  function kirlet(dosya) {
    degisen[dosya] = true;
    taslakYaz();
    durumCiz();
  }

  /* ---------- Sunucu ---------- */

  function istek(yol, govde) {
    return fetch('api/' + yol, {
      method: govde ? 'POST' : 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: govde ? { 'content-type': 'application/json' } : {},
      body: govde ? JSON.stringify(govde) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var h = new Error(j.hata || ('Sunucu hatası (kod ' + r.status + ').'));
          h.kod = r.status;
          throw h;
        }
        return j;
      });
    });
  }

  function surumOku() {
    return fetch('veri/surum.js?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (t) { return (t.match(/"([^"]+)"/) || [])[1] || ''; })
      .catch(function () { return ''; });
  }

  /* ---------- Giriş ve kurulum ekranları ---------- */

  function markaLogo() {
    var y = D.site.markaLogo || D.site.logo || 'assets/ikon.svg';
    return '<img class="p-kapi-logo" src="' + esc(y) + '" alt="">';
  }

  function kapiCiz(tur) {
    var govde;
    if (tur === 'dosya' || tur === 'sunucu-yok') {
      govde = '<h1>Panel buradan açılamıyor</h1>' +
        '<p>Panel bir sunucuyla birlikte çalışır. Şu iki yoldan biriyle aç:</p>' +
        '<ol><li><b>Canlı panel (önerilen):</b> <a href="' + SITE_ADRESI + 'yonetim.html">' + SITE_ADRESI.replace('https://', '') + 'yonetim.html</a>. Telefondan da çalışır, kaydettiğin her şey siteye yayınlanır.</li>' +
        '<li><b>Önizleme:</b> proje klasöründeki <code>Paneli-ac.bat</code> dosyasına çift tıkla. Bu yol yalnızca bu bilgisayardaki dosyaları değiştirir, siteye yayınlamaz.</li></ol>';
    }
    kok.innerHTML = '<div class="p-kapi"><div class="p-kapi-kart genis">' + markaLogo() + govde + '</div></div>';
  }

  function kurulumCiz(o) {
    kok.innerHTML = '<div class="p-kapi"><div class="p-kapi-kart genis">' + markaLogo() +
      '<h1>Panel kurulumu tamamlanmamış</h1>' +
      '<p>Panelin siteye yayın yapabilmesi için Vercel\'de iki gizli ayar tanımlanmalı. Bu bir kez yapılır.</p>' +
      '<ol>' +
      '<li>GitHub\'da <code>' + esc(o.depo || 'aydinakkegeatabey-lang/egitimdeyapayzeka') + '</code> deposu için yalnızca <b>Contents: Read and write</b> yetkisi olan bir erişim anahtarı (fine-grained token) oluştur.</li>' +
      '<li>Vercel\'de projeyi aç: <b>Settings → Environment Variables</b>.</li>' +
      '<li><code>GITHUB_TOKEN</code> adıyla anahtarı ekle' + (o.kurulum && o.kurulum.token ? ' <b>(tamam)</b>' : '') + '.</li>' +
      '<li><code>ADMIN_SIFRE</code> adıyla panel şifreni ekle' + (o.kurulum && o.kurulum.sifre ? ' <b>(tamam)</b>' : '') + '.</li>' +
      '<li>Vercel\'de son yayını yeniden başlat (Deployments → Redeploy), sonra bu sayfayı yenile.</li>' +
      '</ol></div></div>';
  }

  function girisCiz(hata) {
    kok.innerHTML = '<div class="p-kapi"><form class="p-kapi-kart" id="giris-form" autocomplete="on">' + markaLogo() +
      '<h1>Yönetim paneli</h1><p>Devam etmek için panel şifreni yaz.</p>' +
      '<label class="p-alan"><span>Şifre</span><input class="p-girdi" type="password" name="sifre" autocomplete="current-password" required autofocus></label>' +
      (hata ? '<p class="p-hata" role="alert">' + esc(hata) + '</p>' : '') +
      '<div class="p-dugmeler"><button class="p-dugme vurgu" type="submit">Giriş yap</button>' +
      '<a class="p-dugme ikincil" href="./">Siteye dön</a></div>' +
      (oturum && oturum.yerel ? '<p class="p-ipucu">Önizleme sunucusu: yerel şifre <code>yerel</code>. Burada yapılanlar siteye yayınlanmaz.</p>' : '') +
      '</form></div>';
  }

  /* ---------- Çerçeve ---------- */

  var SEKMELER = [
    ['baslangic', 'Başlangıç'],
    ['araclar', 'Araçlar', function () { return D.araclar.length; }],
    ['kategoriler', 'Kategoriler', function () { return Object.keys(katlar()).length; }],
    ['anasayfa', 'Ana sayfa'],
    ['gorevler', 'Görevler', function () { return D.gorevler.length; }],
    ['gorunum', 'Görünüm'],
    ['gelismis', 'Gelişmiş']
  ];
  var BASLIKLAR = { baslangic: 'Başlangıç', araclar: 'Araçlar', arac: 'Araç', kategoriler: 'Kategoriler', anasayfa: 'Ana sayfa', gorevler: 'Görevler', gorev: 'Görev', gorunum: 'Görünüm', gelismis: 'Gelişmiş' };

  function ciz() {
    var ana = gorunum === 'arac' ? 'araclar' : gorunum === 'gorev' ? 'gorevler' : gorunum;
    kok.innerHTML = '<div class="p-cerceve">' +
      '<nav class="p-yan" id="p-yan" aria-label="Panel bölümleri">' +
      '<a class="p-yan-marka" href="' + SITE_ADRESI + '" target="_blank" rel="noopener"><img src="' + esc(D.site.markaLogo || D.site.logo || 'assets/ikon.svg') + '" alt=""><span><small>Yönetim paneli</small></span></a>' +
      SEKMELER.map(function (s) {
        return '<button class="p-sekme" type="button" data-eylem="git" data-hedef="' + s[0] + '"' + (ana === s[0] ? ' aria-current="page"' : '') + '>' + esc(s[1]) +
          (s[2] ? '<span class="say">' + s[2]() + '</span>' : '') + '</button>';
      }).join('') +
      '<div class="p-yan-alt"><a href="' + SITE_ADRESI + '" target="_blank" rel="noopener">Siteyi aç ↗</a>' +
      '<button type="button" data-eylem="cikis">Çıkış yap</button></div></nav>' +
      '<div class="p-ana"><header class="p-ust">' +
      '<button class="p-dugme ikincil kucuk p-menu-dugme" type="button" data-eylem="menu">Menü</button>' +
      '<h1>' + esc(BASLIKLAR[gorunum] || '') + '</h1>' +
      '<span id="p-durum"></span>' +
      '<button class="p-dugme vurgu yayinla" type="button" data-eylem="yayinla" id="p-yayinla">Yayınla</button>' +
      '</header><main class="p-icerik" id="p-icerik">' + (CIZERLER[gorunum] || CIZERLER.baslangic)() + '</main></div></div>';
    durumCiz();
    if (gorunum === 'anasayfa') kapakOnizleGuncelle();
  }

  function durumCiz() {
    var el = document.getElementById('p-durum');
    if (!el) return;
    var n = degisiklikSayisi();
    el.className = 'p-durum' + (n ? ' bekliyor' : '');
    el.textContent = n ? n + ' değişiklik yayınlanmadı' : 'Her şey yayında';
    var d = document.getElementById('p-yayinla');
    if (d) d.disabled = !n;
  }

  function git(hedef) {
    gorunum = hedef;
    F = null;
    formHatalari = {};
    katSilinecek = null;
    ciz();
    window.scrollTo(0, 0);
  }

  /* ---------- Ortak parçalar ---------- */

  function alan(etiket, icerik, ipucu, zorunlu) {
    return '<label class="p-alan"><span>' + esc(etiket) + (zorunlu ? ' <em>*</em>' : '') + '</span>' + icerik + (ipucu ? '<small>' + esc(ipucu) + '</small>' : '') + '</label>';
  }
  function girdi(yol, deger, ek) {
    return '<input class="p-girdi' + (formHatalari[yol] ? ' hatali' : '') + '" data-yol="' + esc(yol) + '" value="' + esc(deger == null ? '' : deger) + '"' + (ek || '') + '>' +
      (formHatalari[yol] ? '<span class="p-hata">' + esc(formHatalari[yol]) + '</span>' : '');
  }
  function metinAlani(yol, deger, satir, ek) {
    return '<textarea class="p-girdi' + (formHatalari[yol] ? ' hatali' : '') + '" data-yol="' + esc(yol) + '" rows="' + (satir || 3) + '"' + (ek || '') + '>' + esc(deger == null ? '' : deger) + '</textarea>' +
      (formHatalari[yol] ? '<span class="p-hata">' + esc(formHatalari[yol]) + '</span>' : '');
  }
  function anahtar(yol, acik, etiket, tur, buyuk) {
    return '<label class="p-anahtar' + (buyuk ? ' buyuk' : '') + '"><input type="checkbox" data-yol="' + esc(yol) + '" data-tur="' + (tur || 'bool') + '"' + (acik ? ' checked' : '') + '><span class="ray"></span>' + esc(etiket || '') + '</label>';
  }
  function kucukLogo(a) {
    var g = D.gorseller[a.id] || {};
    if (g.logo) return '<img class="p-kucuk-logo" src="' + esc(onizleme(g.logo)) + '" alt="">';
    return '<span class="p-kucuk-logo" style="background:' + esc(katRenk((a.kategori || [])[0])) + '">' + esc((a.ad || '?').charAt(0).toLocaleUpperCase('tr')) + '</span>';
  }
  function gorselYuvasi(etiket, yol, eylem, veri, sinif, ipucu) {
    var on = yol ? '<img src="' + esc(onizleme(yol)) + '" alt="">' : 'Görsel yok';
    return '<div class="p-alan"><span class="p-etiket">' + esc(etiket) + '</span><div class="p-gorsel">' +
      '<div class="p-gorsel-onizle ' + (sinif || '') + '">' + on + '</div><div>' +
      '<div class="p-dugmeler" style="margin-top:0"><span class="p-dugme ikincil kucuk p-dosya">' + (yol ? 'Değiştir' : 'Yükle') +
      '<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" data-yukle="' + esc(eylem) + '"' + (veri ? ' data-veri="' + esc(veri) + '"' : '') + '></span>' +
      (yol ? '<button class="p-dugme tehlike kucuk" type="button" data-eylem="gorsel-kaldir" data-hedef="' + esc(eylem) + '"' + (veri ? ' data-veri="' + esc(veri) + '"' : '') + '>Kaldır</button>' : '') +
      '</div>' + (ipucu ? '<small class="p-ipucu">' + esc(ipucu) + '</small>' : '') + '</div></div></div>';
  }

  /* ---------- Başlangıç ---------- */

  function eskiMi(a) {
    if (!a.kontrol) return true;
    var p = a.kontrol.split('-');
    var t = new Date(+p[0], (+p[1] || 1) - 1, 1);
    return (Date.now() - t.getTime()) > 183 * 864e5;
  }
  function eksikMi(a) { return !(a.neIcin && a.neIcin.length) || !a.prompt; }

  var CIZERLER = {};

  CIZERLER.baslangic = function () {
    var v = vitrin();
    var k = kapak();
    var aktifler = D.araclar.filter(function (a) { return a.durum !== 'kapandi'; });
    var logosuz = aktifler.filter(function (a) { return !(D.gorseller[a.id] || {}).logo; }).length;
    var eski = aktifler.filter(eskiMi).length;
    var eksik = aktifler.filter(eksikMi).length;
    var taslakBand = '';
    if (bekleyenTaslak) {
      var t = new Date(bekleyenTaslak.zaman);
      var eskiTemel = bekleyenTaslak.temel && sunucuSurum && bekleyenTaslak.temel !== sunucuSurum;
      taslakBand = '<div class="p-taslak"><span><b>Yayınlanmamış değişikliklerin var</b> (' + esc(t.toLocaleString('tr-TR')) + ' tarihinde kaydedildi).' +
        (eskiTemel ? ' Bu değişiklikler, siteye daha sonra yapılmış bir yayından önce kaydedilmiş; devam edersen o yayındaki değişikliklerin üzerine yazılabilir.' : '') + '</span>' +
        '<button class="p-dugme kucuk" type="button" data-eylem="taslak-devam">Devam et</button>' +
        '<button class="p-dugme ikincil kucuk" type="button" data-eylem="taslak-at">Sil</button></div>';
    }
    var yapilacak = [];
    if (logosuz) yapilacak.push('<li><b>' + logosuz + '</b><span>aracın logosu yok.</span><button class="p-dugme ikincil kucuk" type="button" data-eylem="filtre" data-ozel="logosuz">Göster</button></li>');
    if (eski) yapilacak.push('<li><b>' + eski + '</b><span>aracın bilgileri 6 aydan eski; ücret ve koşulları kontrol et.</span><button class="p-dugme ikincil kucuk" type="button" data-eylem="filtre" data-ozel="eski">Göster</button></li>');
    if (eksik) yapilacak.push('<li><b>' + eksik + '</b><span>araçta "Öğretmen ne yapabilir?" ya da hazır prompt eksik.</span><button class="p-dugme ikincil kucuk" type="button" data-eylem="filtre" data-ozel="eksik">Göster</button></li>');
    return taslakBand +
      '<div class="p-hizli">' +
      '<button class="ilk" type="button" data-eylem="arac-yeni"><strong>+ Yeni araç ekle</strong><span>Yeni çıkan bir yapay zekâyı birkaç alanla ekle.</span></button>' +
      '<button type="button" data-eylem="git" data-hedef="anasayfa" data-odak="vitrin"><strong>Kayan vitrin</strong><span>' + (v.acik ? 'Açık' : 'Kapalı') + ' · ' + (v.mod === 'otomatik' ? 'en yeni ' + (v.adet || 10) + ' araç' : v.araclar.length + ' araç seçili') + '</span></button>' +
      '<button type="button" data-eylem="git" data-hedef="anasayfa"><strong>Kapak görseli</strong><span>' + (k.gorsel ? 'Görsel var' : 'Görsel yok') + ' · başlık ve giriş yazısı</span></button>' +
      '<button type="button" data-eylem="git" data-hedef="kategoriler"><strong>Kategoriler</strong><span>' + Object.keys(katlar()).length + ' kategori · yeni ekle, renk seç</span></button>' +
      '</div>' +
      '<section class="p-kart"><h2>Yapılacaklar</h2><p class="p-aciklama">Rehberin güncel kalması için göz atman gerekenler.</p>' +
      (yapilacak.length ? '<ul class="p-yapilacak">' + yapilacak.join('') + '</ul>' : '<p class="p-bos">Her şey yolunda görünüyor.</p>') + '</section>' +
      '<section class="p-kart"><h2>Nasıl çalışır?</h2><p class="p-aciklama" style="margin:0">Yaptığın değişiklikler önce bu tarayıcıda saklanır. Sağ üstteki <b>Yayınla</b> düğmesine bastığında siteye gönderilir ve yaklaşık bir dakika içinde herkes görür. Panel telefondan da çalışır.</p></section>';
  };

  /* ---------- Araçlar ---------- */

  CIZERLER.araclar = function () {
    var q = sade(aracFiltre.q).trim();
    var vl = vitrin().araclar;
    var liste = D.araclar.filter(function (a) {
      if (aracFiltre.kat && (a.kategori || []).indexOf(aracFiltre.kat) === -1) return false;
      if (aracFiltre.ozel === 'logosuz' && ((D.gorseller[a.id] || {}).logo || a.durum === 'kapandi')) return false;
      if (aracFiltre.ozel === 'eski' && (!eskiMi(a) || a.durum === 'kapandi')) return false;
      if (aracFiltre.ozel === 'eksik' && (!eksikMi(a) || a.durum === 'kapandi')) return false;
      return !q || sade(a.ad + ' ' + a.id + ' ' + (a.ozet || '')).indexOf(q) !== -1;
    });
    var ozelAd = { logosuz: 'Logosu olmayanlar', eski: 'Bilgisi eski olanlar', eksik: 'Bilgisi eksik olanlar' }[aracFiltre.ozel];
    return '<section class="p-kart">' +
      '<div class="p-arac-ust"><input class="p-girdi" type="search" id="arac-ara" placeholder="Araç ara…" value="' + esc(aracFiltre.q) + '" aria-label="Araç ara">' +
      '<select class="p-girdi" id="arac-kat" aria-label="Kategoriye göre süz"><option value="">Tüm kategoriler</option>' +
      Object.keys(katlar()).map(function (k) { return '<option value="' + esc(k) + '"' + (aracFiltre.kat === k ? ' selected' : '') + '>' + esc(katAd(k)) + '</option>'; }).join('') + '</select>' +
      '<button class="p-dugme vurgu" type="button" data-eylem="arac-yeni">+ Yeni araç</button></div>' +
      (ozelAd ? '<p class="p-bilgi-kutu">Gösterilen: ' + esc(ozelAd) + ' (' + liste.length + '). <button class="p-dugme ikincil kucuk" type="button" data-eylem="filtre" data-ozel="">Tümünü göster</button></p>' : '') +
      '<ul class="p-liste" id="arac-liste">' + aracSatirlari(liste, vl) + '</ul></section>';
  };

  function aracSatirlari(liste, vl) {
    if (!liste.length) return '<li class="p-bos">Bu aramayla eşleşen araç yok.</li>';
    return liste.map(function (a) {
      var vitrinde = vl.indexOf(a.id) !== -1;
      var rozet = (a.gizli ? '<span class="p-rozet gri">Gizli</span>' : '') +
        (a.durum === 'kapandi' ? '<span class="p-rozet gri">Kapandı</span>' : '') +
        (a.durum !== 'kapandi' && eksikMi(a) ? '<span class="p-rozet uyari">Eksik bilgi</span>' : '');
      return '<li class="p-satir' + (a.gizli || a.durum === 'kapandi' ? ' soluk' : '') + '">' + kucukLogo(a) +
        '<span class="p-satir-ad"><strong>' + esc(a.ad) + rozet + '</strong><small>' + esc((a.kategori || []).map(katAd).join(', ')) + '</small></span>' +
        '<span class="p-satir-islem">' +
        '<button class="p-ikon-dugme p-yildiz" type="button" data-eylem="vitrin-degistir" data-id="' + esc(a.id) + '" aria-pressed="' + vitrinde + '" title="' + (vitrinde ? 'Vitrinden çıkar' : 'Vitrine ekle') + '" aria-label="' + (vitrinde ? 'Vitrinden çıkar' : 'Vitrine ekle') + '">★</button>' +
        '<button class="p-dugme ikincil kucuk" type="button" data-eylem="arac-duzenle" data-id="' + esc(a.id) + '">Düzenle</button>' +
        '<button class="p-dugme ikincil kucuk" type="button" data-eylem="arac-gizle" data-id="' + esc(a.id) + '">' + (a.gizli ? 'Göster' : 'Gizle') + '</button>' +
        '<button class="p-ikon-dugme sil" type="button" data-eylem="arac-sil" data-id="' + esc(a.id) + '" title="Sil" aria-label="' + esc(a.ad) + ' aracını sil">✕</button>' +
        '</span></li>';
    }).join('');
  }

  function aracFormuAc(id) {
    var a = id ? aracBul(id) : null;
    var g = a ? (D.gorseller[a.id] || {}) : {};
    F = a ? kopya(a) : { id: '', ad: '', url: '', kategori: [sonKategori && katlar()[sonKategori] ? sonKategori : Object.keys(katlar())[0]], ucret: 'kismen', ozet: '' };
    F._yeni = !a;
    F._vitrin = a ? vitrin().araclar.indexOf(a.id) !== -1 : true;
    F._logo = g.logo || '';
    F._gorsel = g.gorsel || '';
    F._eklenenVarliklar = [];
    F._neIcin = (F.neIcin || []).join('\n');
    F._etiket = (F.etiket || []).join(', ');
    formHatalari = {};
    gorunum = 'arac';
    ciz();
    window.scrollTo(0, 0);
  }

  CIZERLER.arac = function () {
    var kats = Object.keys(katlar());
    var u = D.site.ucretler || {};
    return '<button class="p-sayfa-geri" type="button" data-eylem="arac-vazgec">← Araç listesine dön</button>' +
      '<section class="p-kart"><h2>' + (F._yeni ? 'Yeni araç' : esc(F.ad)) + '</h2>' +
      '<p class="p-aciklama">Yıldızlı alanlar yeter; gerisini sonra da doldurabilirsin.</p>' +
      '<div class="p-iki">' + alan('Araç adı', girdi('F.ad', F.ad, ' placeholder="Örnek: Gemini"'), '', true) +
      alan('Web adresi', girdi('F.url', F.url, ' type="url" placeholder="https://…"'), '', true) + '</div>' +
      '<div class="p-alan"><span class="p-etiket">Kategori <em style="color:var(--tehlike);font-style:normal">*</em></span><div class="p-cipler">' +
      kats.map(function (k) {
        var i = (F.kategori || []).indexOf(k);
        return '<button class="p-cip" type="button" data-eylem="arac-kat" data-kat="' + esc(k) + '" aria-pressed="' + (i !== -1) + '"><span class="nokta" style="background:' + esc(katRenk(k)) + '"></span>' + esc(katAd(k)) +
          (i === 0 && F.kategori.length > 1 ? '<span class="sira-no">ana</span>' : '') + '</button>';
      }).join('') + '</div>' +
      (formHatalari['F.kategori'] ? '<span class="p-hata">' + esc(formHatalari['F.kategori']) + '</span>' : '<small class="p-ipucu">Birden fazla seçebilirsin; ilk seçtiğin ana kategori olur.</small>') + '</div>' +
      alan('Kısa açıklama', metinAlani('F.ozet', F.ozet, 2, ' placeholder="Öğretmene ne kazandırır? Tek iki cümle."'), '', true) +
      '<div class="p-alan"><span class="p-etiket">Ücret</span><div class="p-cipler">' +
      Object.keys(u).map(function (k) { return '<button class="p-cip" type="button" data-eylem="arac-ucret" data-ucret="' + esc(k) + '" aria-pressed="' + (F.ucret === k) + '">' + esc(u[k]) + '</button>'; }).join('') + '</div></div>' +
      '<div class="p-iki">' + gorselYuvasi('Logo', F._logo, 'arac-logo', '', '', 'Kare görsel en iyisidir; otomatik küçültülür.') +
      gorselYuvasi('Tanıtım görseli', F._gorsel, 'arac-gorsel', '', 'genis', 'Aracın ekran görüntüsü. İsteğe bağlı.') + '</div>' +
      '<div class="p-dugmeler" style="margin:4px 0 14px;gap:18px">' +
      anahtar('F._vitrin', F._vitrin, 'Kayan vitrinde göster') +
      anahtar('F.yeni', !!F.yeni, '"Öğretmene özel" rozeti') +
      anahtar('F.gizli', !!F.gizli, 'Gizli (taslak)') + '</div>' +
      '<details class="p-ayrinti"' + (F._yeni ? '' : ' open') + '><summary>Ayrıntılar: öğretmen için rehber bilgileri</summary>' +
      alan('Ücret notu', girdi('F.ucretNot', F.ucretNot, ' placeholder="Ücretsiz planda günlük sınır var…"')) +
      '<div class="p-iki">' + alan('Yaş sınırı', girdi('F.yas', F.yas, ' placeholder="13+, veli onayıyla"')) +
      alan('Türkçe desteği', girdi('F.turkce', F.turkce, ' placeholder="Arayüz ve çıktı Türkçe"')) + '</div>' +
      alan('Öğretmen ne yapabilir?', metinAlani('F._neIcin', F._neIcin, 4, ' placeholder="Her satıra bir madde"'), 'Her satır sitede ayrı bir madde olur.') +
      alan('Hazır prompt', metinAlani('F.prompt', F.prompt, 4), 'Öğretmenin değiştireceği yerleri [köşeli parantez] içine yaz.') +
      '<div class="p-iki">' + alan('Püf noktası', metinAlani('F.ipucu', F.ipucu, 2)) + alan('Dikkat edilecek şey', metinAlani('F.dikkat', F.dikkat, 2)) + '</div>' +
      '<div class="p-iki">' + alan('Kart üstündeki kısa etiket', girdi('F.alt', F.alt, ' placeholder="Sohbet, Sunum, Ölçme…"')) +
      alan('Arama kelimeleri', girdi('F._etiket', F._etiket, ' placeholder="virgülle ayır: sınav, test"')) + '</div>' +
      '<div class="p-iki">' + alan('Durum', '<select class="p-girdi" data-yol="F.durum" data-ciz="1"><option value="">Kullanılabilir</option><option value="kapandi"' + (F.durum === 'kapandi' ? ' selected' : '') + '>Kapandı</option></select>') +
      (F.durum === 'kapandi' ? alan('Yerine önerilen araç', '<select class="p-girdi" data-yol="F.yerine"><option value="">Yok</option>' +
        D.araclar.filter(function (b) { return b.id !== F.id && b.durum !== 'kapandi'; }).map(function (b) { return '<option value="' + esc(b.id) + '"' + (F.yerine === b.id ? ' selected' : '') + '>' + esc(b.ad) + '</option>'; }).join('') + '</select>') : '<span></span>') + '</div>' +
      '</details>' +
      '<div class="p-dugmeler"><button class="p-dugme vurgu" type="button" data-eylem="arac-kaydet" data-yayinla="1">Kaydet ve yayınla</button>' +
      '<button class="p-dugme" type="button" data-eylem="arac-kaydet">Kaydet</button>' +
      '<button class="p-dugme ikincil" type="button" data-eylem="arac-vazgec">Vazgeç</button></div>' +
      '</section>';
  };

  function aracKaydet(sonraYayinla) {
    formHatalari = {};
    var ad = (F.ad || '').trim();
    var url = (F.url || '').trim();
    if (!ad) formHatalari['F.ad'] = 'Araç adını yaz.';
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(url)) formHatalari['F.url'] = 'Adres https:// ile başlamalı.';
    if (!F.kategori || !F.kategori.length) formHatalari['F.kategori'] = 'En az bir kategori seç.';
    if (!(F.ozet || '').trim()) formHatalari['F.ozet'] = 'Kısa açıklamayı yaz.';
    if (Object.keys(formHatalari).length) {
      ciz();
      var ilk = document.querySelector('.hatali, .p-hata');
      if (ilk) ilk.scrollIntoView({ block: 'center' });
      return;
    }
    var eski = F._yeni ? null : aracBul(F.id);
    var a = {};
    Object.keys(F).forEach(function (k) { if (k.charAt(0) !== '_') a[k] = F[k]; });
    a.ad = ad;
    a.url = url;
    a.neIcin = (F._neIcin || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    a.etiket = (F._etiket || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    ['ozet', 'ucretNot', 'yas', 'turkce', 'prompt', 'ipucu', 'dikkat', 'alt'].forEach(function (k) {
      if (typeof a[k] === 'string') a[k] = a[k].trim();
    });
    Object.keys(a).forEach(function (k) {
      if (a[k] === '' || a[k] === false || (Array.isArray(a[k]) && !a[k].length && k !== 'kategori')) delete a[k];
    });
    if (a.durum !== 'kapandi') delete a.yerine;
    a.kontrol = buAy();
    if (F._yeni) {
      delete a.id;
      a = Object.assign({ id: kimlik(ad, D.araclar.map(function (x) { return x.id; })) }, a, { eklendi: bugun() });
      D.araclar.unshift(a);
    } else {
      D.araclar[D.araclar.indexOf(eski)] = a;
    }
    // Görseller
    var g = D.gorseller[a.id] || {};
    var eskiLogo = g.logo, eskiGorsel = g.gorsel;
    if (F._logo) g.logo = F._logo; else delete g.logo;
    if (F._gorsel) g.gorsel = F._gorsel; else delete g.gorsel;
    if (Object.keys(g).length) D.gorseller[a.id] = g; else delete D.gorseller[a.id];
    if (eskiLogo && eskiLogo !== g.logo) eskiGorseliSil(eskiLogo);
    if (eskiGorsel && eskiGorsel !== g.gorsel) eskiGorseliSil(eskiGorsel);
    // Vitrin
    var vl = vitrin().araclar;
    var i = vl.indexOf(a.id);
    if (F._vitrin && i === -1) { if (F._yeni) vl.unshift(a.id); else vl.push(a.id); kirlet('site'); }
    if (!F._vitrin && i !== -1) { vl.splice(i, 1); kirlet('site'); }
    sonKategori = a.kategori[0];
    kirlet('araclar');
    kirlet('gorseller');
    var adi = a.ad;
    F = null;
    gorunum = 'araclar';
    ciz();
    if (sonraYayinla) yayinla();
    else bildir(adi + ' kaydedildi. Siteye göndermek için Yayınla.');
  }

  function aracSil(id) {
    var a = aracBul(id);
    if (!a || !confirm(a.ad + ' silinsin mi? Görev önerilerinden ve vitrinden de çıkarılır.')) return;
    D.araclar.splice(D.araclar.indexOf(a), 1);
    var g = D.gorseller[id];
    delete D.gorseller[id];
    if (g) { if (g.logo) eskiGorseliSil(g.logo); if (g.gorsel) eskiGorseliSil(g.gorsel); }
    var vl = vitrin().araclar;
    if (vl.indexOf(id) !== -1) { vl.splice(vl.indexOf(id), 1); kirlet('site'); }
    var gorevDegisti = false;
    D.gorevler.forEach(function (gr) {
      var once = (gr.araclar || []).length;
      gr.araclar = (gr.araclar || []).filter(function (x) { return x.id !== id; });
      if (gr.araclar.length !== once) gorevDegisti = true;
    });
    if (gorevDegisti) kirlet('gorevler');
    D.araclar.forEach(function (b) { if (b.yerine === id) delete b.yerine; });
    kirlet('araclar');
    kirlet('gorseller');
    ciz();
    bildir(a.ad + ' silindi. Siteden kalkması için Yayınla.');
  }

  /* ---------- Görsel yükleme ---------- */

  var BOYUTLAR = { logo: [256, 256], gorsel: [1600, 1200], kapak: [2000, 1400], marka: [800, 240] };

  function gorselHazirla(dosya, tur) {
    return new Promise(function (coz, reddet) {
      if (!/^image\//.test(dosya.type)) return reddet(new Error('Bu bir görsel dosyası değil.'));
      if (dosya.type === 'image/svg+xml') {
        if (dosya.size > 300000) return reddet(new Error('SVG dosyası çok büyük (en fazla 300 KB).'));
        var r = new FileReader();
        r.onload = function () { coz({ veri: r.result.split(',')[1], uzanti: 'svg', onizleme: r.result }); };
        r.onerror = function () { reddet(new Error('Dosya okunamadı.')); };
        return r.readAsDataURL(dosya);
      }
      var url = URL.createObjectURL(dosya);
      var img = new Image();
      img.onload = function () {
        var en = BOYUTLAR[tur] || BOYUTLAR.gorsel;
        var oran = Math.min(1, en[0] / img.naturalWidth, en[1] / img.naturalHeight);
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * oran));
        c.height = Math.max(1, Math.round(img.naturalHeight * oran));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var veriUrl = c.toDataURL('image/webp', tur === 'kapak' ? 0.8 : 0.86);
        var uzanti = 'webp';
        if (veriUrl.indexOf('data:image/webp') !== 0) { veriUrl = c.toDataURL('image/png'); uzanti = 'png'; }
        var b64 = veriUrl.split(',')[1];
        if (b64.length > 3800000) return reddet(new Error('Görsel küçültüldükten sonra da çok büyük.'));
        coz({ veri: b64, uzanti: uzanti, onizleme: veriUrl });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reddet(new Error('Görsel açılamadı.')); };
      img.src = url;
    });
  }

  function varlikEkle(klasor, ad, sonuc) {
    var yol = 'assets/' + klasor + '/' + (sade(ad).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'gorsel') + '-' + damga() + '.' + sonuc.uzanti;
    varliklar.push({ yol: yol, veri: sonuc.veri, onizleme: sonuc.onizleme });
    return yol;
  }

  // Yayınlanmamış bir görsel atılır; yayınlanmış olan, artık hiçbir yerde kullanılmıyorsa silinmek üzere işaretlenir.
  function eskiGorseliSil(yol) {
    if (!yol) return;
    var i = varliklar.findIndex(function (v) { return v.yol === yol; });
    if (i !== -1) { varliklar.splice(i, 1); return; }
    if (!GORSEL_KLASOR.test(yol)) return;
    if (JSON.stringify(D).indexOf('"' + yol + '"') !== -1) return;
    if (silinecek.indexOf(yol) === -1) silinecek.push(yol);
  }

  var YUKLEME = {
    'arac-logo': { klasor: 'logo', tur: 'logo', ad: function () { return F.id || F.ad || 'arac'; }, yaz: function (y) { F._logo = y; } },
    'arac-gorsel': { klasor: 'gorsel', tur: 'gorsel', ad: function () { return F.id || F.ad || 'arac'; }, yaz: function (y) { F._gorsel = y; } },
    'kapak': { klasor: 'kapak', tur: 'kapak', ad: function () { return 'kapak'; }, yaz: function (y) { var k = kapak(), e = k.gorsel; k.gorsel = y; kirlet('site'); eskiGorseliSil(e); } },
    'site': { klasor: 'marka', tur: 'marka', ad: function (v) { return v; }, yaz: function (y, v) { var e = D.site[v]; D.site[v] = y; kirlet('site'); eskiGorseliSil(e); } }
  };

  function gorselYukle(input) {
    var dosya = input.files && input.files[0];
    if (!dosya) return;
    var tanim = YUKLEME[input.getAttribute('data-yukle')];
    var v = input.getAttribute('data-veri');
    var tur = tanim.tur === 'marka' && v === 'logo' ? 'logo' : tanim.tur;
    gorselHazirla(dosya, tur).then(function (s) {
      var yol = varlikEkle(tanim.klasor, tanim.ad(v), s);
      if (F && F._eklenenVarliklar && /^arac-/.test(input.getAttribute('data-yukle'))) {
        var onceki = input.getAttribute('data-yukle') === 'arac-logo' ? F._logo : F._gorsel;
        if (F._eklenenVarliklar.indexOf(onceki) !== -1) eskiGorseliSil(onceki);
        F._eklenenVarliklar.push(yol);
      }
      tanim.yaz(yol, v);
      taslakYaz();
      ciz();
      bildir('Görsel eklendi. Siteye göndermek için Yayınla.');
    }).catch(function (h) { bildir(h.message); });
  }

  function gorselKaldir(hedef, v) {
    if (hedef === 'arac-logo') { if (F._eklenenVarliklar.indexOf(F._logo) !== -1) eskiGorseliSil(F._logo); F._logo = ''; }
    else if (hedef === 'arac-gorsel') { if (F._eklenenVarliklar.indexOf(F._gorsel) !== -1) eskiGorseliSil(F._gorsel); F._gorsel = ''; }
    else if (hedef === 'kapak') { var k = kapak(), e = k.gorsel; k.gorsel = ''; kirlet('site'); eskiGorseliSil(e); }
    else if (hedef === 'site') { var es = D.site[v]; D.site[v] = ''; kirlet('site'); eskiGorseliSil(es); }
    ciz();
  }

  /* ---------- Kategoriler ---------- */

  CIZERLER.kategoriler = function () {
    var K = katlar();
    var ids = Object.keys(K);
    var siliniyor = katSilinecek && K[katSilinecek] ? katSilinecek : null;
    var silKutu = '';
    if (siliniyor) {
      var aracSay = D.araclar.filter(function (a) { return (a.kategori || []).indexOf(siliniyor) !== -1; }).length;
      var gorevSay = D.gorevler.filter(function (g) { return g.kategori === siliniyor; }).length;
      silKutu = '<div class="p-uyari-kutu"><b>' + esc(katAd(siliniyor)) + '</b> kategorisinde ' + aracSay + ' araç ve ' + gorevSay + ' görev var. Silmeden önce nereye taşınacaklarını seç.' +
        '<div class="p-dugmeler"><select class="p-girdi" id="kat-hedef" style="width:auto">' +
        ids.filter(function (i) { return i !== siliniyor; }).map(function (i) { return '<option value="' + esc(i) + '">' + esc(katAd(i)) + '</option>'; }).join('') + '</select>' +
        '<button class="p-dugme tehlike" type="button" data-eylem="kat-tasi-sil">Taşı ve sil</button>' +
        '<button class="p-dugme ikincil" type="button" data-eylem="kat-sil-vazgec">Vazgeç</button></div></div>';
    }
    return '<section class="p-kart"><h2>Yeni kategori</h2><p class="p-aciklama">Örnek: "Kodlama", "Ölçme ve değerlendirme". Eklenen kategori sitedeki süzgeçlerde ve gruplarda kendiliğinden görünür.</p>' +
      '<div class="p-dugmeler" style="margin-top:0"><input class="p-girdi" id="kat-yeni-ad" placeholder="Kategori adı" style="flex:1 1 220px;width:auto">' +
      '<button class="p-dugme vurgu" type="button" data-eylem="kat-ekle">Ekle</button></div></section>' +
      '<section class="p-kart"><h2>Kategoriler</h2><p class="p-aciklama">Sıra, sitedeki gruplama sırasıdır. Adı değiştirmek araçları etkilemez.</p>' + silKutu +
      ids.map(function (id, i) {
        var k = K[id];
        var say = D.araclar.filter(function (a) { return (a.kategori || []).indexOf(id) !== -1; }).length;
        return '<div class="p-kat"><div class="p-renk"><input type="color" data-yol="site.kategoriler.' + esc(id) + '.renk" data-tur="renk" value="' + esc(k.renk || '#5a6775') + '" aria-label="' + esc(k.ad) + ' rengi">' +
          '<div class="p-renk-hazir">' + HAZIR_RENKLER.map(function (r) { return '<button type="button" data-eylem="kat-renk" data-id="' + esc(id) + '" data-renk="' + r + '" style="background:' + r + '" aria-label="Renk ' + r + '"></button>'; }).join('') + '</div></div>' +
          '<div><div class="p-kat-alan">' +
          '<label class="p-alan" style="margin:0"><span>Kısa ad</span><input class="p-girdi" data-yol="site.kategoriler.' + esc(id) + '.ad" value="' + esc(k.ad) + '"></label>' +
          '<label class="p-alan" style="margin:0"><span>Grup başlığı</span><input class="p-girdi" data-yol="site.kategoriler.' + esc(id) + '.baslik" value="' + esc(k.baslik || '') + '"></label>' +
          '<label class="p-alan tam" style="margin:0"><span>Açıklama</span><input class="p-girdi" data-yol="site.kategoriler.' + esc(id) + '.aciklama" value="' + esc(k.aciklama || '') + '"></label>' +
          '</div><p class="p-kat-bilgi">' + say + ' araç</p></div>' +
          '<div class="p-kat-islem"><button class="p-ikon-dugme" type="button" data-eylem="kat-tasi" data-id="' + esc(id) + '" data-yon="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Yukarı taşı">↑</button>' +
          '<button class="p-ikon-dugme" type="button" data-eylem="kat-tasi" data-id="' + esc(id) + '" data-yon="1"' + (i === ids.length - 1 ? ' disabled' : '') + ' aria-label="Aşağı taşı">↓</button>' +
          '<button class="p-ikon-dugme sil" type="button" data-eylem="kat-sil" data-id="' + esc(id) + '"' + (ids.length < 2 ? ' disabled' : '') + ' aria-label="' + esc(k.ad) + ' kategorisini sil">✕</button></div></div>';
      }).join('') + '</section>';
  };

  function katSirala(ids) {
    var K = katlar(), yeni = {};
    ids.forEach(function (i) { yeni[i] = K[i]; });
    D.site.kategoriler = yeni;
  }

  function katSil(id, hedef) {
    var K = katlar();
    D.araclar.forEach(function (a) {
      var k = a.kategori || [];
      if (k.indexOf(id) === -1) return;
      a.kategori = k.length === 1 ? [hedef] : k.filter(function (x) { return x !== id; });
    });
    D.gorevler.forEach(function (g) { if (g.kategori === id) g.kategori = hedef; });
    var ad = katAd(id);
    delete K[id];
    if (aracFiltre.kat === id) aracFiltre.kat = '';
    katSilinecek = null;
    kirlet('site'); kirlet('araclar'); kirlet('gorevler');
    window.kategoriRenkleri && window.kategoriRenkleri(D.site.kategoriler);
    ciz();
    bildir(ad + ' kategorisi silindi.');
  }

  /* ---------- Ana sayfa ---------- */

  function aktifAraclar() { return D.araclar.filter(function (a) { return !a.gizli && a.durum !== 'kapandi'; }); }
  function otomatikVitrin(adet) {
    return aktifAraclar().map(function (a, i) { return { a: a, t: a.eklendi || a.kontrol || '', i: i }; })
      .sort(function (x, y) { return x.t < y.t ? 1 : x.t > y.t ? -1 : x.i - y.i; })
      .slice(0, adet).map(function (x) { return x.a; });
  }

  CIZERLER.anasayfa = function () {
    var A = D.site.anasayfa;
    var k = kapak();
    var v = vitrin();
    var odaklar = [['center', 'Orta'], ['top', 'Üst'], ['bottom', 'Alt'], ['left', 'Sol'], ['right', 'Sağ']];
    var sira = (A.sira || []).slice();
    Object.keys(BOLUMLER).forEach(function (b) { if (sira.indexOf(b) === -1) sira.push(b); });
    var vitrinIc;
    if (v.mod === 'otomatik') {
      var oto = otomatikVitrin(v.adet || 10);
      vitrinIc = alan('Kaç araç gösterilsin?', '<input class="p-girdi" type="number" min="3" max="20" style="max-width:120px" data-yol="site.anasayfa.vitrin.adet" data-tur="sayi" data-ciz="1" value="' + esc(v.adet || 10) + '">') +
        '<p class="p-bilgi-kutu">Şu an gösterilecekler: ' + esc(oto.map(function (a) { return a.ad; }).join(', ') || 'yok') + '. Yeni eklediğin araçlar otomatik olarak başa geçer.</p>';
    } else {
      var secili = v.araclar.map(aracBul).filter(Boolean);
      vitrinIc = (secili.length ? '<ul class="p-sirali">' + secili.map(function (a, i) {
        var sorun = a.gizli ? ' <span class="p-rozet gri">gizli, görünmez</span>' : a.durum === 'kapandi' ? ' <span class="p-rozet gri">kapandı, görünmez</span>' : '';
        return '<li>' + kucukLogo(a) + '<span class="ad">' + esc(a.ad) + sorun + '</span>' +
          '<button class="p-ikon-dugme" type="button" data-eylem="vitrin-tasi" data-id="' + esc(a.id) + '" data-yon="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Yukarı">↑</button>' +
          '<button class="p-ikon-dugme" type="button" data-eylem="vitrin-tasi" data-id="' + esc(a.id) + '" data-yon="1"' + (i === secili.length - 1 ? ' disabled' : '') + ' aria-label="Aşağı">↓</button>' +
          '<button class="p-ikon-dugme sil" type="button" data-eylem="vitrin-degistir" data-id="' + esc(a.id) + '" aria-label="' + esc(a.ad) + ' vitrinden çıkar">✕</button></li>';
      }).join('') + '</ul>' : '<p class="p-uyari-kutu">Liste boş. Boş vitrin sitede görünmez.</p>') +
        '<div class="p-dugmeler" style="margin-top:4px"><div class="p-ekle-ara" style="flex:1 1 260px"><input class="p-girdi" id="vitrin-ara" placeholder="Vitrine araç ekle: adını yaz…" autocomplete="off" aria-label="Vitrine araç ekle"><div class="p-ekle-sonuc" id="vitrin-sonuc" hidden></div></div>' +
        (secili.length ? '<button class="p-dugme tehlike kucuk" type="button" data-eylem="vitrin-temizle">Tümünü temizle</button>' : '') + '</div>';
    }
    return '<section class="p-kart" id="kart-kapak"><h2>Kapak</h2><p class="p-aciklama">Ana sayfanın en üstündeki büyük başlık alanı.</p>' +
      '<div class="p-kapak-onizle" id="kapak-onizle"></div>' +
      alan('Başlık', girdi('site.anasayfa.baslik', A.baslik, ' data-ciz-kapak="1"')) +
      alan('Giriş yazısı', metinAlani('site.anasayfa.giris', A.giris, 2, ' data-ciz-kapak="1"')) +
      gorselYuvasi('Arka plan görseli', k.gorsel, 'kapak', '', 'genis', 'Geniş, yatay bir fotoğraf seç (en az 1600 piksel). Otomatik küçültülür.') +
      (k.gorsel ? '<div class="p-iki">' +
        alan('Karartma: %' + (k.perde == null ? 55 : k.perde), '<input class="p-aralik" type="range" min="0" max="90" step="5" data-yol="site.anasayfa.kapak.perde" data-tur="sayi" data-ciz-kapak="1" value="' + esc(k.perde == null ? 55 : k.perde) + '">', 'Yazının okunması için görselin üstüne yarı saydam bir perde konur.') +
        alan('Görselin odağı', '<select class="p-girdi" data-yol="site.anasayfa.kapak.odak" data-ciz-kapak="1">' + odaklar.map(function (o) { return '<option value="' + o[0] + '"' + (k.odak === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>') +
        '</div><div class="p-alan"><span class="p-etiket">Yazı rengi</span><div class="p-cipler">' +
        '<button class="p-cip" type="button" data-eylem="kapak-yazi" data-deger="koyu" aria-pressed="' + (k.yazi !== 'acik') + '">Koyu yazı, açık perde</button>' +
        '<button class="p-cip" type="button" data-eylem="kapak-yazi" data-deger="acik" aria-pressed="' + (k.yazi === 'acik') + '">Beyaz yazı, koyu perde</button></div></div>' : '') +
      '</section>' +

      '<section class="p-kart" id="kart-vitrin"><div class="p-kart-bas"><h2>Kayan vitrin</h2>' + anahtar('site.anasayfa.vitrin.acik', v.acik !== false, v.acik !== false ? 'Açık' : 'Kapalı', 'bool', true) + '</div>' +
      (v.acik !== false ? alan('Vitrin başlığı', girdi('site.anasayfa.vitrin.etiket', v.etiket)) +
        '<div class="p-alan"><span class="p-etiket">Hangi araçlar görünsün?</span><div class="p-cipler">' +
        '<button class="p-cip" type="button" data-eylem="vitrin-mod" data-mod="secili" aria-pressed="' + (v.mod !== 'otomatik') + '">Benim seçtiklerim</button>' +
        '<button class="p-cip" type="button" data-eylem="vitrin-mod" data-mod="otomatik" aria-pressed="' + (v.mod === 'otomatik') + '">Otomatik: en yeni araçlar</button></div></div>' + vitrinIc
        : '<p class="p-aciklama" style="margin:0">Vitrin kapalı; ana sayfada görünmüyor. Açınca seçtiğin araçlar geri gelir.</p>') +
      '</section>' +

      '<section class="p-kart"><h2>Bölümler</h2><p class="p-aciklama">Ana sayfadaki bölümleri aç, kapat ve sırala.</p>' +
      sira.filter(function (b) { return BOLUMLER[b]; }).map(function (b, i, dizi) {
        var acik = b === 'vitrin' ? v.acik !== false : A[b + 'Acik'] !== 'kapali';
        return '<div class="p-bolum"><span class="ad">' + esc(BOLUMLER[b]) + '</span>' +
          anahtar(b === 'vitrin' ? 'site.anasayfa.vitrin.acik' : 'site.anasayfa.' + b + 'Acik', acik, '', b === 'vitrin' ? 'bool' : 'acikkapali') +
          '<button class="p-ikon-dugme" type="button" data-eylem="bolum-tasi" data-id="' + b + '" data-yon="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Yukarı">↑</button>' +
          '<button class="p-ikon-dugme" type="button" data-eylem="bolum-tasi" data-id="' + b + '" data-yon="1"' + (i === dizi.length - 1 ? ' disabled' : '') + ' aria-label="Aşağı">↓</button></div>';
      }).join('') + '</section>';
  };

  function kapakOnizleGuncelle() {
    var el = document.getElementById('kapak-onizle');
    if (!el) return;
    var A = D.site.anasayfa, k = kapak();
    var p = (k.perde == null ? 55 : k.perde) / 100;
    var perde = k.yazi === 'acik'
      ? 'linear-gradient(90deg, rgba(10,16,24,' + Math.min(1, p + 0.1) + ') 0%, rgba(10,16,24,' + p * 0.55 + ') 100%)'
      : 'linear-gradient(90deg, color-mix(in srgb, var(--kagit) ' + Math.round(Math.min(100, p * 100 + 10)) + '%, transparent) 0%, color-mix(in srgb, var(--kagit) ' + Math.round(p * 55) + '%, transparent) 100%)';
    el.className = 'p-kapak-onizle' + (k.gorsel && k.yazi === 'acik' ? ' acik' : '');
    el.innerHTML = (k.gorsel ? '<img src="' + esc(onizleme(k.gorsel)) + '" alt="" style="object-position:' + esc(k.odak || 'center') + '"><span class="perde" style="background:' + perde + '"></span>' : '') +
      '<span class="yazi"><b>' + esc(A.baslik || 'Başlık') + '</b><span>' + esc(A.giris || '') + '</span></span>';
  }

  function vitrinAramaCiz(q) {
    var kutu = document.getElementById('vitrin-sonuc');
    if (!kutu) return;
    q = sade(q).trim();
    if (!q) { kutu.hidden = true; return; }
    var vl = vitrin().araclar;
    var bulunan = aktifAraclar().filter(function (a) { return vl.indexOf(a.id) === -1 && sade(a.ad + ' ' + a.id).indexOf(q) !== -1; }).slice(0, 8);
    kutu.innerHTML = bulunan.length ? bulunan.map(function (a) {
      return '<button type="button" data-eylem="vitrin-ekle" data-id="' + esc(a.id) + '">' + kucukLogo(a) + esc(a.ad) + '</button>';
    }).join('') : '<p class="p-bos" style="padding:10px">Eşleşen araç yok.</p>';
    kutu.hidden = false;
  }

  /* ---------- Görevler ---------- */

  CIZERLER.gorevler = function () {
    return '<section class="p-kart"><div class="p-kart-bas"><h2>Görev rehberleri</h2><button class="p-dugme vurgu" type="button" data-eylem="gorev-yeni">+ Yeni görev</button></div>' +
      '<p class="p-aciklama">Ana sayfadaki "Yapacağın işi seç" kutucukları. Sıra sitedeki sıradır.</p><ul class="p-liste">' +
      D.gorevler.map(function (g, i) {
        return '<li class="p-satir' + (g.gizli ? ' soluk' : '') + '"><span class="p-kucuk-logo y-' + esc(g.kategori) + '" style="background:var(--kart);color:' + esc(katRenk(g.kategori)) + '">' + (window.ikonCiz ? window.ikonCiz(g.ikon) : '') + '</span>' +
          '<span class="p-satir-ad"><strong>' + esc(g.baslik) + (g.gizli ? '<span class="p-rozet gri">Gizli</span>' : '') + '</strong><small>' + esc(katAd(g.kategori)) + ' · ' + (g.araclar || []).length + ' araç · ' + ((g.promptlar || []).length || (g.prompt ? 1 : 0)) + ' prompt</small></span>' +
          '<span class="p-satir-islem">' +
          '<button class="p-ikon-dugme" type="button" data-eylem="gorev-tasi" data-id="' + esc(g.id) + '" data-yon="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Yukarı">↑</button>' +
          '<button class="p-ikon-dugme" type="button" data-eylem="gorev-tasi" data-id="' + esc(g.id) + '" data-yon="1"' + (i === D.gorevler.length - 1 ? ' disabled' : '') + ' aria-label="Aşağı">↓</button>' +
          '<button class="p-dugme ikincil kucuk" type="button" data-eylem="gorev-duzenle" data-id="' + esc(g.id) + '">Düzenle</button>' +
          '<button class="p-dugme ikincil kucuk" type="button" data-eylem="gorev-gizle" data-id="' + esc(g.id) + '">' + (g.gizli ? 'Göster' : 'Gizle') + '</button>' +
          '<button class="p-ikon-dugme sil" type="button" data-eylem="gorev-sil" data-id="' + esc(g.id) + '" aria-label="' + esc(g.baslik) + ' görevini sil">✕</button></span></li>';
      }).join('') + '</ul></section>';
  };

  function gorevFormuAc(id) {
    var g = id ? gorevBul(id) : null;
    F = g ? kopya(g) : { id: '', baslik: '', kisa: '', ikon: 'metin', kategori: Object.keys(katlar())[0], sure: '', ozet: '', araclar: [], adimlar: [], promptlar: [], kontrol: [] };
    F._yeni = !g;
    F.araclar = F.araclar || [];
    F.promptlar = F.promptlar || [];
    F._adimlar = (F.adimlar || []).join('\n');
    F._kontrol = (F.kontrol || []).join('\n');
    formHatalari = {};
    gorunum = 'gorev';
    ciz();
    window.scrollTo(0, 0);
  }

  CIZERLER.gorev = function () {
    var ikonlar = Object.keys(window.IKONLAR || {});
    return '<button class="p-sayfa-geri" type="button" data-eylem="git" data-hedef="gorevler">← Görev listesine dön</button>' +
      '<section class="p-kart"><h2>' + (F._yeni ? 'Yeni görev' : esc(F.baslik)) + '</h2><p class="p-aciklama">Öğretmenin "ne yapmak istiyorum?" sorusuna cevap veren rehber.</p>' +
      '<div class="p-iki">' + alan('Başlık', girdi('F.baslik', F.baslik, ' placeholder="Örnek: Sunum hazırla"'), '', true) +
      alan('Kutucuk alt yazısı', girdi('F.kisa', F.kisa, ' placeholder="Slayt, poster, infografik"')) + '</div>' +
      '<div class="p-iki">' + alan('Kategori', '<select class="p-girdi" data-yol="F.kategori">' + Object.keys(katlar()).map(function (k) { return '<option value="' + esc(k) + '"' + (F.kategori === k ? ' selected' : '') + '>' + esc(katAd(k)) + '</option>'; }).join('') + '</select>', '', true) +
      alan('Tahminî süre', girdi('F.sure', F.sure, ' placeholder="10–15 dk"')) + '</div>' +
      '<div class="p-alan"><span class="p-etiket">İkon</span><div class="p-ikonlar">' + ikonlar.map(function (i) {
        return '<button type="button" data-eylem="gorev-ikon" data-ikon="' + esc(i) + '" aria-pressed="' + (F.ikon === i) + '" aria-label="' + esc(i) + '" title="' + esc(i) + '">' + window.ikonCiz(i) + '</button>';
      }).join('') + '</div></div>' +
      alan('Açıklama', metinAlani('F.ozet', F.ozet, 2)) +
      '<div class="p-alan"><span class="p-etiket">Önerilen araçlar</span>' +
      F.araclar.map(function (x, i) {
        var a = aracBul(x.id);
        return '<div class="p-alt-kart"><div class="p-alt-kart-bas"><strong>' + (i === 0 ? 'İlk tercih: ' : '') + esc(a ? a.ad : x.id + ' (silinmiş)') + '</strong>' +
          '<button class="p-ikon-dugme" type="button" data-eylem="gorev-arac-tasi" data-i="' + i + '" data-yon="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Yukarı">↑</button>' +
          '<button class="p-ikon-dugme" type="button" data-eylem="gorev-arac-tasi" data-i="' + i + '" data-yon="1"' + (i === F.araclar.length - 1 ? ' disabled' : '') + ' aria-label="Aşağı">↓</button>' +
          '<button class="p-ikon-dugme sil" type="button" data-eylem="gorev-arac-sil" data-i="' + i + '" aria-label="Çıkar">✕</button></div>' +
          '<input class="p-girdi" data-yol="F.araclar.' + i + '.neden" value="' + esc(x.neden || '') + '" placeholder="Bu iş için neden bu araç?"></div>';
      }).join('') +
      '<select class="p-girdi" data-eylem-degis="gorev-arac-ekle" style="max-width:320px"><option value="">+ Araç ekle…</option>' +
      aktifAraclar().filter(function (a) { return !F.araclar.some(function (x) { return x.id === a.id; }); }).map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.ad) + '</option>'; }).join('') + '</select></div>' +
      alan('Adım adım', metinAlani('F._adimlar', F._adimlar, 4, ' placeholder="Her satıra bir adım"')) +
      '<div class="p-alan"><span class="p-etiket">Hazır promptlar</span>' +
      F.promptlar.map(function (p, i) {
        return '<div class="p-alt-kart"><div class="p-alt-kart-bas"><strong>Prompt ' + (i + 1) + '</strong><button class="p-ikon-dugme sil" type="button" data-eylem="gorev-prompt-sil" data-i="' + i + '" aria-label="Promptu sil">✕</button></div>' +
          '<input class="p-girdi" data-yol="F.promptlar.' + i + '.baslik" value="' + esc(p.baslik || '') + '" placeholder="Başlık" style="margin-bottom:8px">' +
          '<textarea class="p-girdi" data-yol="F.promptlar.' + i + '.prompt" rows="4" placeholder="Değişecek yerleri [köşeli parantez] içine yaz">' + esc(p.prompt || '') + '</textarea></div>';
      }).join('') +
      '<button class="p-dugme ikincil kucuk" type="button" data-eylem="gorev-prompt-ekle">+ Prompt ekle</button></div>' +
      alan('Kullanmadan önce kontrol listesi', metinAlani('F._kontrol', F._kontrol, 3, ' placeholder="Her satıra bir madde"')) +
      '<div class="p-dugmeler"><button class="p-dugme vurgu" type="button" data-eylem="gorev-kaydet">Kaydet</button>' +
      '<button class="p-dugme ikincil" type="button" data-eylem="git" data-hedef="gorevler">Vazgeç</button></div></section>';
  };

  function gorevKaydet() {
    formHatalari = {};
    if (!(F.baslik || '').trim()) formHatalari['F.baslik'] = 'Başlığı yaz.';
    if (Object.keys(formHatalari).length) { ciz(); return; }
    var g = {};
    Object.keys(F).forEach(function (k) { if (k.charAt(0) !== '_') g[k] = F[k]; });
    g.baslik = F.baslik.trim();
    g.adimlar = (F._adimlar || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    g.kontrol = (F._kontrol || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    g.promptlar = (F.promptlar || []).filter(function (p) { return (p.prompt || '').trim(); });
    if (F._yeni) {
      delete g.id;
      g = Object.assign({ id: kimlik(g.baslik, D.gorevler.map(function (x) { return x.id; })) }, g);
      D.gorevler.push(g);
    } else {
      D.gorevler[D.gorevler.indexOf(gorevBul(F.id))] = g;
    }
    kirlet('gorevler');
    git('gorevler');
    bildir(g.baslik + ' kaydedildi. Siteye göndermek için Yayınla.');
  }

  /* ---------- Görünüm ---------- */

  CIZERLER.gorunum = function () {
    var S = D.site, T = D.tema;
    var temalar = window.PANEL_TEMALAR || {};
    var yazilar = window.PANEL_YAZI_TIPLERI || [];
    var sekiller = [['yuvarlak', 'Yuvarlak'], ['yumusak', 'Yumuşak kare'], ['altigen', 'Altıgen']];
    return '<section class="p-kart"><h2>Kimlik</h2><p class="p-aciklama">Site adı ve logolar. Logolar üst menüde ve alt bilgide görünür.</p>' +
      '<div class="p-iki">' + alan('Site adı', girdi('site.ad', S.ad), 'Tarayıcı sekmesinde görünür.') + alan('Okul / kurum adı', girdi('site.okul', S.okul), 'Alt bilgide görünür.') + '</div>' +
      '<div class="p-iki">' + gorselYuvasi('Marka logosu (açık zemin)', S.markaLogo, 'site', 'markaLogo', 'genis sigdir') +
      gorselYuvasi('Marka logosu (koyu zemin)', S.markaLogoKoyu, 'site', 'markaLogoKoyu', 'genis sigdir koyu', 'Alt bilgide kullanılır; beyaz yazılı sürüm.') + '</div>' +
      '<div class="p-iki">' + gorselYuvasi('Sponsor logosu', S.sponsorLogo, 'site', 'sponsorLogo', '', 'Marka logosunun hemen yanında görünür.') +
      alan('Sponsor adı', girdi('site.sponsorAd', S.sponsorAd), 'Logonun üzerine gelince görünür.') + '</div>' +
      gorselYuvasi('Kare site ikonu', S.logo, 'site', 'logo', '', 'Marka logosu yoksa kullanılır.') +
      '</section>' +
      '<section class="p-kart"><h2>Tema</h2><p class="p-aciklama">Hazır bir renk teması seç. Kategori renkleri değişmez; onları Kategoriler bölümünden ayarlarsın.</p>' +
      '<div class="p-temalar">' + Object.keys(temalar).map(function (k) {
        var h = temalar[k], r = h.renkler;
        return '<button type="button" data-eylem="tema-sec" data-tema="' + esc(k) + '" aria-pressed="' + (T.hazir === k) + '"><span class="seritler"><i style="background:' + r.kagit + '"></i><i style="background:' + r.altin + '"></i><i style="background:' + r.koyu + '"></i><i style="background:' + r.tebesir + '"></i></span><strong>' + esc(h.ad) + '</strong><small>' + esc(h.aciklama) + '</small></button>';
      }).join('') + '</div>' +
      '<div class="p-iki" style="margin-top:16px"><div class="p-alan"><span class="p-etiket">Görev ikonlarının biçimi</span><div class="p-cipler">' +
      sekiller.map(function (s) { return '<button class="p-cip" type="button" data-eylem="tema-sekil" data-deger="' + s[0] + '" aria-pressed="' + ((T.sekil || 'yuvarlak') === s[0]) + '">' + s[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="p-alan"><span class="p-etiket">Yazı tipi</span><div class="p-cipler">' +
      yazilar.map(function (y, i) { return '<button class="p-cip" type="button" data-eylem="tema-yazi" data-i="' + i + '" aria-pressed="' + (T.serif === y.serif && T.sans === y.sans) + '">' + esc(y.ad) + '</button>'; }).join('') + '</div></div></div>' +
      '</section>';
  };

  /* ---------- Gelişmiş: genel düzenleyici ---------- */

  var ETIKETLER = {
    ad: 'Ad', baslik: 'Başlık', aciklama: 'Açıklama', giris: 'Giriş metni', metin: 'Metin', not: 'Not', url: 'Bağlantı', adres: 'Adres', durum: 'Durum', id: 'Kimlik',
    yapma: 'Yapılmaması gerekenler', yap: 'Bunun yerine', ilkeler: 'İlkeler', kontrol: 'Kontrol listesi', yasNot: 'Yaş tablosu notu', kaynaklar: 'Resmî kaynaklar',
    adimlar: 'Adımlar', ilkPrompt: 'İlk prompt', turler: 'Yapay zekâ türleri', terimler: 'Terimler', zayif: 'Zayıf prompt', zayifNeden: 'Neden zayıf', guclu: 'Güçlü prompt parçaları',
    en: 'İngilizce adı', araclar: 'Örnek araçlar', terim: 'Terim', anlam: 'Anlamı', no: 'Numara', ustEtiket: 'Üst etiket', aramaYerTutucu: 'Arama kutusu yazısı', aramaDugme: 'Arama düğmesi',
    gorevlerBaslik: 'Görevler başlığı', gorevlerBaglantiYazi: 'Görevler bağlantı yazısı', aliskanliklarBaslik: 'Alışkanlıklar başlığı', aliskanliklar: 'Alışkanlıklar',
    altNot: 'Alt bilgi notu (boşsa otomatik)', altPanelYazi: 'Alt bilgideki panel bağlantısı yazısı', aiArkaplan: 'Hareketli yapay zekâ arka planı', aiYogunluk: 'Arka plan yoğunluğu',
    camEfekt: 'Cam efekti', ustMenu: 'Üst menü', altBilgi: 'Alt bilgi', altPanelBaglanti: 'Alt bilgide panel bağlantısı'
  };
  function etiketBul(k) {
    if (ETIKETLER[k]) return ETIKETLER[k];
    if (/^\d+$/.test(k)) return (+k + 1) + '.';
    var s = k.replace(/Acik$/, ' görünsün').replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g, '$1 $2').toLocaleLowerCase('tr');
    return s.charAt(0).toLocaleUpperCase('tr') + s.slice(1);
  }

  function genel(deger, yol, etiket) {
    if (Array.isArray(deger)) {
      var nesne = deger.length && typeof deger[0] === 'object';
      return '<fieldset><legend>' + esc(etiket) + '</legend>' +
        deger.map(function (d, i) {
          var ic = nesne ? genel(d, yol + '.' + i, (i + 1) + '.') : genelYaprak(d, yol + '.' + i, '');
          return '<div style="display:flex;gap:8px;align-items:flex-start"><div style="flex:1;min-width:0">' + ic + '</div>' +
            '<button class="p-ikon-dugme sil" type="button" data-eylem="dizi-sil" data-yol="' + esc(yol) + '" data-i="' + i + '" aria-label="Sil" style="margin-top:' + (nesne ? '18px' : '0') + '">✕</button></div>';
        }).join('') +
        '<button class="p-dugme ikincil kucuk" type="button" data-eylem="dizi-ekle" data-yol="' + esc(yol) + '" style="margin-bottom:10px">+ Ekle</button></fieldset>';
    }
    if (deger && typeof deger === 'object') {
      return '<fieldset><legend>' + esc(etiket) + '</legend>' + Object.keys(deger).map(function (k) {
        var d = deger[k];
        return (d && typeof d === 'object') ? genel(d, yol + '.' + k, etiketBul(k)) : genelYaprak(d, yol + '.' + k, etiketBul(k));
      }).join('') + '</fieldset>';
    }
    return genelYaprak(deger, yol, etiket);
  }

  function genelYaprak(d, yol, etiket) {
    var ic;
    if (typeof d === 'boolean') return '<div class="p-alan">' + anahtar(yol, d, etiket) + '</div>';
    if (typeof d === 'number') ic = '<input class="p-girdi" type="number" data-yol="' + esc(yol) + '" data-tur="sayi" value="' + esc(d) + '">';
    else if (d === 'acik' || d === 'kapali') return '<div class="p-alan">' + anahtar(yol, d === 'acik', etiket, 'acikkapali') + '</div>';
    else if (/^#[0-9a-f]{6}$/i.test(d || '')) ic = '<span class="p-genel-renk"><input type="color" data-yol="' + esc(yol) + '" data-tur="renk" value="' + esc(d) + '"><input class="p-girdi" data-yol="' + esc(yol) + '" value="' + esc(d) + '"></span>';
    else if (String(d || '').length > 70 || String(d || '').indexOf('\n') !== -1) ic = '<textarea class="p-girdi" rows="3" data-yol="' + esc(yol) + '">' + esc(d) + '</textarea>';
    else ic = '<input class="p-girdi" data-yol="' + esc(yol) + '" value="' + esc(d == null ? '' : d) + '">';
    return etiket ? '<label class="p-alan"><span>' + esc(etiket) + '</span>' + ic + '</label>' : '<div class="p-alan">' + ic + '</div>';
  }

  function anasayfaDiger() {
    var A = D.site.anasayfa, o = {};
    Object.keys(A).forEach(function (k) {
      if (['vitrin', 'kapak', 'sira', 'baslik', 'giris', 'defterAcik', 'gorevlerAcik', 'aliskanliklarAcik'].indexOf(k) === -1) o[k] = A[k];
    });
    return o;
  }

  var GELISMIS = [
    ['promptOrnek', 'Prompt Atölyesi: zayıf ve güçlü örnek', 'rehber.promptOrnek', 'rehber'],
    ['promptFormul', 'Prompt Atölyesi: beş parça', 'rehber.promptFormul', 'rehber'],
    ['guvenlik', 'Güvenli Kullanım sayfası', 'rehber.guvenlik', 'rehber'],
    ['baslangic', 'Yeni Başlayanlar sayfası', 'rehber.baslangic', 'rehber'],
    ['anasayfa', 'Ana sayfa yazıları ve küçük ayarlar', 'site.anasayfa', 'site', anasayfaDiger],
    ['sayfalar', 'Sayfa başlıkları ve bölümler', 'site.sayfalar', 'site'],
    ['menu', 'Üst menü', 'site.menu', 'site'],
    ['gorunumAyar', 'Arka plan, cam efekti ve alt bilgi', 'site.gorunum', 'site'],
    ['ucretler', 'Ücret etiketleri', 'site.ucretler', 'site'],
    ['siniflar', 'Sınıf düzeyleri (Prompt Atölyesi)', 'site.siniflar', 'site'],
    ['renkler', 'Tema renkleri (tek tek)', 'tema.renkler', 'tema']
  ];

  CIZERLER.gelismis = function () {
    return '<p class="p-aciklama" style="margin:0 0 16px;color:var(--soluk)">Seyrek değişen metinler ve ince ayarlar. Değişiklikler yine Yayınla ile siteye gider.</p>' +
      GELISMIS.map(function (g) {
        var deger = g[4] ? g[4]() : yolAl(D, g[2]);
        if (deger == null) return '';
        return '<details class="p-katlanir" data-katlanir="' + g[0] + '"' + (acikKatlanir[g[0]] ? ' open' : '') + '><summary>' + esc(g[1]) + '</summary><div class="p-katlanir-ic p-genel">' +
          (Array.isArray(deger) ? genel(deger, g[2], 'Liste') : Object.keys(deger).map(function (k) {
            var d = deger[k];
            return (d && typeof d === 'object') ? genel(d, g[2] + '.' + k, etiketBul(k)) : genelYaprak(d, g[2] + '.' + k, etiketBul(k));
          }).join('')) + '</div></details>';
      }).join('') +
      '<details class="p-katlanir" data-katlanir="yedek"' + (acikKatlanir.yedek ? ' open' : '') + '><summary>Yedek</summary><div class="p-katlanir-ic">' +
      '<p class="p-aciklama" style="color:var(--soluk)">Tüm içeriği tek dosya olarak indir; gerektiğinde geri yükle. Geri yüklenen içerik Yayınla deyince siteye gider.</p>' +
      '<div class="p-dugmeler"><button class="p-dugme ikincil" type="button" data-eylem="yedek-indir">Yedeği indir</button>' +
      '<span class="p-dugme ikincil p-dosya">Yedekten geri yükle<input type="file" accept="application/json,.json" id="yedek-yukle"></span></div></div></details>';
  };

  /* ---------- Yayınlama ---------- */

  function pencere(html) {
    var o = document.getElementById('p-ortu');
    if (!html) { if (o) o.remove(); return; }
    if (!o) { o = document.createElement('div'); o.id = 'p-ortu'; o.className = 'p-ortu'; document.body.appendChild(o); }
    o.innerHTML = '<div class="p-pencere" role="dialog" aria-modal="true" aria-labelledby="p-pencere-baslik">' + html + '</div>';
    var d = o.querySelector('button');
    if (d) d.focus();
  }

  function adimlarCiz(durum, ek) {
    var adimlar = [['gonder', 'Değişiklikler gönderiliyor'], ['site', 'Site güncelleniyor (yaklaşık 1 dakika)'], ['bitti', 'Yayında']];
    var sira = ['gonder', 'site', 'bitti'];
    var aktif = sira.indexOf(durum.adim);
    return '<h2 id="p-pencere-baslik">' + esc(durum.baslik) + '</h2><ul class="p-adim-liste">' + adimlar.map(function (a, i) {
      var cls = durum.hata && i === aktif ? 'hata' : i < aktif || durum.adim === 'bitti' ? 'tamam' : i === aktif ? 'aktif' : '';
      var isaret = cls === 'tamam' ? '✓' : cls === 'hata' ? '!' : cls === 'aktif' ? '<span class="p-donen"></span>' : '·';
      return '<li class="' + cls + '"><i>' + isaret + '</i>' + esc(a[1]) + '</li>';
    }).join('') + '</ul>' + (ek || '');
  }

  var yayinda = false;
  function yayinla() {
    if (yayinda) return;
    if (!degisiklikSayisi()) { bildir('Yayınlanacak değişiklik yok.'); return; }
    yayinda = true;
    var dosyalar = {};
    Object.keys(degisen).forEach(function (k) { if (DOSYALAR[k]) dosyalar[k] = D[k]; });
    var ozet = Object.keys(dosyalar).map(function (k) { return DOSYALAR[k]; });
    if (varliklar.length) ozet.push(varliklar.length + ' görsel');
    var mesaj = 'Panelden güncellendi: ' + ozet.join(', ');
    // Büyük görseller birden fazla isteğe bölünür; veri dosyaları ve silmeler son istekte gider.
    var partiler = [], parti = [], boyut = 0;
    varliklar.forEach(function (v) {
      if (parti.length && boyut + v.veri.length > PARTI_SINIRI) { partiler.push(parti); parti = []; boyut = 0; }
      parti.push(v); boyut += v.veri.length;
    });
    partiler.push(parti);
    pencere(adimlarCiz({ adim: 'gonder', baslik: 'Yayınlanıyor' }));

    var zincir = Promise.resolve();
    partiler.forEach(function (p, i) {
      var son = i === partiler.length - 1;
      zincir = zincir.then(function () {
        var govde = { varliklar: p.map(function (v) { return { yol: v.yol, veri: v.veri }; }), mesaj: mesaj + (partiler.length > 1 ? ' (' + (i + 1) + '/' + partiler.length + ')' : '') };
        if (son) { govde.dosyalar = dosyalar; govde.silinecek = silinecek.slice(); }
        if (!son && !govde.varliklar.length) return null;
        return istek('yayinla', govde).then(function (cevap) {
          varliklar = varliklar.filter(function (v) { return p.indexOf(v) === -1; });
          return cevap;
        });
      });
    });

    zincir.then(function (cevap) {
      degisen = {};
      silinecek = [];
      varliklar = [];
      taslakSil();
      bekleyenTaslak = null;
      sunucuSurum = cevap.surum || sunucuSurum;
      durumCiz();
      pencere(adimlarCiz({ adim: 'site', baslik: 'Yayınlanıyor' }, '<p>GitHub\'a kaydedildi. Site yenileniyor; bu pencereyi kapatabilirsin.</p><div class="p-dugmeler"><button class="p-dugme ikincil" type="button" data-eylem="pencere-kapat">Kapat</button></div>'));
      return canliyiBekle(cevap.surum);
    }).then(function (canli) {
      yayinda = false;
      if (!document.getElementById('p-ortu')) { bildir(canli ? 'Değişiklikler sitede yayında.' : 'Kaydedildi; site birkaç dakika içinde güncellenecek.'); return; }
      pencere(canli
        ? adimlarCiz({ adim: 'bitti', baslik: 'Yayında' }, '<p>Değişiklikler sitede. Açık bir sayfan varsa yenile.</p><div class="p-dugmeler"><a class="p-dugme vurgu" href="' + SITE_ADRESI + '" target="_blank" rel="noopener">Siteyi aç ↗</a><button class="p-dugme ikincil" type="button" data-eylem="pencere-kapat">Kapat</button></div>')
        : adimlarCiz({ adim: 'site', baslik: 'Kaydedildi' }, '<p>Değişiklikler GitHub\'a kaydedildi ama site henüz güncellenmedi. Birkaç dakika içinde yansır; yansımazsa Vercel panelindeki son yayına bak.</p><div class="p-dugmeler"><button class="p-dugme ikincil" type="button" data-eylem="pencere-kapat">Kapat</button></div>'));
      ciz();
    }).catch(function (h) {
      yayinda = false;
      taslakYaz();
      durumCiz();
      if (h.kod === 401) {
        pencere(null);
        girisCiz('Oturum süresi doldu. Tekrar giriş yap; değişikliklerin kaybolmadı.');
        return;
      }
      pencere(adimlarCiz({ adim: 'gonder', baslik: 'Yayınlanamadı', hata: true }, '<div class="p-hata-kutu">' + esc(h.message || 'Bilinmeyen hata.') + '</div><p>Değişikliklerin bu tarayıcıda duruyor; sorun giderilince tekrar Yayınla.</p><div class="p-dugmeler"><button class="p-dugme vurgu" type="button" data-eylem="yayinla-tekrar">Tekrar dene</button><button class="p-dugme ikincil" type="button" data-eylem="pencere-kapat">Kapat</button></div>'));
    });
  }

  function canliyiBekle(surum) {
    var baslangic = Date.now();
    return new Promise(function (coz) {
      (function dene() {
        surumOku().then(function (s) {
          if (surum && s === surum) return coz(true);
          if (Date.now() - baslangic > 180000) return coz(false);
          setTimeout(dene, 4000);
        });
      })();
    });
  }

  /* ---------- Olaylar ---------- */

  function degerCevir(el) {
    var tur = el.getAttribute('data-tur');
    if (tur === 'bool') return el.checked;
    if (tur === 'acikkapali') return el.checked ? 'acik' : 'kapali';
    if (tur === 'sayi') return el.value === '' ? 0 : Number(el.value);
    return el.value;
  }

  function baglaYaz(el) {
    var yol = el.getAttribute('data-yol');
    var deger = degerCevir(el);
    if (yol.indexOf('F.') === 0) {
      yolYaz(F, yol.slice(2), deger);
      if (formHatalari[yol]) { delete formHatalari[yol]; el.classList.remove('hatali'); var h = el.nextElementSibling; if (h && h.classList.contains('p-hata')) h.remove(); }
      return;
    }
    yolYaz(D, yol, deger);
    kirlet(yol.split('.')[0]);
    if (/^site\.kategoriler\..+\.renk$/.test(yol) && window.kategoriRenkleri) window.kategoriRenkleri(D.site.kategoriler);
    if (/^tema\.renkler\./.test(yol) && window.temaUygula) window.temaUygula(D.tema);
    if (el.type === 'color') {
      var es = el.parentNode.querySelector('input.p-girdi[data-yol="' + yol + '"]');
      if (es) es.value = deger;
    }
  }

  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el.id === 'arac-ara') {
      // Yalnızca liste yenilenir; arama kutusu odağını kaybetmesin.
      aracFiltre.q = el.value;
      var gecici = document.createElement('div');
      gecici.innerHTML = CIZERLER.araclar();
      document.getElementById('arac-liste').innerHTML = gecici.querySelector('#arac-liste').innerHTML;
      return;
    }
    if (el.id === 'vitrin-ara') { vitrinAramaCiz(el.value); return; }
    if (!el.hasAttribute('data-yol') || el.type === 'checkbox' || el.tagName === 'SELECT') return;
    baglaYaz(el);
    if (el.hasAttribute('data-ciz-kapak')) {
      kapakOnizleGuncelle();
      if (el.type === 'range') { var s = el.closest('.p-alan').querySelector('span'); if (s) s.textContent = 'Karartma: %' + el.value; }
    }
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.id === 'arac-kat') { aracFiltre.kat = el.value; ciz(); return; }
    if (el.id === 'yedek-yukle') { yedekYukle(el); return; }
    if (el.hasAttribute('data-yukle')) { gorselYukle(el); return; }
    if (el.getAttribute('data-eylem-degis') === 'gorev-arac-ekle') {
      if (el.value) { F.araclar.push({ id: el.value, neden: '' }); ciz(); }
      return;
    }
    if (!el.hasAttribute('data-yol')) return;
    if (el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'number') {
      baglaYaz(el);
      if (el.hasAttribute('data-ciz-kapak')) kapakOnizleGuncelle();
      if (el.type === 'checkbox' || el.hasAttribute('data-ciz')) ciz();
    }
  });

  document.addEventListener('toggle', function (e) {
    var k = e.target.getAttribute && e.target.getAttribute('data-katlanir');
    if (k) acikKatlanir[k] = e.target.open;
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var s = document.getElementById('vitrin-sonuc');
      if (s) s.hidden = true;
      if (document.getElementById('p-ortu') && !yayinda) pencere(null);
    }
    if (e.key === 'Enter' && e.target.id === 'kat-yeni-ad') { e.preventDefault(); EYLEMLER['kat-ekle'](); }
  });

  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'giris-form') return;
    e.preventDefault();
    var dugme = e.target.querySelector('button[type=submit]');
    dugme.disabled = true;
    dugme.textContent = 'Kontrol ediliyor…';
    istek('giris', { sifre: e.target.sifre.value }).then(function () {
      oturum.giris = true;
      uygulamaBaslat();
    }).catch(function (h) { girisCiz(h.message); });
  });

  function tasi(dizi, i, yon) {
    var j = i + yon;
    if (j < 0 || j >= dizi.length) return false;
    var x = dizi[i]; dizi[i] = dizi[j]; dizi[j] = x;
    return true;
  }

  var EYLEMLER = {
    git: function (el) {
      var odak = el.getAttribute('data-odak');
      if (el.getAttribute('data-hedef') === 'araclar') aracFiltre.ozel = '';
      git(el.getAttribute('data-hedef'));
      document.getElementById('p-yan').classList.remove('acik');
      if (odak) { var k = document.getElementById('kart-' + odak); if (k) k.scrollIntoView({ block: 'start' }); }
    },
    menu: function () { document.getElementById('p-yan').classList.toggle('acik'); },
    cikis: function () {
      istek('cikis', {}).catch(function () { return null; }).then(function () { oturum.giris = false; girisCiz(); });
    },
    yayinla: yayinla,
    'yayinla-tekrar': function () { pencere(null); yayinla(); },
    'pencere-kapat': function () { pencere(null); },
    'taslak-devam': function () {
      var t = bekleyenTaslak;
      D = t.D; degisen = t.degisen || {}; varliklar = t.varliklar || []; silinecek = t.silinecek || [];
      bekleyenTaslak = null;
      if (window.temaUygula) window.temaUygula(D.tema);
      if (window.kategoriRenkleri) window.kategoriRenkleri(D.site.kategoriler);
      taslakYaz();
      ciz();
      bildir('Taslak geri yüklendi. Bitince Yayınla.');
    },
    'taslak-at': function () {
      if (!confirm('Yayınlanmamış değişiklikler silinsin mi? Bu geri alınamaz.')) return;
      bekleyenTaslak = null;
      taslakSil();
      ciz();
    },
    filtre: function (el) { aracFiltre.ozel = el.getAttribute('data-ozel') || ''; gorunum = 'araclar'; F = null; ciz(); },

    'arac-yeni': function () { aracFormuAc(null); },
    'arac-duzenle': function (el) { aracFormuAc(el.getAttribute('data-id')); },
    'arac-kaydet': function (el) { aracKaydet(!!el.getAttribute('data-yayinla')); },
    'arac-vazgec': function () {
      if (F && F._eklenenVarliklar) F._eklenenVarliklar.forEach(function (y) { eskiGorseliSil(y); });
      taslakYaz();
      git('araclar');
    },
    'arac-sil': function (el) { aracSil(el.getAttribute('data-id')); },
    'arac-gizle': function (el) {
      var a = aracBul(el.getAttribute('data-id'));
      if (a.gizli) delete a.gizli; else a.gizli = true;
      kirlet('araclar');
      ciz();
    },
    'arac-kat': function (el) {
      var k = el.getAttribute('data-kat');
      var i = F.kategori.indexOf(k);
      if (i === -1) F.kategori.push(k); else F.kategori.splice(i, 1);
      delete formHatalari['F.kategori'];
      ciz();
    },
    'arac-ucret': function (el) { F.ucret = el.getAttribute('data-ucret'); ciz(); },
    'gorsel-kaldir': function (el) { gorselKaldir(el.getAttribute('data-hedef'), el.getAttribute('data-veri')); },

    'vitrin-degistir': function (el) {
      var id = el.getAttribute('data-id');
      var vl = vitrin().araclar;
      var i = vl.indexOf(id);
      if (i === -1) vl.push(id); else vl.splice(i, 1);
      kirlet('site');
      ciz();
      var a = aracBul(id);
      bildir(a ? a.ad + (i === -1 ? ' vitrine eklendi.' : ' vitrinden çıkarıldı.') : 'Vitrin güncellendi.');
    },
    'vitrin-ekle': function (el) {
      var vl = vitrin().araclar;
      var id = el.getAttribute('data-id');
      if (vl.indexOf(id) === -1) vl.push(id);
      kirlet('site');
      ciz();
      var g = document.getElementById('vitrin-ara');
      if (g) g.focus();
    },
    'vitrin-tasi': function (el) {
      var vl = vitrin().araclar;
      if (tasi(vl, vl.indexOf(el.getAttribute('data-id')), +el.getAttribute('data-yon'))) { kirlet('site'); ciz(); }
    },
    'vitrin-temizle': function () {
      if (!confirm('Vitrindeki tüm araçlar çıkarılsın mı?')) return;
      vitrin().araclar = [];
      kirlet('site');
      ciz();
    },
    'vitrin-mod': function (el) { vitrin().mod = el.getAttribute('data-mod'); if (!vitrin().adet) vitrin().adet = 10; kirlet('site'); ciz(); },
    'kapak-yazi': function (el) { kapak().yazi = el.getAttribute('data-deger'); kirlet('site'); ciz(); },
    'bolum-tasi': function (el) {
      var A = D.site.anasayfa;
      var sira = (A.sira || []).slice();
      Object.keys(BOLUMLER).forEach(function (b) { if (sira.indexOf(b) === -1) sira.push(b); });
      if (tasi(sira, sira.indexOf(el.getAttribute('data-id')), +el.getAttribute('data-yon'))) { A.sira = sira; kirlet('site'); ciz(); }
    },

    'kat-ekle': function () {
      var g = document.getElementById('kat-yeni-ad');
      var ad = (g.value || '').trim();
      if (!ad) { g.focus(); bildir('Kategori adını yaz.'); return; }
      var K = katlar();
      var id = kimlik(ad, Object.keys(K));
      var kullanilan = Object.keys(K).map(function (k) { return (K[k].renk || '').toLowerCase(); });
      K[id] = { ad: ad, baslik: ad, aciklama: '', renk: HAZIR_RENKLER.find(function (r) { return kullanilan.indexOf(r) === -1; }) || HAZIR_RENKLER[0] };
      kirlet('site');
      if (window.kategoriRenkleri) window.kategoriRenkleri(D.site.kategoriler);
      ciz();
      bildir(ad + ' kategorisi eklendi.');
    },
    'kat-renk': function (el) {
      katlar()[el.getAttribute('data-id')].renk = el.getAttribute('data-renk');
      kirlet('site');
      if (window.kategoriRenkleri) window.kategoriRenkleri(D.site.kategoriler);
      ciz();
    },
    'kat-tasi': function (el) {
      var ids = Object.keys(katlar());
      if (tasi(ids, ids.indexOf(el.getAttribute('data-id')), +el.getAttribute('data-yon'))) { katSirala(ids); kirlet('site'); ciz(); }
    },
    'kat-sil': function (el) {
      var id = el.getAttribute('data-id');
      var kullanim = D.araclar.some(function (a) { return (a.kategori || []).indexOf(id) !== -1; }) || D.gorevler.some(function (g) { return g.kategori === id; });
      if (kullanim) { katSilinecek = id; ciz(); return; }
      if (!confirm(katAd(id) + ' kategorisi silinsin mi?')) return;
      katSil(id, null);
    },
    'kat-tasi-sil': function () { katSil(katSilinecek, document.getElementById('kat-hedef').value); },
    'kat-sil-vazgec': function () { katSilinecek = null; ciz(); },

    'gorev-yeni': function () { gorevFormuAc(null); },
    'gorev-duzenle': function (el) { gorevFormuAc(el.getAttribute('data-id')); },
    'gorev-kaydet': gorevKaydet,
    'gorev-tasi': function (el) {
      if (tasi(D.gorevler, D.gorevler.indexOf(gorevBul(el.getAttribute('data-id'))), +el.getAttribute('data-yon'))) { kirlet('gorevler'); ciz(); }
    },
    'gorev-gizle': function (el) {
      var g = gorevBul(el.getAttribute('data-id'));
      if (g.gizli) delete g.gizli; else g.gizli = true;
      kirlet('gorevler');
      ciz();
    },
    'gorev-sil': function (el) {
      var g = gorevBul(el.getAttribute('data-id'));
      if (!confirm(g.baslik + ' görevi silinsin mi?')) return;
      D.gorevler.splice(D.gorevler.indexOf(g), 1);
      kirlet('gorevler');
      ciz();
    },
    'gorev-ikon': function (el) { F.ikon = el.getAttribute('data-ikon'); ciz(); },
    'gorev-arac-tasi': function (el) { if (tasi(F.araclar, +el.getAttribute('data-i'), +el.getAttribute('data-yon'))) ciz(); },
    'gorev-arac-sil': function (el) { F.araclar.splice(+el.getAttribute('data-i'), 1); ciz(); },
    'gorev-prompt-ekle': function () { F.promptlar.push({ baslik: '', prompt: '' }); ciz(); },
    'gorev-prompt-sil': function (el) { F.promptlar.splice(+el.getAttribute('data-i'), 1); ciz(); },

    'tema-sec': function (el) {
      var h = (window.PANEL_TEMALAR || {})[el.getAttribute('data-tema')];
      if (!h) return;
      D.tema.hazir = el.getAttribute('data-tema');
      D.tema.semasi = h.semasi;
      D.tema.renkler = kopya(h.renkler);
      kirlet('tema');
      if (window.temaUygula) window.temaUygula(D.tema);
      if (window.kategoriRenkleri) window.kategoriRenkleri(D.site.kategoriler);
      ciz();
    },
    'tema-sekil': function (el) { D.tema.sekil = el.getAttribute('data-deger'); kirlet('tema'); if (window.temaUygula) window.temaUygula(D.tema); ciz(); },
    'tema-yazi': function (el) {
      var y = (window.PANEL_YAZI_TIPLERI || [])[+el.getAttribute('data-i')];
      D.tema.serif = y.serif; D.tema.sans = y.sans;
      kirlet('tema');
      if (window.temaUygula) window.temaUygula(D.tema);
      ciz();
    },

    'dizi-ekle': function (el) {
      var yol = el.getAttribute('data-yol');
      var dizi = yolAl(D, yol);
      var ornek = dizi.length ? dizi[dizi.length - 1] : '';
      dizi.push(ornek && typeof ornek === 'object' ? bosalt(kopya(ornek)) : '');
      kirlet(yol.split('.')[0]);
      ciz();
    },
    'dizi-sil': function (el) {
      var yol = el.getAttribute('data-yol');
      yolAl(D, yol).splice(+el.getAttribute('data-i'), 1);
      kirlet(yol.split('.')[0]);
      ciz();
    },
    'yedek-indir': function () {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(D, null, 2)], { type: 'application/json' }));
      a.download = 'rehber-yedek-' + bugun() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
  };

  function bosalt(o) {
    Object.keys(o).forEach(function (k) {
      if (typeof o[k] === 'string') o[k] = '';
      else if (Array.isArray(o[k])) o[k] = [];
      else if (o[k] && typeof o[k] === 'object') bosalt(o[k]);
    });
    return o;
  }

  function yedekYukle(input) {
    var dosya = input.files && input.files[0];
    if (!dosya) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var y = JSON.parse(r.result);
        var tamam = y && typeof y.site === 'object' && Array.isArray(y.araclar) && Array.isArray(y.gorevler);
        if (!tamam) throw new Error();
        if (!confirm('Yedekteki içerik şimdiki içeriğin yerine geçsin mi? Yayınla demeden siteye gitmez.')) return;
        Object.keys(DOSYALAR).forEach(function (k) { if (y[k] != null) { D[k] = y[k]; degisen[k] = true; } });
        taslakYaz();
        if (window.temaUygula) window.temaUygula(D.tema);
        if (window.kategoriRenkleri) window.kategoriRenkleri(D.site.kategoriler);
        ciz();
        bildir('Yedek yüklendi. Kontrol et ve Yayınla.');
      } catch (e) {
        bildir('Bu dosya geçerli bir yedek değil.');
      }
    };
    r.readAsText(dosya);
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-eylem]');
    if (!el) {
      var s = document.getElementById('vitrin-sonuc');
      if (s && !e.target.closest('.p-ekle-ara')) s.hidden = true;
      return;
    }
    var f = EYLEMLER[el.getAttribute('data-eylem')];
    if (f) { e.preventDefault(); f(el); }
  });

  /* ---------- Başlangıç ---------- */

  function uygulamaBaslat() {
    if (!bekleyenTaslak && !degisiklikSayisi()) {
      var t = taslakOku();
      var dolu = t && (Object.keys(t.degisen || {}).length || (t.varliklar || []).length || (t.silinecek || []).length);
      if (dolu) bekleyenTaslak = t; else if (t) taslakSil();
    }
    if (bekleyenTaslak) gorunum = 'baslangic';
    ciz();
  }

  function baslat() {
    if (location.protocol === 'file:') { kapiCiz('dosya'); return; }
    Promise.all([surumOku(), istek('oturum')]).then(function (s) {
      sunucuSurum = s[0];
      oturum = s[1];
      var k = oturum.kurulum || {};
      if (!k.sifre || !k.token) kurulumCiz(oturum);
      else if (!oturum.giris) girisCiz();
      else uygulamaBaslat();
    }).catch(function () { kapiCiz('sunucu-yok'); });
  }

  baslat();
})();
