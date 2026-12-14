import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStandSalesRank, sortBySalesRank, standSalesRank } from '../src/lib/stand-sales-rank';
import { loadCatalog } from '../src/lib/csv';

describe('スタンド・壁掛け金具の売れ筋順', () => {
  it('data/stand-sales-rank.csv は正しい形で、登録済みの品番だけを含む', () => {
    const table = parseStandSalesRank(readFileSync('data/stand-sales-rank.csv', 'utf8'));
    const stands = new Map(loadCatalog('data').stands.map(stand => [stand.id, stand.sku]));
    expect(table.size).toBeGreaterThan(0);
    expect([...table.keys()].filter(id => !stands.has(id))).toEqual([]);
    for (const line of readFileSync('data/stand-sales-rank.csv', 'utf8').trim().split(/\r?\n/u).slice(1)) {
      const [id, sku] = line.split(',');
      expect(stands.get(id!), id).toBe(sku);
    }
    expect(standSalesRank('sanwa-100-lad001')).toBe(1);
    expect(standSalesRank('FICTION-NONE')).toBeNull();
  });

  it('ヘッダー違い・順位の誤り・重複はエラー', () => {
    expect(() => parseStandSalesRank('品番,順位\nA,1')).toThrow('ヘッダー');
    expect(() => parseStandSalesRank('stand_id,sku,rank\na,A,0')).toThrow('2行目');
    expect(() => parseStandSalesRank('stand_id,sku,rank\na,A,x')).toThrow('2行目');
    expect(() => parseStandSalesRank('stand_id,sku,rank\nA,A,1')).toThrow('2行目');
    expect(() => parseStandSalesRank('stand_id,sku,rank\na,A,1\na,A,2')).toThrow('重複');
  });

  it('順位の順に並べ、同じ順位は元の順、順位の無いものは最後', () => {
    const table = parseStandSalesRank('﻿stand_id,sku,rank\r\nb,B,1\r\nc,C,2\r\nd,D,2\r\n');
    const sorted = sortBySalesRank(['x', 'd', 'c', 'y', 'b'], id => id, table);
    expect(sorted).toEqual(['b', 'd', 'c', 'x', 'y']);
  });
});
