/* GET /api/oturum
   Panelin oturum ve kurulum durumunu bildirir (gizli bilgi döndürmez).
   Ortak mantık: api/_ortak.js */

'use strict';

const ortak = require('./_ortak');

module.exports = function (req, res) {
  return ortak.oturumIsle(req, res, ortak.vercelAyari(process.env));
};
