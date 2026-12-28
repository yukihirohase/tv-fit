import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

// ダッシュボードは1枚の HTML なので、目印の間のコードを取り出して確かめる。値はすべてテスト用
const html = readFileSync('tools/quality-dashboard/index.html', 'utf8');
const code = html.slice(html.indexOf('/* az-parser:start'), html.indexOf('/* az-parser:end */'));
const { azParse, azMerge, azText } = new Function(`${code}; return { azParse, azMerge, azText };`)();

const EN = `Fee-Earnings reports from 2026-12-01 to 2026-12-10
Category,Name,ASIN,Seller,Tracking ID,Date Shipped,Price($),Items Shipped,Returns,Revenue($),Ad Fees($),Device Type Group
Test,"Fixture, stand",FIXTURE001,X,tvfit-22,2026-12-03 10:00:00,"10,000",1,0,"10,000",300.5,DESKTOP
Test,Fixture B,FIXTURE002,X,tvfit-22,2026-12-05,2000,0,1,-2000,-60,MOBILE
Test,Other site,FIXTURE003,X,other-22,2026-12-05,2000,1,0,2000,60,MOBILE
`;
const JA = '商品名\tASIN\tトラッキングID\t発送日\t発送済み商品数\t返品\t発送済み商品の収益(¥)\t紹介料率\t紹介料(¥)\nテスト用\tFIXTURE004\ttvfit-22\t2026/12/8\t2\t0\t¥4,000\t3%\t¥120\n';
const col = (row: unknown[], i: number) => row[i];

describe('Amazon の売上レポート', () => {
  it('英語の列：発送・返品を読み、別のトラッキングIDを除く', () => {
    const r = azParse(EN);
    expect([r.from, r.through, r.rows.length, r.otherTags]).toEqual(['2026-12-01', '2026-12-10', 2, 1]);
    expect(r.rows[0].slice(7, 12)).toEqual(['Fixture, stand', 'FIXTURE001', 1, 10000, 300.5]);
    expect(r.rows.map((x: unknown[]) => [col(x, 4), col(x, 11)])).toEqual([['shipped', 300.5], ['returned', -60]]);
  });
  it('日本語の列とタブ区切り：紹介料率を紹介料と取り違えない', () => {
    const r = azParse(JA);
    expect(r.rows[0].slice(1, 2)).toEqual(['2026-12-08']);
    expect(r.rows[0].slice(9, 12)).toEqual([2, 4000, 120]);
  });
  it('売上が無い期間も、取り込み済みの期間として残す', () => {
    const r = azParse('Fee-Earnings reports from 2026-12-01 to 2026-12-10\nASIN,Date Shipped,Ad Fees\n');
    expect([r.from, r.through, r.rows]).toEqual(['2026-12-01', '2026-12-10', []]);
  });
  it('注文レポートや読めない値は、推測せずに断る', () => {
    expect(() => azParse('Name,ASIN,Date,Qty,Price\nA,B,2026-12-01,1,100\n')).toThrow('売上レポート');
    expect(() => azParse('a,b\n1,2\n')).toThrow('ASIN');
    expect(() => azParse('ASIN,Date Shipped,Ad Fees\nA,12/05/2026,10\n')).toThrow('発送日');
    expect(() => azParse('ASIN,Date Shipped,Ad Fees\nA,2026-12-05,x1\n')).toThrow('数字');
  });
  it('同じ期間の取り込み直しは入れ替え、離れた期間は別に残す', () => {
    const a = azMerge(null, null, azParse(EN), 5, 'now');
    const b = azMerge(a.orders, a.meta, azParse(EN), 9, 'now');
    expect([b.orders.rows, b.meta.last_mtime]).toEqual([a.orders.rows, 9]);
    const c = azMerge(b.orders, b.meta, azParse('from 2026-12-20 to 2026-12-21\nASIN,Date Shipped,Ad Fees\nZ,2026-12-20,1\n'), 1, 'now');
    expect(c.orders.count).toBe(3);
    expect(c.meta).toMatchObject({ from: '2026-12-01', through: '2026-12-21', windows: ['2026-12-01/2026-12-10', '2026-12-20/2026-12-21'], last_mtime: 9 });
  });
  it('zip と Shift_JIS を開く', async () => {
    const name = Buffer.from('1-Fee-Earnings-CSV.csv'), body = deflateRawSync(Buffer.from(JA));
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(body.length, 20); cen.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + body.length, 16);
    expect(await azText(new Uint8Array(Buffer.concat([local, name, body, cen, name, end])))).toBe(JA);
    expect(await azText(new Uint8Array([0x94, 0xad, 0x91, 0x97, 0x93, 0xfa]))).toBe('発送日');
  });
});
