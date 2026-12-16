import { describe, expect, it } from 'vitest';
import { pickTargets, sitemapUrls } from '../tools/analytics/fetch-index-status.mjs';

describe('URL inspection targets', () => {
  const urls = sitemapUrls('<url><loc>https://tv-fit.com/</loc></url><url><loc>https://tv-fit.com/sony/</loc></url>'
    + '<url><loc>https://tv-fit.com/sony/kj-55x81l/</loc></url><url><loc>https://tv-fit.com/lg/</loc></url>');
  const now = Date.parse('2026-12-20T00:00:00Z');
  const previous = new Map([
    ['/', { verdict: 'PASS', inspected: '2026-12-19T00:00:00Z' }],
    ['/sony/', { verdict: 'PASS', inspected: '2026-12-01T00:00:00Z' }],
    ['/sony/kj-55x81l/', { verdict: 'NEUTRAL', inspected: '2026-12-18T00:00:00Z' }],
  ]);

  it('checks new pages first, then pages not yet indexed, then stale indexed pages', () => {
    expect(pickTargets(urls, previous, 10, now)).toEqual(['https://tv-fit.com/lg/', 'https://tv-fit.com/sony/kj-55x81l/', 'https://tv-fit.com/sony/']);
  });

  it('stops at the daily limit', () => {
    expect(pickTargets(urls, previous, 1, now)).toEqual(['https://tv-fit.com/lg/']);
  });
});
