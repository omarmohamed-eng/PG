// كلام الإشعارات اللي بتوصل على الموبايل بصياغة بلد المدرسة. نفس قاموس الواجهة (public/js/sa.js)
const { sayIt } = require('../public/js/sa');
module.exports = (country, s) => (country === 'SA' ? sayIt(s) : s);
