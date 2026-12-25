// اللي بيشتغل جوه تطبيق الموبايل بس: التذكيرات، الميكروفون، وحفظ الملفات.
const C = globalThis.Capacitor;
export const native = !!C?.isNativePlatform?.();
const P = () => C?.Plugins || {};
export const haptic = () => { if (native) P().Haptics?.impact({ style: 'LIGHT' }).catch(() => {}); };

export async function askNotify() {
  if (native) return (await P().LocalNotifications.requestPermissions()).display === 'granted';
  return 'Notification' in window && (await Notification.requestPermission()) === 'granted';
}
export async function canNotify() {
  if (native) return (await P().LocalNotifications.checkPermissions()).display === 'granted';
  return 'Notification' in window && Notification.permission === 'granted';
}
let queue = Promise.resolve();
// list: [{at:Date,title,body}] بنمسح القديم ونجدول من الأول
export function schedule(list) {
  if (!native) return;
  queue = queue.then(async () => {
    const L = P().LocalNotifications, { notifications } = await L.getPending();
    if (notifications.length) await L.cancel({ notifications: notifications.map(({ id }) => ({ id })) });
    if (!list.length || !(await canNotify())) return;
    await L.createChannel?.({ id: 'renewals', name: 'فكرني', importance: 4, visibility: 0 }).catch(() => {});
    await L.schedule({ notifications: list.slice(0, 60).map((n, i) => ({ id: i + 1, title: n.title, body: n.body, channelId: 'renewals', schedule: { at: n.at, allowWhileIdle: true } })) });
  }).catch((e) => console.error('notify', e));
}
export const setWidget = (data) => { if (native) P().FakkarniWidget?.set({ data: data ? JSON.stringify(data) : '' }).catch(() => {}); };
export async function saveFile(name, type, text) {
  if (native) {
    const r = await P().Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    await P().Share.share({ title: name, url: r.uri }).catch(() => {}); return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const Web = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const canListen = native || !!Web;
export async function listen(lang) {
  if (native) {
    const S = P().SpeechRecognition;
    if (!(await S.available()).available) throw new Error('unsupported');
    if ((await S.requestPermissions()).speechRecognition !== 'granted') throw new Error('denied');
    const r = await S.start({ language: lang, maxResults: 1, partialResults: false, popup: false }); return r?.matches?.[0] || '';
  }
  return new Promise((ok, no) => {
    const r = new Web(); let text = ''; r.lang = lang; r.interimResults = false;
    r.onresult = (e) => { text = e.results[0][0].transcript; }; r.onerror = (e) => no(new Error(e.error === 'not-allowed' ? 'denied' : e.error)); r.onend = () => ok(text); r.start();
  });
}
export function onBack(f) { if (native) P().App?.addListener('backButton', () => { if (!f()) P().App.minimizeApp(); }); }
