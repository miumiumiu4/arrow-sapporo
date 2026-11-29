/**
 * エアコン清掃救急隊（arrow-sapporo）申し込みの受け口（Google Apps Script）
 *
 * apply.html から POST（本文は JSON、Content-Type: text/plain）される。
 *   - スプレッドシートの「申込」タブに1行足す
 *   - 担当者へ「新しい申し込みが来ました」のメールを1通送る（宛先はスクリプトプロパティ NOTIFY_EMAIL）
 *   - {"ok":true,"id":"A-…"} の JSON を返す。失敗は {"ok":false,"error":"…"}
 * お客様への自動返信はしない（担当者が内容を見て折り返す運用のため）。
 *
 * 置き方は README の「申し込みの受け口（GAS）」を見る。
 * スクリプトプロパティ：
 *   NOTIFY_EMAIL  担当者のメールアドレス（コードやGitHubには書かない）
 *   SHEET_ID      記録するスプレッドシートのID（空なら、このスクリプトがつながっているスプレッドシート）
 *   TEST_MODE     "1" のとき、メールを送らずに記録だけする（試し送り用）
 */
var SHEET_NAME = '申込';
var HEADER = ['受付番号', '受付日時', 'ご用件', '定期清掃も相談', '概算（円）', '台数とオプション',
  '業種・建物', 'メーカー・型番', '設置場所', '気になる症状',
  '第一希望', '第二希望', '第三希望',
  '会社名・店舗名', 'ご担当者名', '電話番号', 'メール', 'ご住所', '駐車場', 'ご連絡方法', 'ご要望・備考', '送信元ページ'];

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// 動いているかの確認だけ（何も記録しない）
function doGet() {
  return json_({ ok: true, service: 'arrow-sapporo-apply' });
}

function doPost(e) {
  try {
    var d = parse_(e);
    var err = validate_(d);
    if (err) return json_({ ok: false, error: err });
    var id = record_(d);
    notify_(id, d);
    return json_({ ok: true, id: id });
  } catch (x) {
    console.error(x);
    return json_({ ok: false, error: 'server' });
  }
}

function parse_(e) {
  var raw = (e && e.postData && e.postData.contents) || '';
  var d = {};
  try { d = JSON.parse(raw); } catch (x) { d = {}; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) d = {};
  // フォームの形（application/x-www-form-urlencoded）で来ても受け取れるように
  if (e && e.parameter) Object.keys(e.parameter).forEach(function (k) { if (d[k] == null) d[k] = e.parameter[k]; });
  return d;
}

function str_(v, max) {
  var s = v == null ? '' : String(v).trim();
  s = s.slice(0, max || 500);
  // 数式として読まれないように
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function validate_(d) {
  if (d.website) return 'spam';            // 人には見えない欄（ボット対策）に何か入っていたら受け付けない
  var need = ['name', 'phone', 'email', 'address', 'date1'];
  for (var i = 0; i < need.length; i++) if (!String(d[need[i]] || '').trim()) return 'missing:' + need[i];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(d.email).trim()) || String(d.email).length > 254) return 'email';
  return '';
}

function sheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function record_(d) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = sheet_();
    var now = new Date();
    var id = 'A-' + Utilities.formatDate(now, 'Asia/Tokyo', 'yyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 900 + 100);
    var lines = Array.isArray(d.lines) ? d.lines.map(function (l) { return Array.isArray(l) ? l[0] : String(l); }).join('\n') : '';
    var when = function (date, time) { return date ? str_(date, 20) + ' ' + str_(time, 30) : ''; };
    sh.appendRow([
      id, Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'),
      str_(d.type, 50), d.regular ? 'はい' : '', Number(d.total) || 0, str_(lines, 2000),
      str_(d.business, 100), str_(d.model, 200), str_(d.places, 300), str_(d.symptoms, 300),
      when(d.date1, d.time1), when(d.date2, d.time2), when(d.date3, d.time3),
      str_(d.company, 200), str_(d.name, 100), str_(d.phone, 30), str_(d.email, 254), str_(d.address, 300),
      str_(d.parking, 50), str_(d.contact, 50), str_(d.note, 2000), str_(d.page, 300)
    ]);
    return id;
  } finally {
    lock.releaseLock();
  }
}

function notify_(id, d) {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('TEST_MODE') === '1') return;   // 試し送りのときはメールを送らない
  var to = p.getProperty('NOTIFY_EMAIL');
  if (!to) return;
  var subject = String(d.subject || ('【' + (d.type || '申し込み') + '】')).slice(0, 200) + '（' + id + '）';
  var body = '受付番号：' + id + '\n\n' + String(d.body || '').slice(0, 10000);
  MailApp.sendEmail({ to: to, subject: subject, body: body, replyTo: String(d.email || '').trim() || undefined });
}
