/* POST /api/giris
   Panel girişi: şifreyi ADMIN_SIFRE ile karşılaştırır, doğruysa oturum çerezi verir.
   Ortak mantık: api/_ortak.js */

'use strict';

const ortak = require('./_ortak');

module.exports = function (req, res) {
  return ortak.girisIsle(req, res, ortak.vercelAyari(process.env));
};
