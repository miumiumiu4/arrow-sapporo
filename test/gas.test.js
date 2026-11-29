// 受け口GAS（gas/Code.gs）を、Google のサービスを偽物に置き換えて動かす：node --test test/
// 本物のスプレッドシート・メールには何もしない
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(props) {
  const rows = [], mails = [];
  const sheet = {
    getRange: () => ({ setValues: v => rows.push(...v) }),
    setFrozenRows() {},
    appendRow: r => rows.push(r)
  };
  const ctx = {
    console,
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: t => ({ text: t, setMimeType() { return this; } })
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (props || {})[k] || null }) },
    SpreadsheetApp: { getActive: () => ({ getSheetByName: () => null, insertSheet: () => sheet }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: (d, tz, f) => f.replace(/[yMdHms]/g, '0') },
    MailApp: { sendEmail: o => mails.push(o) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../gas/Code.gs'), 'utf8'), ctx);
  return { ctx, rows, mails };
}

const good = {
  type: '見積もりがほしい', name: 'テスト', phone: '000-0000-0000', email: 'test@example.invalid',
  address: 'テスト住所', date1: '2026-12-10', time1: '午前（9〜12時）', total: 12000, lines: [['家庭用 分解洗浄 1台', 12000]],
  subject: '【テスト】', body: 'テスト本文', note: '=1+1'
};
const post = (ctx, d) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(d) }, parameter: {} }).text);

test('正しい申し込みは記録されて ok:true と受付番号を返す', () => {
  const { ctx, rows, mails } = load({ NOTIFY_EMAIL: 'owner@example.invalid' });
  const r = post(ctx, good);
  assert.strictEqual(r.ok, true);
  assert.match(r.id, /^A-/);
  assert.strictEqual(rows.length, 2);              // 見出し＋1行
  assert.strictEqual(rows[1][0], r.id);
  assert.strictEqual(mails.length, 1);             // 担当者への知らせだけ
  assert.strictEqual(mails[0].to, 'owner@example.invalid');
});

test('数式に見える入力は文字として記録する', () => {
  const { ctx, rows } = load({});
  post(ctx, good);
  assert.ok(rows[1].includes("'=1+1"));
});

test('TEST_MODE=1 のときは記録だけしてメールは送らない', () => {
  const { ctx, rows, mails } = load({ NOTIFY_EMAIL: 'owner@example.invalid', TEST_MODE: '1' });
  assert.strictEqual(post(ctx, good).ok, true);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(mails.length, 0);
});

test('必須が欠けていたら ok:false で記録しない', () => {
  const { ctx, rows } = load({});
  const r = post(ctx, Object.assign({}, good, { phone: '' }));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(rows.length, 0);
});

test('メールの形がおかしければ ok:false', () => {
  const { ctx } = load({});
  assert.strictEqual(post(ctx, Object.assign({}, good, { email: 'abc' })).ok, false);
});

test('人には見えない欄に入力があれば受け付けない（ボット対策）', () => {
  const { ctx, rows } = load({});
  assert.strictEqual(post(ctx, Object.assign({}, good, { website: 'http://spam' })).ok, false);
  assert.strictEqual(rows.length, 0);
});

test('壊れた本文でも落ちずに ok:false を返す', () => {
  const { ctx } = load({});
  const r = JSON.parse(ctx.doPost({ postData: { contents: '{壊れた' }, parameter: {} }).text);
  assert.strictEqual(r.ok, false);
});

test('doGet は動いているかの確認だけを返す', () => {
  const { ctx, rows } = load({});
  assert.strictEqual(JSON.parse(ctx.doGet().text).ok, true);
  assert.strictEqual(rows.length, 0);
});
