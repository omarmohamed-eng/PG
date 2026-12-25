// نسخة الشاشات حسب آخر دولة اتفتحت على الجهاز
let sa = false; try { sa = localStorage.getItem('metr-country') === 'SA'; } catch { /* المتصفح قافل التخزين */ }
import(sa ? '/sa/app.js' : '/app.js');
