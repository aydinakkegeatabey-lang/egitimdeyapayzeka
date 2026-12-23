/* POST /api/cikis
   Panelden çıkış: oturum çerezini siler.
   Ortak mantık: api/_ortak.js */

'use strict';

const ortak = require('./_ortak');

module.exports = function (req, res) {
  return ortak.cikisIsle(req, res, ortak.vercelAyari(process.env));
};
