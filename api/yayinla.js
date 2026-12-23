/* POST /api/yayinla
   Panelden gelen değişiklikleri doğrular ve GitHub'a tek commit olarak yazar; Vercel siteyi yeniden yayınlar.
   Ortak mantık: api/_ortak.js */

'use strict';

const ortak = require('./_ortak');

module.exports = function (req, res) {
  return ortak.yayinlaIsle(req, res, ortak.vercelAyari(process.env));
};
