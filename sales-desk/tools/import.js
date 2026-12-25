'use strict';
// node tools/import.js companies.csv   Loads a company list. Safe to run again: team edits are kept.
const fs = require('fs'), path = require('path');
const { parseCSV } = require('../lib/util');
const db = require('../db').open(path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'sales.db'));
const t = Date.now();
console.log(require('../lib/core')(db).importRows(parseCSV(fs.readFileSync(process.argv[2], 'utf8'))), `${Date.now() - t}ms`, `${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
