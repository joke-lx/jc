# Project Index: jc (je-cd)

> Cross-platform npm CLI wrapping the Windows `j` command suite. TypeScript, ESM, tsup → dist/index.js.
>
> **Generated**: 2026-08-04 | **Version**: 0.3.2 | **License**: MIT

## 📁 Project Structure

```
jc/
├── src/
│   ├── index.ts                     # shebang entry: slice argv → route()
│   ├── cli/                         # router + output + Command base class
│   │   ├── router.ts                # dispatch engine (route / dispatch)
│   │   ├── output.ts                # cliText() + print help (chalk)
│   │   ├── Command.ts               # abstract base class (uses ${this.bin})
│   │   └── types.ts                 # Command / Category / Group interfaces
│   ├── shared/
│   │   ├── meta.ts                  # META = { binaryName, dataDirName, envPrefix, packageName }
│   │   ├── config/                  # config.json + launcher (cname feature)
│   │   │   ├── store.ts             # readCliConfig / writeCliConfig / getCliNameInfo
│   │   │   ├── paths.ts             # getCliConfigPath resolution
│   │   │   ├── launcher.ts          # plan / install / uninstall / isOwned
│   │   │   └── types.ts             # CLI config schema + CLI_NAME_RE
│   │   ├── registry/                # mgr persistent registry + handlers
│   │   │   ├── store.ts             # readRegistry / writeRegistry / add / getItem
│   │   │   ├── paths.ts             # getRegistryPath (XDG > APPDATA > JC_REGISTRY_PATH)
│   │   │   ├── types.ts             # RegistryItem / RegistryFile / ALIAS_RE
│   │   │   ├── validate.ts          # alias / source validators
│   │   │   ├── prompt.ts            # isInteractive / prompt / NoTTYError
│   │   │   ├── confirm.ts           # y-only confirm
│   │   │   └── handlers/            # ItemHandler per kind (npm / py / exe)
│   │   ├── backup/                  # zip-based backup format
│   │   │   ├── manifest.ts          # backup audit manifest
│   │   │   └── zip.ts               # adm-zip wrapper
│   │   └── system/                  # systeminformation adapters (cpu/disk/...)
│   └── groups/
│       ├── claude/                  # 4 commands — Claude Code wrapper
│       ├── happy/                   # 7 commands — Happy mobile Claude
│       ├── w/                       # 87 commands — Windows shortcuts (11 categories)
│       │   ├── proc/ net/ file/ sys/ svc/ pwr/ reg/ task/ tools/ user/ wsl/
│       └── mgr/                     # 13 commands — npm/py/exe alias manager
├── tests/                           # vitest unit tests (mirrors src/)
├── .github/workflows/               # release-please + npm-publish
├── tsup / tsconfig / vitest configs
└── package.json                     # "je-cd" / bin "jc"
```

## 🚀 Entry Points

| Entry | Path | Purpose |
|-------|------|---------|
| **CLI** | `src/index.ts` → `route()` | `node dist/index.js` (or `bin: jc` from npm) |
| **Router** | `src/cli/router.ts` `route(argv)` | Public dispatch (called from index.ts) |
| **Router (internal)** | `src/cli/router.ts` `dispatch(argv)` | Recursive engine — argv rewritten as fresh array |
| **Tests** | `npm test` → vitest | 26+ test files in `tests/` |

## 📦 Core Modules

### `src/cli/router.ts` — Routing engine
- `parseArgs(argv)` → `{ group, command, args }` (length-aware)
- `route(argv)` — top-level help shortcuts (`l`, `?`, `help`); else `dispatch`
- `dispatch(argv)` — recursive single point; handles:
  - `jc r <alias>` shortcut → `mgr run`
  - unknown group + registered alias → `mgr run <rest>`
  - `jc <group> l` → group help
  - selection-style fallback for `mgr`: `jc <alias>` → `mgr run`
- **Priority**: group name > group alias > registered alias fallback

