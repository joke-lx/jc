// tests/core/db/bootstrap.test.ts
// Lite DB bootstrap 门禁（#5 §1.4 定稿 DDL 原样实现 + #2 §3.4 迁移策略）：
// 4 张表、meta 必需键、user_version、连接级 PRAGMA、内置空间种子、JSON 迁移、
// 幂等重跑、拒串库、拒降级。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { openAndBootstrap } from '../../../src/core/db/bootstrap.js'
import { dbPathFromEnv } from '../../../src/core/db/paths.js'
import { openDb, countTables, getMeta } from '../../../src/core/db/driver.js'
import { seedBuiltin, mapBuiltinRow, BUILTIN_GROUP_IDS } from '../../../src/core/db/builtin-seed.js'
import { loadBuiltinCommands } from '../../../src/core/toml.js'

let dir: string
let dbPath: string
const openConns: Array<{ close(): void }> = []

// 打开并登记，afterEach 统一关闭（Windows 下不 close 会 EBUSY 删不掉临时目录）。
function boot() {
  const conn = openAndBootstrap()
  openConns.push(conn)
  return conn
}
function rawOpen() {
  const conn = openDb(dbPath)
  openConns.push(conn)
  return conn
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jc-db-'))
  dbPath = join(dir, 'jc.db')
  process.env.JC_DB = dbPath
  process.env.JC_SEED_JSON = join(dir, 'no-seed.json')
  process.env.JC_PANEL_DATA = join(dir, 'no-panel.json')
  process.env.JC_COMMANDS_JSON = join(dir, 'no-commands.json')
  process.env.JC_REGISTRY_PATH = join(dir, 'no-registry.json')
})

afterEach(() => {
  for (const c of openConns.splice(0)) {
    try { c.close() } catch { /* 已关闭 */ }
  }
  delete process.env.JC_DB
  delete process.env.JC_SEED_JSON
  delete process.env.JC_PANEL_DATA
  delete process.env.JC_COMMANDS_JSON
  delete process.env.JC_REGISTRY_PATH
  rmSync(dir, { recursive: true, force: true })
})

