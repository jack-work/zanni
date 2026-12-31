'use strict';
const crypto = require('crypto');

module.exports = (version, sums) => version + '-' + crypto.createHash('sha256').update(sums).digest('hex').slice(0, 12);
