import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { changedUrls, parseSitemap } from '../scripts/indexnow.mjs';

describe('IndexNow', () => {
  const xml = '<urlset>\n  <url><loc>https://tv-fit.com/</loc></url>\n'
    + '  <url><loc>https://tv-fit.com/sony/kj-55x81l/</loc><lastmod>2026-12-10</lastmod></url>\n'
    + '  <url><loc>https://tv-fit.com/lg/oled55c3pja/</loc><lastmod>2026-12-16</lastmod></url>\n</urlset>\n';

  it('reads URLs and lastmod from the sitemap', () => {
    expect([...parseSitemap(xml)]).toEqual([
      ['https://tv-fit.com/', ''],
      ['https://tv-fit.com/sony/kj-55x81l/', '2026-12-10'],
      ['https://tv-fit.com/lg/oled55c3pja/', '2026-12-16'],
    ]);
  });

  it('sends only new URLs and URLs whose lastmod changed', () => {
    const previous = new Map([['https://tv-fit.com/', ''], ['https://tv-fit.com/sony/kj-55x81l/', '2026-12-01']]);
    expect(changedUrls(parseSitemap(xml), previous)).toEqual(['https://tv-fit.com/sony/kj-55x81l/', 'https://tv-fit.com/lg/oled55c3pja/']);
    expect(changedUrls(parseSitemap(xml), new Map())).toHaveLength(3);
  });

  it('publishes the key file at the site root with the same key as the script', () => {
    const key = readFileSync('scripts/indexnow.mjs', 'utf8').match(/const KEY = '([0-9a-f]{32})'/)?.[1];
    expect(key).toBeTruthy();
    expect(readdirSync('public')).toContain(`${key}.txt`);
    expect(readFileSync(`public/${key}.txt`, 'utf8')).toBe(key);
  });
});
