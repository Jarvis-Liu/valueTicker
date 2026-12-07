/** @file 隔离验证近七日只读 SQL；不读取密钥，不访问或修改生产 Supabase。 */
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { PGlite } from '../node_modules/.cache/rank-sql-check/node_modules/@electric-sql/pglite/dist/index.js'

/** 仅进程内的 PostgreSQL 测试实例，结束后销毁。 */
const db = new PGlite()
try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  await db.exec(await readFile(new URL('../supabase/migrations/202611300001_fund_flow_leaderboard.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../supabase/migrations/202612070001_fund_rank_recent.sql', import.meta.url), 'utf8'))
  await db.exec(`
    insert into public.fund_rank_days(trade_date,status) values
    ('2026-11-30','SEALED'), ('2026-12-01','SEALED'), ('2026-12-02','SEALED'),
    ('2026-12-03','SEALED'), ('2026-12-04','FAILED'), ('2026-12-07','SEALED');
    insert into public.fund_rank_entries(trade_date,security_id,rank,data) values
    ('2026-11-30','SSE:600001',1,'{}'), ('2026-12-02','SSE:600001',1,'{}'),
    ('2026-12-07','SSE:600001',1,'{}');
  `)
  const before = await db.query('select count(*) n from public.fund_rank_entries')
  const { rows } = await db.query('select public.fund_rank_recent(array[\'2026-11-30\',\'2026-12-01\',\'2026-12-02\',\'2026-12-03\',\'2026-12-04\']::date[]) result')
  assert.equal(rows[0].result.counts['SSE:600001'], 2)
  assert.equal(rows[0].result.days.find(day => day.tradeDate === '2026-12-04').available, false)
  assert.equal(rows[0].result.firstCapturedDate, '2026-11-30')
  const close = await db.query('select public.fund_rank_recent(array[\'2026-12-07\',\'2026-12-02\',\'2026-11-30\']::date[]) result')
  assert.equal(close.rows[0].result.counts['SSE:600001'], 3)
  assert.deepEqual(await db.query('select count(*) n from public.fund_rank_entries'), before)
  await db.exec('set role authenticated')
  await assert.rejects(db.query('select public.fund_rank_recent(array[\'2026-12-07\']::date[])'), /permission denied/)
  console.log('Recent ranking SQL passed: frequency, missing snapshots, close inclusion, read-only and permissions')
} finally {
  await db.close()
}
