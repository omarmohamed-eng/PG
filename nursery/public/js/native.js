// مزايا الموبايل: بتشتغل جوه تطبيق أندرويد وآيفون بس، والموقع العادي ما يتأثرش
const CAP = window.Capacitor?.isNativePlatform?.() ? window.Capacitor : null, NP = CAP?.Plugins || {}, OS = CAP?.getPlatform() || 'web';
if (CAP) document.documentElement.classList.add('native', `os-${OS}`);
const hush = (p) => p?.catch?.(() => {});
const buzz = (ok = true) => hush(NP.Haptics?.[ok ? 'impact' : 'notification']?.(ok ? { style: 'LIGHT' } : { type: 'WARNING' }));
const topBar = () => hush(NP.StatusBar?.setStyle({ style: DARK || $('.auth .ph') ? 'DARK' : 'LIGHT' })); // DARK معناها كلام فاتح

// أندرويد جوه التطبيق مفيهوش صوت المتصفح، فالألعاب بتستخدم صوت الموبايل نفسه
let VOICES = []; const TTS = OS === 'android' ? NP.TextToSpeech : null;
hush(TTS?.getSupportedLanguages().then((r) => { VOICES = r.languages || []; }));
const sayNative = (text, lang) => { const v = VOICES.find((x) => x.replace('_', '-') === lang) || VOICES.find((x) => x.startsWith(lang.slice(0, 2))); if (!v) return false; hush(TTS.speak({ text, lang: v, rate: 0.82 })); return true; };

// الإشعارات والتطبيق مقفول: أندرويد بيسأل السيرفر كل ربع ساعة. آيفون محتاج حساب Apple للمطورين
const alertsOn = async () => NP.Phone && (await NP.LocalNotifications.checkPermissions()).display === 'granted';
async function alerts(askFirst) {
  if (!NP.Phone || !ME) return false;
  if (askFirst && (await NP.LocalNotifications.checkPermissions()).display !== 'granted') await NP.LocalNotifications.requestPermissions();
  const on = await alertsOn(); await NP.Phone.alerts({ on, lang: LANG, after: ME.last_note || 0 }); return on;
}
async function openLink() { const link = (await NP.Phone?.link())?.link; if (link && ME) location.hash = link; }

// بعد الدخول، وبعد كل تحديث للحساب
async function nativeReady(first) {
  if (!CAP) return; topBar(); const asked = localStorage.getItem('asked-alerts');
  if (NP.Phone) { if (first) localStorage.setItem('asked-alerts', '1'); await alerts(first && !asked).catch(() => {}); if (first) await openLink(); }
}
if (CAP) {
  NP.App?.addListener('backButton', () => {
    const d = [...document.querySelectorAll('dialog[open]')].at(-1); if (d) return d.close();
    if ($('#game')) return ACT[G ? 'ghub' : 'gexit']();
    const k = location.hash.replace(/^#\/?/, ''); if (!ME || !k || k === home()) return NP.App.minimizeApp(); history.back();
  });
  NP.App?.addListener('resume', () => { if (!ME) return; hush(openLink()); if (!$('#game') && !$('dialog[open]')) refresh(); });
}