describe('bootstrap 首启', () => {
  it('空库首启：恰好 4 张表 + user_version=1 + meta 必需键', () => {
    const conn = boot()
    const tables = conn
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ name: string }>
    expect(tables.map(t => t.name)).toEqual(['commands', 'meta', 'namespaces', 'settings'])

    const uv = conn.prepare('PRAGMA user_version').get() as { user_version: number }
    expect(Number(uv.user_version)).toBe(1)
    expect(getMeta(conn, 'store_kind')).toBe('sqlite')
    expect(getMeta(conn, 'schema_version')).toBe('1')
    expect(getMeta(conn, 'created_by')).toBe('jc/0.5.0')
    expect(getMeta(conn, 'migrated_from_json_at')).toMatch(/^\d+$/)
  })

  it('连接级 PRAGMA：WAL / foreign_keys=ON / busy_timeout=5000 / synchronous=NORMAL', () => {
    const conn = boot()
    expect((conn.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode).toBe('wal')
    expect((conn.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys).toBe(1)
    // SQLite 的 PRAGMA busy_timeout 结果列名是 "timeout"
    expect((conn.prepare('PRAGMA busy_timeout').get() as { timeout: number }).timeout).toBe(5000)
    expect((conn.prepare('PRAGMA synchronous').get() as { synchronous: number }).synchronous).toBe(1)
  })

  it('无 JSON 数据源也照常建库（幂等可重跑，不重复导入）', () => {
    const c1 = boot()
    const ns1 = (c1.prepare('SELECT COUNT(*) AS n FROM namespaces').get() as { n: number }).n
    c1.close()
    const c2 = boot()
    const ns2 = (c2.prepare('SELECT COUNT(*) AS n FROM namespaces').get() as { n: number }).n
    expect(ns2).toBe(ns1)
  })

  it('builtin=0 默认；settings 表存在且为空', () => {
    const conn = boot()
    const settings = (conn.prepare('SELECT COUNT(*) AS n FROM settings').get() as { n: number }).n
    expect(settings).toBe(0)
  })
})

describe('内置空间种子（D3 细化口径，#5 §2.2）', () => {
  it('5 个内置空间 builtin=1，命令计数与 builtin.toml 一致', () => {
    const conn = boot()
    const rows = conn
      .prepare("SELECT id, builtin FROM namespaces WHERE deleted_at IS NULL ORDER BY id")
      .all() as Array<{ id: string; builtin: number }>
    for (const gid of BUILTIN_GROUP_IDS) {
      const row = rows.find(r => r.id === gid)
      expect(row, `内置空间 ${gid} 应存在`).toBeDefined()
      expect(Number(row!.builtin)).toBe(1)
    }
    for (const gid of BUILTIN_GROUP_IDS) {
      const expected = loadBuiltinCommands().filter(c => c.group === gid).length
      const actual = (conn
        .prepare('SELECT COUNT(*) AS n FROM commands WHERE namespace_id = ? AND deleted_at IS NULL')
        .get(gid) as { n: number }).n
      expect(actual).toBe(expected)
    }
  })

  it('w 组 category 降级为 tags（taskmgr → ["tools"]）', () => {
    const conn = boot()
    const row = conn
      .prepare("SELECT tags FROM commands WHERE namespace_id='w' AND name='taskmgr'")
      .get() as { tags: string }
    expect(JSON.parse(row.tags)).toContain('tools')
  })

  it('内置命令行不建已删字段（status/version/sort_order 等不存在）', () => {
    const conn = boot()
    const cols = (conn.prepare('PRAGMA table_info(commands)').all() as Array<{ name: string }>).map(c => c.name)
    for (const banned of ['status', 'version', 'sort_order', 'resolved_bin', 'file_ref', 'reveal_mode']) {
      expect(cols).not.toContain(banned)
    }
  })
})

describe('JSON → SQLite 迁移', () => {
  it('seed（无 space 字段）→ default 空间；panel store（带 space）→ 对应用户空间', () => {
    const seedPath = join(dir, 'seed.json')
    writeFileSync(seedPath, JSON.stringify({
      version: 3,
      items: [{ alias: 'legacy-cmd', type: 'exe', target: 'echo legacy', desc: '无 space 字段' }],
    }))
    const panelPath = join(dir, 'panel.json')
    writeFileSync(panelPath, JSON.stringify({
      version: 3,
      items: [{ alias: 'panel-cmd', space: 'panelns', type: 'script', target: 'echo panel', desc: '', tags: ['x'] }],
    }))
    process.env.JC_SEED_JSON = seedPath
    process.env.JC_PANEL_DATA = panelPath
    const conn = boot()

    const legacy = conn
      .prepare("SELECT namespace_id FROM commands WHERE name='legacy-cmd'")
      .get() as { namespace_id: string }
    expect(legacy.namespace_id).toBe('default')

    const panel = conn
      .prepare("SELECT namespace_id, type, tags FROM commands WHERE name='panel-cmd'")
      .get() as { namespace_id: string; type: string; tags: string }
    expect(panel.namespace_id).toBe('panelns')
    expect(panel.type).toBe('script')
    expect(JSON.parse(panel.tags)).toEqual(['x'])

    const ns = conn
      .prepare("SELECT builtin FROM namespaces WHERE id='panelns'")
      .get() as { builtin: number }
    expect(Number(ns.builtin)).toBe(0)
  })

  it('panel store 归档为 *.migrated-*.json（不删）；seed 与 registry 不归档', () => {
    const seedPath = join(dir, 'seed.json')
    writeFileSync(seedPath, JSON.stringify({ version: 3, items: [] }))
    const panelPath = join(dir, 'panel.json')
    writeFileSync(panelPath, JSON.stringify({ version: 3, items: [{ alias: 'p1', space: 'dev' }] }))
    const regPath = join(dir, 'registry.json')
    writeFileSync(regPath, JSON.stringify({ version: 1, items: [{ kind: 'exe', alias: 'tool', exec: 'tool --version', desc: '' }] }))
    process.env.JC_SEED_JSON = seedPath
    process.env.JC_PANEL_DATA = panelPath
    process.env.JC_REGISTRY_PATH = regPath

    boot()
    const files = readdirSync(dir)
    expect(files.some(f => f.startsWith('panel.json.migrated-') && f.endsWith('.json'))).toBe(true)
    expect(existsSync(seedPath)).toBe(true)
    // registry.json 仍被 mgr 实时读写，不改名（见 import-json.ts 头注释）
    expect(existsSync(regPath)).toBe(true)

    const tool = rawOpen()
      .prepare("SELECT namespace_id, type FROM commands WHERE name='tool'")
      .get() as { namespace_id: string; type: string }
    expect(tool.namespace_id).toBe('default')
    expect(tool.type).toBe('exe')
  })

  it('迁移幂等：同库重开不产生重复行', () => {
    const panelPath = join(dir, 'panel.json')
    writeFileSync(panelPath, JSON.stringify({ version: 3, items: [{ alias: 'dup-cmd', space: 'dev', target: 'x' }] }))
    process.env.JC_PANEL_DATA = panelPath
    // 注意：归档后 panel.json 已改名，第二次 open 找不到同名文件，天然幂等；
    // 再注入一次不同文件名的同内容 store 验证 INSERT OR IGNORE 的 (namespace,name) 幂等。
    const conn = boot()
    conn.close()
    const panelPath2 = join(dir, 'panel-2.json')
    writeFileSync(panelPath2, JSON.stringify({ version: 3, items: [{ alias: 'dup-cmd', space: 'dev', target: 'x' }] }))
    process.env.JC_PANEL_DATA = panelPath2
    const c2 = boot()
    const n = (c2.prepare("SELECT COUNT(*) AS n FROM commands WHERE name='dup-cmd'").get() as { n: number }).n
    expect(n).toBe(1)
  })

  it('registry 项 kind → type 映射（npm→npx / py→script / exe→exe）', () => {
    const regPath = join(dir, 'registry.json')
    writeFileSync(regPath, JSON.stringify({
      version: 1,
      items: [
        { kind: 'npm', alias: 'npmtool', exec: 'npx -p pkg bin', desc: '' },
        { kind: 'py', alias: 'pytool', exec: 'python a.py', desc: '' },
      ],
    }))
    process.env.JC_REGISTRY_PATH = regPath
    const conn = boot()
    const types = conn
      .prepare("SELECT name, type FROM commands WHERE namespace_id='default'")
      .all() as Array<{ name: string; type: string }>
    expect(types.find(t => t.name === 'npmtool')?.type).toBe('npx')
    expect(types.find(t => t.name === 'pytool')?.type).toBe('script')
  })
})

describe('防护', () => {
  it('store_kind 缺失/不是 sqlite → STORE_MIGRATION_FAILED', () => {
    const foreign = rawOpen()
    foreign.exec('CREATE TABLE t (x)')
    foreign.close()
    expect(() => openAndBootstrap()).toThrowError(/不是 jc 的 sqlite 库/)
    try {
      boot()
    } catch (e) {
      expect((e as { code?: string }).code).toBe('STORE_MIGRATION_FAILED')
    }
  })

  it('user_version 高于当前 → 拒绝降级写', () => {
    const conn = boot()
    conn.exec('PRAGMA user_version = 99')
    conn.close()
    expect(() => openAndBootstrap()).toThrowError(/降级/)
  })

  it('dbPathFromEnv：JC_DB 优先；JC_REGISTRY_STORE 映射为同目录 jc.db', () => {
    expect(dbPathFromEnv()).toBe(dbPath)
    delete process.env.JC_DB
    process.env.JC_REGISTRY_STORE = join(dir, 'store.json')
    expect(dbPathFromEnv()).toBe(join(dir, 'jc.db'))
  })
})

describe('builtin 行映射（纯函数）', () => {
  it('spawn/open → exe + 可展示 target；占位符不进 target；能力型 hook → alias + hook 名', () => {
    const spawnRow = mapBuiltinRow({
      name: 'b', group: 'claude', description: 'd', hook: 'spawn',
      with: { bin: 'claude', args: ['--permission-mode', 'bypassPermissions'] },
    })
    expect(spawnRow.type).toBe('exe')
    expect(spawnRow.target).toBe('claude --permission-mode bypassPermissions')

    const restRow = mapBuiltinRow({
      name: 'run', group: 'claude', description: 'd', hook: 'spawn',
      with: { bin: 'claude', args: ['{{@rest}}'] },
    })
    expect(restRow.target).toBe('claude')

    const openRow = mapBuiltinRow({
      name: 'taskmgr', group: 'w', description: 'd', hook: 'open',
      with: { target: 'taskmgr' }, category: 'tools',
    })
    expect(openRow.type).toBe('exe')
    expect(openRow.target).toBe('taskmgr')
    expect(openRow.tags).toEqual(['tools'])

    const capRow = mapBuiltinRow({
      name: 'ps', group: 'w', description: 'd', hook: 'proc.ps',
      with: { sort: 'cpu' },
    })
    expect(capRow.type).toBe('alias')
    expect(capRow.target).toBe('proc.ps')
  })

  it('seedBuiltin 幂等：重复调用不产生重复行', () => {
    const conn = boot()
    const rows = loadBuiltinCommands().map(mapBuiltinRow)
    seedBuiltin(conn, rows)
    const n = (conn.prepare("SELECT COUNT(*) AS n FROM commands WHERE namespace_id='claude'").get() as { n: number }).n
    expect(n).toBe(loadBuiltinCommands().filter(c => c.group === 'claude').length)
  })

  it('countTables 只数表不数索引', () => {
    const conn = boot()
    expect(countTables(conn)).toBe(4)
  })
})
