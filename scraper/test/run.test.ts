import type { Sql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { scrape } from '../src/run';

/** Stands in for the database: no cities to crawl, and finishing the run fails. */
function brokenFinish() {
  const queries: { text: string; values: unknown[] }[] = [];
  const sql = async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const text = parts.join('?');
    queries.push({ text, values });
    if (text.includes('insert into scrape_runs')) return [{ id: '7' }];
    if (text.includes('finish_scrape_run')) throw new Error('canceling statement due to statement timeout');
    return [];
  };
  return { sql: Object.assign(sql, { json: (v: unknown) => v }) as unknown as Sql, queries };
}

describe('scrape', () => {
  it('marks the run failed and still reports the error when finishing fails', async () => {
    const { sql, queries } = brokenFinish();
    const fetchImpl = (async () => new Response('')) as typeof fetch;
    await expect(scrape({ sql, fetchImpl, politeness: { delayMs: 0 }, log: () => {} })).rejects.toThrow(/statement timeout/);
    const last = queries[queries.length - 1];
    expect(last.text).toContain("set status = 'failed'");
    expect(last.values).toEqual([[{ url: '', error: 'finish: canceling statement due to statement timeout' }], 7]);
  });
});
