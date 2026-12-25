'use strict';
// node tools/refresh.js changes.jsonl   Applies corrections to a loaded list, one { id, old, new } per line. Team edits are kept.
const fs = require('fs'), path = require('path');
const db = require('../db').open(path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'sales.db'));
console.log(require('../lib/core')(db).refreshRows(fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))));
