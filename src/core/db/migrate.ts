// src/core/db/migrate.ts
// schema 版本链。v1 DDL 逐字取自 docs/2026-12-29-jc-round5-design.md §1.4（#5 精简定稿，
// 7 → 4 张表）：meta / settings / namespaces / commands。
// 禁止自行加回已删表/字段（command_args / exec_history / feedback / status / version /
// sort_order / resolved_bin / file_ref / reveal_mode 一律不建）。
import type { DbConnection } from './driver.js'

export const CURRENT_SCHEMA_VERSION = 1

// jc schema v1 · #5 精简定稿（7 → 4 张表）
// 连接级 PRAGMA 与 #2 一致：journal_mode=WAL / foreign_keys=ON / busy_timeout=5000 / synchronous=NORMAL
// PRAGMA user_version 由 migrator 在事务内按步骤写入
const SCHEMA_V1 = `
-- ── meta：库身份与迁移标志（写一次的事实，无 updated_at）──
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ── settings：用户可变偏好（v1 仅 focusSpace）──
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- ── namespaces：空间（现有 5 组迁移后即内置空间，CLI 寻址名不变）──
CREATE TABLE namespaces (
  id         TEXT PRIMARY KEY,
  builtin    INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (id <> '')
);
CREATE UNIQUE INDEX ux_namespaces_id_alive
  ON namespaces (id COLLATE NOCASE) WHERE deleted_at IS NULL;

-- ── commands：一条快捷命令（空间内唯一）──
CREATE TABLE commands (
  id           INTEGER PRIMARY KEY,
  namespace_id TEXT    NOT NULL REFERENCES namespaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name         TEXT    NOT NULL,
  aliases      TEXT    NOT NULL DEFAULT '[]'
               CHECK (json_valid(aliases) AND json_type(aliases) = 'array'),
  type         TEXT    NOT NULL DEFAULT 'exe'
               CHECK (type IN ('npx','npm','exe','script','combo','alias')),
  target       TEXT    NOT NULL DEFAULT '',
  desc         TEXT    NOT NULL DEFAULT '',
  tags         TEXT    NOT NULL DEFAULT '[]'
               CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  strategy     TEXT    NOT NULL DEFAULT 'serial' CHECK (strategy IN ('serial','parallel')),
  fail_policy  TEXT    NOT NULL DEFAULT 'stop'   CHECK (fail_policy IN ('stop','continue')),
  timeout_ms   INTEGER NOT NULL DEFAULT 60000 CHECK (timeout_ms > 0),
  cwd          TEXT    NOT NULL DEFAULT '',
  env          TEXT    NOT NULL DEFAULT '{}'
               CHECK (json_valid(env) AND json_type(env) = 'object'),
  deleted_at   INTEGER,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  CHECK (name <> '')
);
CREATE UNIQUE INDEX ux_commands_space_name
  ON commands (namespace_id COLLATE NOCASE, name COLLATE NOCASE)
  WHERE deleted_at IS NULL;
`

interface MigrationStep {
  version: number
  sql: string
}

// 迁移链：按 user_version 逐步执行；每步在同一事务内写 DDL 与 user_version。
const STEPS: MigrationStep[] = [{ version: 1, sql: SCHEMA_V1 }]

// 在调用方事务内执行（bootstrap 的 BEGIN IMMEDIATE 双检包裹本函数）。
// 每步：PRAGMA user_version 必须与 DDL 同事务写入（崩溃恢复不会出现半步）。
export function runMigrations(conn: DbConnection, fromVersion: number): void {
  for (const step of STEPS) {
    if (step.version <= fromVersion) continue
    conn.exec(step.sql)
    conn.exec(`PRAGMA user_version = ${step.version}`)
  }
}
