// 本地隔离 PostgreSQL 验证，不连接或修改真实 Supabase。
// 先执行：npm install --prefix node_modules/.cache/rank-sql-check --no-package-lock --no-save --ignore-scripts @electric-sql/pglite
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const { PGlite } = await import('../node_modules/.cache/rank-sql-check/node_modules/@electric-sql/pglite/dist/index.js')
const db = new PGlite()
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create function public.rank_test_now() returns timestamptz language sql stable as
      $$ select current_setting('rank.test_now')::timestamptz $$;
    set rank.test_now = '2026-11-27T07:10:00Z';
  `)
  const sql = await readFile(new URL('../supabase/migrations/202611300001_fund_flow_leaderboard.sql', import.meta.url), 'utf8')
  // 只替换测试时钟，使盘前也能验证 15:00 之后的业务；其余生产 SQL 原样执行。
  await db.exec(sql.replaceAll('now()', 'public.rank_test_now()'))
  async function clock(date) {
    await db.query('select set_config(\'rank.test_now\', $1, false)', [`${date}T07:10:00Z`])
  }
  function snapshot(date) {
    return {
      tradeDate: date, sourceUpdatedAt: `${date}T07:01:00Z`, capturedAt: `${date}T07:02:00Z`, total: 5000,
      entries: Array.from({ length: 100 }, (_, i) => ({
        securityId: `SSE:${600000 + i}`, code: String(600000 + i), name: `股票${i}`, rank: i + 1,
        mainNetInflow: 1000 - i, mainNetInflowPercent: 1, sourceUpdatedAt: `${date}T07:01:00Z`, price: 10,
        changePercent: 1, streakDays: 0, streakStatus: 'INCOMPLETE'
      }))
    }
  }
  async function seal(value) {
    const result = await db.query('select public.fund_rank_seal($1::jsonb) as board', [JSON.stringify(value)])
    return result.rows[0].board
  }
  async function read(date) {
    const result = await db.query('select public.fund_rank_read($1::date) as board', [date])
    return result.rows[0].board
  }

  assert.equal(await read('2026-11-27'), null)
  // 权限验证：普通客户端连读函数都不能执行，所有访问经 Nitro。
  await db.exec('set role authenticated')
  await assert.rejects(() => read('2026-11-27'))
  await db.exec('reset role')
  await db.exec('set role service_role')

  const first = await seal(snapshot('2026-11-27'))
  assert.equal(first.entries.length, 100)
  assert.equal(first.entries[0].streakDays, 1)
  assert.equal(first.entries[0].streakStatus, 'SINCE_START')
  assert.deepEqual(await seal(snapshot('2026-11-27')), first)
  // 失败记录不能覆盖已经封存的数据。
  await db.query('select public.fund_rank_fail($1, $2)', ['2026-11-27', '重试失败'])
  assert.deepEqual(await read('2026-11-27'), first)

  await clock('2026-11-30')
  const second = await seal(snapshot('2026-11-30'))
  assert.equal(second.entries[0].streakDays, 2)
  assert.equal(second.streakReferenceDate, '2026-11-27')

  await clock('2026-12-01')
  const invalid = snapshot('2026-12-01')
  invalid.entries[60].securityId = invalid.entries[0].securityId
  await assert.rejects(() => seal(invalid))
  assert.equal(await read('2026-12-01'), null)
  const counts = await db.query('select count(*)::int as count from public.fund_rank_entries where trade_date = \'2026-12-01\'')
  assert.equal(counts.rows[0].count, 0)
  const unfinished = snapshot('2026-12-01')
  unfinished.entries[99].sourceUpdatedAt = '2026-12-01T06:59:59Z'
  await assert.rejects(() => seal(unfinished))
  const short = snapshot('2026-12-01')
  short.entries.pop()
  await assert.rejects(() => seal(short))
  await db.query('select public.fund_rank_fail($1, $2)', ['2026-12-01', '上游未就绪'])
  assert.equal(await read('2026-12-01'), null)

  await clock('2026-12-02')
  const gap = await seal(snapshot('2026-12-02'))
  assert.equal(gap.entries[0].streakDays, 1)
  assert.equal(gap.entries[0].streakStatus, 'INCOMPLETE')
  await clock('2026-12-03')
  const exit = snapshot('2026-12-03')
  exit.entries[0].securityId = 'SSE:600200'
  exit.entries[0].code = '600200'
  await seal(exit)
  await clock('2026-12-04')
  const reentry = await seal(snapshot('2026-12-04'))
  assert.equal(reentry.entries[0].streakDays, 1)
  assert.equal(reentry.entries[0].streakStatus, 'CONFIRMED')
  await clock('2026-10-01')
  await assert.rejects(() => seal(snapshot('2026-10-01')))
  await clock('2027-01-04')
  await assert.rejects(() => seal(snapshot('2027-01-04')))

  // 仅测试库构造未来已校准日历/长周期状态，验证清理一年历史时不截断累计天数。
  await db.exec(`
    insert into public.fund_rank_calendar(trade_date, is_open, source)
    select d::date, d::date in ('2027-12-03', '2027-12-06'), 'test-fixture'
    from generate_series('2027-01-01'::timestamp, '2027-12-31'::timestamp, interval '1 day') d;
  `)
  await clock('2027-12-03')
  await seal(snapshot('2027-12-03'))
  await db.exec(`
    update public.fund_rank_entries set data = data || '{"streakDays":250,"streakStatus":"CONFIRMED"}'::jsonb
    where trade_date = '2027-12-03' and security_id = 'SSE:600000';
  `)
  await clock('2027-12-06')
  const retained = await seal(snapshot('2027-12-06'))
  assert.equal(retained.entries[0].streakDays, 251)
  assert.equal(await read('2026-11-27'), null)
  console.log('排行榜 SQL 验证通过：权限、完整性、幂等封存、事务回滚、跨周连续、缺失、重新上榜、休市、未知日历及历史清理。')
} finally {
  await db.close()
}
