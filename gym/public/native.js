/* مزايا التطبيق على الموبايل (أندرويد / آيفون): تشتغل بس جوه التطبيق، والموقع العادي ما يتأثرش */
const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const NP = NATIVE ? window.Capacitor.Plugins : {};
if (NATIVE) document.documentElement.classList.add('native');

const remindPrefs = () => ({ meals: true, water: true, workout: true, classes: true, ...JSON.parse(localStorage.getItem('gym-rem') || '{}') });
const native = {
  /* اهتزاز خفيف عند نجاح عملية مهمة */
  tap(kind = 'LIGHT') { NP.Haptics?.impact({ style: kind }).catch(() => {}); },
  ok() { NP.Haptics?.notification({ type: 'SUCCESS' }).catch(() => {}); },
  /* لون شريط الحالة حسب شكل التطبيق */
  bar() {
    if (!NP.StatusBar) return;
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0c0e0d';
    const light = document.documentElement.classList.contains('t2');
    NP.StatusBar.setBackgroundColor({ color: bg }).catch(() => {});
    NP.StatusBar.setStyle({ style: light ? 'LIGHT' : 'DARK' }).catch(() => {});
  },
  /* تذكيرات على الموبايل للمتدرب: نهاية الاشتراك، الحصص المحجوزة، تمرين اليوم */
  async remind() {
    const LN = NP.LocalNotifications;
    if (!LN || state.me?.role !== 'member') return;
    try {
      let p = await LN.checkPermissions();
      if (p.display === 'prompt' || p.display === 'prompt-with-rationale') p = await LN.requestPermissions();
      if (p.display !== 'granted') return;
      const [d, classes] = await Promise.all([api('/member/home'), api('/classes')]);
      const pending = await LN.getPending();
      if (pending.notifications.length) await LN.cancel({ notifications: pending.notifications.map((x) => ({ id: x.id })) });
      const out = [], now = Date.now(), at = (day, hm) => new Date(`${day}T${hm}:00+03:00`);
      const s = d.subscription;
      if (s) for (const k of [3, 1]) { const when = at(plusDays(s.end_date, -k), '10:00'); if (when > now) out.push({ id: 100 + k, title: L('اشتراكك قرب يخلص', 'Your plan ends soon'), body: L(`باقي ${k} ${k === 1 ? 'يوم' : 'أيام'}، جدّد من التطبيق بضغطة`, `${k} day${k === 1 ? '' : 's'} left. Renew in one tap`), schedule: { at: when }, extra: { link: '#/plan' } }); }
      for (let i = 0; i < 7; i++) {
        const day = plusDays(state.today, i), name = dayName(day);
        classes.filter((c) => c.mine && c.day === name).forEach((c, j) => { const [h, m] = c.time.split(':').map(Number), when = new Date(at(day, c.time).getTime() - 3600e3); if (when > now) out.push({ id: 200 + i * 10 + j, title: L(`حصة ${c.title} بعد ساعة`, `${tr(c.title)} in one hour`), body: L('مكانك محجوز، متتأخرش 💪', 'Your spot is booked, see you there 💪'), schedule: { at: when }, extra: { link: '#/classes' } }); void h; void m; });
        const w = d.workouts.find((x) => x.day === name);
        if (w) { const when = at(day, '17:00'); if (when > now && !(i === 0 && w.done_today)) out.push({ id: 300 + i, title: L(`تمرين النهارده: ${w.title}`, `Today's workout: ${tr(w.title)}`), body: L(`${w.exercises.length} تمارين مستنيينك`, `${w.exercises.length} exercises waiting for you`), schedule: { at: when }, extra: { link: '#/workouts' } }); }
      }
      // تذكيرات اليوم كله: الوجبات والمية (المتدرب يقدر يقفلها من حسابي)
      const R = remindPrefs(), nu = await api('/member/today').catch(() => null);
      if (nu?.profile) for (let i = 0; i < 3; i++) {
        const day = plusDays(state.today, i);
        if (R.meals && nu.plan_meals.length) [['breakfast', '08:30'], ['lunch', '14:00'], ['dinner', '20:00']].forEach(([m, hm], j) => { const when = at(day, hm); if (when > now && !(i === 0 && nu.checks.includes(m))) out.push({ id: 400 + i * 10 + j, title: L(`وقت ${mealName(m)}`, `${mealName(m)} time`), body: L('افتح نظامك وعلّم على الوجبة لما تاكلها', 'Open your plan and tick the meal once you eat it'), schedule: { at: when }, extra: { link: '#/diet' } }); });
        if (R.water) ['11:00', '15:00', '18:30'].forEach((hm, j) => { const when = at(day, hm); if (when > now) out.push({ id: 500 + i * 10 + j, title: L('اشرب مية 💧', 'Drink some water 💧'), body: L(`هدفك ${nu.profile.water} كوبايات النهارده`, `Your goal is ${nu.profile.water} glasses today`), schedule: { at: when }, extra: { link: '#/diet' } }); });
      }
      if (!R.workout) for (let k = out.length - 1; k >= 0; k--) if (out[k].id >= 300 && out[k].id < 400) out.splice(k, 1);
      if (!R.classes) for (let k = out.length - 1; k >= 0; k--) if (out[k].id >= 200 && out[k].id < 300) out.splice(k, 1);
      if (out.length) await LN.schedule({ notifications: out });
    } catch (e) { console.warn('remind', e); }
  },
};

if (NATIVE) {
  /* زرار الرجوع في أندرويد: يقفل النافذة المفتوحة، أو يرجع صفحة، أو يخرج من الرئيسية */
  NP.App?.addListener('backButton', () => {
    if (!$('#modal').hidden) return closeModal();
    if (location.hash && location.hash !== '#/' && location.hash !== '#') return history.back();
    NP.App.exitApp();
  });
  /* لما المتدرب يضغط على تنبيه، يفتح الصفحة المناسبة */
  NP.LocalNotifications?.addListener('localNotificationActionPerformed', (a) => { const link = a.notification?.extra?.link; if (link) location.hash = link; });
  /* لما التطبيق يرجع من الخلفية، نحدّث الصفحة والتذكيرات */
  NP.App?.addListener('resume', () => { if (state.me) { route(); native.remind(); } });
  window.addEventListener('load', () => { setTimeout(() => NP.SplashScreen?.hide().catch(() => {}), 300); native.bar(); });
}
