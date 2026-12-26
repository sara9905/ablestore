// Store screenshots of the live getablestore.com pages, in Arabic, Hebrew and English.
// The account API is answered with sample data (marked as such below), so signed-in screens can be shown.
// Run: npm i playwright@1 && npx playwright install --with-deps chromium && node shoot.mjs
import { chromium } from 'playwright';
import fs from 'fs';
const SITE = 'https://getablestore.com';
const TOK = 'a'.repeat(32), SES = 'b'.repeat(64);
const now = Date.now(), ago = h => new Date(now - h * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
const until = new Date(now + 26 * 864e5).toISOString();
const S = { // sample data only, for screenshots
 ar: {me: 'ريم', jobs: [['plumb','naz','urgent','أحمد','تسريب ماء تحت مغسلة المطبخ، أحتاج سبّاكًا اليوم.'],['elec','hfa','week','منى','تركيب ثلاث نقاط كهرباء جديدة في الصالون.'],['ac','naz','flex','خالد','صيانة مكيّفين قبل الصيف وتنظيف الفلاتر.']],
      q: [[250,'اليوم بعد الظهر','أصل خلال ساعتين، القطع مشمولة بالسعر.','يوسف','يوسف للصيانة'],[300,'غدًا صباحًا','خبرة 12 سنة، ضمان على العمل.','رامي','رامي للتمديدات'],[320,'اليوم مساءً','','وسيم','']], desc:'تسريب ماء تحت مغسلة المطبخ، أحتاج سبّاكًا اليوم.'},
 he: {me: 'נועה', jobs: [['plumb','tlv','urgent','יוסי','נזילה מתחת לכיור במטבח, צריך אינסטלטור היום.'],['elec','hfa','week','מיכל','התקנת שלוש נקודות חשמל חדשות בסלון.'],['ac','jlm','flex','דני','טיפול בשני מזגנים לפני הקיץ וניקוי פילטרים.']],
      q: [[250,'היום אחר הצהריים','מגיע תוך שעתיים, החלקים כלולים במחיר.','אבי','אבי שירותי אינסטלציה'],[300,'מחר בבוקר','12 שנות ניסיון, אחריות על העבודה.','רון','רון התקנות'],[320,'היום בערב','','עומר','']], desc:'נזילה מתחת לכיור במטבח, צריך אינסטלטור היום.'},
 en: {me: 'Noa', jobs: [['plumb','tlv','urgent','Daniel','Water leak under the kitchen sink, need a plumber today.'],['elec','hfa','week','Maya','Install three new power outlets in the living room.'],['ac','naz','flex','Omar','Service two AC units before summer and clean the filters.']],
      q: [[250,'This afternoon','I can be there within two hours, parts included.','Yosef','Yosef Repairs'],[300,'Tomorrow morning','12 years of experience, work guaranteed.','Rami','Rami Installations'],[320,'This evening','','Wasim','']], desc:'Water leak under the kitchen sink, need a plumber today.'},
};
function api(lang, path) {
  const s = S[lang];
  const user = {email: 'sample@example.com', name: s.me, phone: '050-000-0000', lang, paid: true, paid_until: until, renews: true, cancelled: false, free: false, due: false, needs_profile: false, has_pass: true};
  if (path.startsWith('me')) return {ok: true, user, billing: true};
  if (path.startsWith('auth/config')) return {ok: true, google: '', apple: ''};
  if (path.startsWith('mine')) return {ok: true, jobs: [{token: TOK, cat: 'plumb', city: 'naz', status: 'open', created_at: ago(2)}], pros: [{token: TOK, biz: s.q[0][4]}]};
  if (path.startsWith('pro/jobs')) return {ok: true, pro: {name: s.q[0][3], biz: s.q[0][4], trades: ['plumb','elec','ac'], cities: ['naz','hfa','tlv','jlm']},
    jobs: s.jobs.map(([cat, city, timing, name, descr], i) => ({id: 10 + i, created_at: ago(1 + i * 3), name, cat, city, timing, descr, lang, status: 'open', hired_quote: null, my_quote: i === 2 ? 99 : null, my_price: i === 2 ? 280 : null, won: 0}))};
  if (path.startsWith('job')) return {ok: true, job: {id: 10, created_at: ago(2), name: s.me, cat: 'plumb', city: lang === 'ar' ? 'naz' : 'tlv', timing: 'urgent', descr: s.desc, lang, status: 'open', hired_quote: null},
    quotes: s.q.map(([price, avail, note, name, biz], i) => ({id: 20 + i, created_at: ago(1 - i * 0.2), price, avail, note, name, biz, langs: lang === 'en' ? 'en,he' : lang + ',en'}))};
  return {ok: true};
}
const SHOTS = [
  ['1-home', l => `/?lang=${l}`],
  ['2-request', l => `/join/?type=cust&lang=${l}`],
  ['3-quotes', l => `/my/?t=${TOK}&lang=${l}`],
  ['4-pro-jobs', l => `/pro/?t=${TOK}&lang=${l}`],
  ['5-account', l => `/account/?lang=${l}`],
];
const DEVICES = {
  'android-phone': {viewport: {width: 360, height: 640}, deviceScaleFactor: 3, isMobile: true, hasTouch: true},   // 1080x1920
  'iphone-6.9':   {viewport: {width: 430, height: 932}, deviceScaleFactor: 3, isMobile: true, hasTouch: true},   // 1290x2796
};
const out = process.argv[2] || 'out';
const browser = await chromium.launch();
for (const [dev, opt] of Object.entries(DEVICES)) for (const lang of ['ar', 'he', 'en']) {
  const ctx = await browser.newContext({...opt, locale: lang, serviceWorkers: 'block'});
  await ctx.addInitScript(([ses, l]) => { localStorage.setItem('ablestore.session', ses); localStorage.setItem('ablestore.lang', l); }, [SES, lang]);
  await ctx.route('**/api/v2/**', r => { const p = r.request().url().split('/api/v2/')[1]; r.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS'}, body: JSON.stringify(api(lang, p))}); });
  const page = await ctx.newPage();
  for (const [name, url] of SHOTS) {
    await page.goto(SITE + url(lang), {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800);
    fs.mkdirSync(`${out}/${dev}/${lang}`, {recursive: true});
    await page.screenshot({path: `${out}/${dev}/${lang}/${name}.png`});
    console.log(dev, lang, name, page.url());
  }
  await ctx.close();
}
await browser.close();
