// كلام الإشعارات بلغة الموبايل اللي هتوصله: نفس قواميس الواجهة
const fs = require('fs'), path = require('path'), vm = require('vm');
const box = {}; box.window = box; vm.createContext(box);
for (const f of ['en', 'sa']) vm.runInContext(fs.readFileSync(path.join(__dirname, `../public/js/${f}.js`), 'utf8'), box);
module.exports = (text, { lang = 'ar', country = 'EG' } = {}) => (text && (lang === 'en' || country === 'SA') && /[\u0600-\u06FF]/.test(text) ? box.sayWith(String(text), lang === 'en') : text);