### `src/cli/Command.ts` — Abstract base class
- All 111 commands extend `Command`
- `bin` getter → `META.binaryName` (`'jc'`)
- Metadata uses **template strings**: `` `${this.bin} mgr add ...` `` (NOT double quotes — won't interpolate)
- Subclasses implement `handler(args)`; executor functions stay `this`-free
- Output layer (`cliText()`) rewrites canonical `jc` → user's configured CLI name at runtime

### `src/shared/meta.ts` — Brand constants
```ts
{ binaryName: 'jc', dataDirName: 'jc', envPrefix: 'JC_', packageName: 'je-cd' }
```
Single source of truth for all hardcoded `jc`/`JC_` literals.

### `src/shared/registry/store.ts` — Persistent registry
- `readRegistry()` — missing/empty file → empty `{ version: 1, items: [] }` (no throw)
- `writeRegistry()` — atomic via `tmp + renameSync` (no fsync)
- `withFile(mutator)` — fold read-modify-write
- `getItem / addItem / removeItem / renameItem / updateItemDesc / updateItemVerifiedAt`
- Re-exports `getRegistryPath` from `./paths.js`

### `src/shared/registry/paths.ts` — Path resolution (priority high → low)
1. `JC_REGISTRY_PATH` env
2. `XDG_CONFIG_HOME/jc/registry.json` (even on Windows)
3. Platform default: `APPDATA\jc\registry.json` (win) | `~/.config/jc/registry.json` (unix)

### `src/shared/registry/handlers/base.ts` — Abstract ItemHandler
- `kind`, `validate(item)`, `preflight(item)`, `run(item, args)`
- `localPath(exec)` — handles spaces in Windows paths (`D:\qq\ggit (1).exe`); known interpreter prefixes (`python`/`node`/`npx`) take the **whole** rest, not split tokens
- `quoteExecForShell(exec)` — `existsSync` discriminates path-vs-compound; quotes accordingly
- Subclasses: `npm.ts`, `py.ts`, `exe.ts` (in `handlers/`)

### `src/shared/config/launcher.ts` — CLI alias launcher (cname)
- `LAUNCHER_MARKER = '# jc-managed-launcher:'`
- POSIX: symlink `bb → jc`
- Windows: `bb.cmd` + bash shim (`exec cmd //c "bb.cmd" "$@"`)
- `planLauncherFiles` (pure) / `installLauncher` (rollback on failure) / `uninstallLauncher` (only deletes owned)
- `isOwned(file)` — read first 200 bytes
- `detectJcBinDir()` — `which jc` / `where jc` → dirname

### `src/shared/config/store.ts` — CLI config
- `readCliConfig()` — validates version + cliName regex; throws on malformed JSON
- `writeCliConfig()` — atomic write
- `getCliNameInfo()` — `JC_CLI_NAME` env > config.json > `DEFAULT_CLI_NAME`
- `isCliNameLockedByEnv()` — guards `cname set/reset`
- `recordLauncher / removeLauncherRecord / listLaunchers` — track installed launchers

### `src/groups/mgr/run.ts` — Pattern for a complex command
- `executeRun(args)` — pure executor (no `this`)
- Class extends `Command`: declares `name / description / examples / related / handler`
- Exports `commandDef` (singleton instance) + `handler` function for backward compat with tests
- Interactive fallback: missing alias → list → `prompt()` (throws `NoTTYError` in pipe)
- `preflight()` fail → exit 2 with hint to run `jc mgr check <alias>`

## 🔧 Configuration

| File | Purpose |
|------|---------|
| `package.json` | `name: je-cd`, `bin: jc → dist/index.js`, deps: `adm-zip`, `chalk`, `open`, `systeminformation` |
| `tsconfig.json` | `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`, `strict` |
| `.github/workflows/release-please.yml` | Conventional commits → release PR |
| `.github/workflows/npm-publish.yml` | Push-to-main publish (npm-work-flow pattern) |

## 📚 Documentation

- `README.md` — Full feature reference (CLI alias / registry paths / backup / install)
- `.claude/skills/jc-development/` — Local skill: routing + command-authoring reference (development workflow)
- `.claude/skills/npm-work-flow/` — npm publish CI/CD pattern

## 🧪 Test Coverage

- **Framework**: vitest (26+ test files)
- **Layout**: `tests/` mirrors `src/`
- **Notable files**:
  - `tests/cli/router.test.ts` — dispatch fallbacks
  - `tests/cli/Command.test.ts` — base class
  - `tests/cli/output.test.ts` — `cliText()` rewrite rules
  - `tests/cli/mgr/*.test.ts` — add/install/run/backup/restore/export-import/cname/interactive
  - `tests/shared/registry/*.test.ts` — store / handlers / prompt / paths
  - `tests/shared/config/*.test.ts` — paths / store / launcher

## 🔗 Key Dependencies

| Dep | Version | Purpose |
|-----|---------|---------|
| `adm-zip` | ^0.6.0 | backup/restore zip container |
| `chalk` | ^5.4.1 | terminal colors |
| `open` | ^10.1.0 | open URLs/files (cross-platform `start` / `xdg-open`) |
| `systeminformation` | ^5.25.11 | hardware/OS info (`w sysinfo` etc.) |

## 📝 Quick Start

```bash
npm install          # install
npm run build        # tsup → dist/
npm test             # vitest run
npm run dev          # tsup --watch
node dist/index.js   # invoke CLI as `jc`
```

## 🧭 Conventions for Extending

1. New command lives in `src/groups/<group>/<short>.ts`
2. Define `executeXxx(args)` (no `this`) → `XxxCommand extends Command` → singleton `commandDef` + compat `handler`
3. Metadata uses **template strings** with `${this.bin}` (backticks, not `"`)
4. Import order matters — keep all imports at top of file
5. Reference: `.claude/skills/jc-development/references/routing-and-command-authoring.md`

## ⚠️ Critical Invariants

- **Atomic registry writes** (`tmp + renameSync`) — partial writes corrupt JSON
- **Alias lowercase only** — `add` enforces `toLowerCase`; `getItem` matches lowercase
- **Selection-style alias fallback** is mgr-only; other groups keep strict "未知命令" error
- **Ownership marker** on launcher files — `reset` only deletes `# jc-managed-launcher:`-tagged
- **Non-TTY → exit immediately** — never block on readline in CI/pipes
- **`y`-only confirm** — `Y`/`yes`/empty/`n` all count as "no" (conservative)
- **cname env lock** — `JC_CLI_NAME` set → `cname set/reset` refused (config would be ignored)
- **CLI name ≠ data dir name** — `bb` alias keeps `${dataDirName}` unchanged (data tied to tool, not entry name)