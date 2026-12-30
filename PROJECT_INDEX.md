# Project Index: jc (je-cd)

> Cross-platform npm CLI wrapping the Windows `j` command suite. TypeScript, ESM, tsup → dist/index.js.
> Layered isomorphic to nx-kv: `core / modules / runtime / shared / web(frontend)`.
>
> **Generated**: 2026-12-30 | **Version**: 0.4.0 | **License**: MIT

## 📁 Project Structure

```
jc/
├── bin/
│   └── jc.mjs                       # thin launcher → dist/index.js (package.json bin)
├── src/
│   ├── index.ts                     # shebang entry: slice argv → TTY&&no-args ? runRepl : route
│   ├── core/                        # domain kernel + data layer (NEVER imports runtime)
│   │   ├── builtin.toml             # single source of truth: 117 [[command]] + 11 [[category]]
│   │   ├── types.ts                 # Param / TOMLCommand / Ctx
│   │   ├── toml.ts                  # TOML load + schema validation (cap.parse per command)
│   │   ├── dispatch.ts              # template method — single call site (confirm/dryRun/audit)
│   │   ├── capabilities.ts          # Capability registry: spawn/open/sh + domain hooks
│   │   ├── caps/                    # fs/net/proc/reg/svc/sys/user hook implementations
│   │   └── db/                      # Lite DB (node:sqlite, lazy): driver/paths/bootstrap/migrate/tx
│   ├── modules/<domain>/            # per-domain: actions/ + infra/ + ops/ + ui/ + service/index/paths
│   │   ├── w/                       # 87 commands, 11 categories (toml-driven)
│   │   ├── mgr/                     # 13 commands; infra/registry-store + handlers + backup
│   │   ├── ws/                      # 5 commands; infra/store (separate persistence)
│   │   ├── claude/ happy/           # wrapper groups (service.ts assembles from toml)
│   │   └── commands/                # user-space CRUD + exec; ui/wire DTOs; service.ts (Lite DB)
│   ├── runtime/                     # CLI + serve + api + container (assembles core+modules)
│   │   ├── cli.ts                   # route / routeDispatch / resolveCommand (dispatch engine)
│   │   ├── args.ts                  # parseArgs + tokenize
│   │   ├── registry.ts              # group registry (registerGroup / resolveGroup)
│   │   ├── help.ts                  # help printers (printTopLevelHelp / printCommandHelp ...)
│   │   ├── repl.ts                  # interactive shell (process.exit interception)
│   │   ├── selector/                # raw-keyboard TUI selector (state reducer / render / index)
│   │   ├── server.ts + api.ts + serve.ts   # panel HTTP server, /api/* routes, startup
│   │   ├── serve-entry.ts           # tsup entry #2 → dist/runtime/serve-entry.js
│   │   ├── container.ts             # nx-kv-style IoC container (config + services)
│   │   └── types/module.ts          # CommandHandler / Category / Group
│   ├── shared/                      # flat cross-domain helpers, colocated *.test.ts
│   │   ├── meta.ts                  # META + CLI_TOKEN ('{cli}')
│   │   ├── color.ts                 # zero-dep ANSI (replaces chalk)
│   │   ├── output.ts                # error/warning/success/getStyledCliName/cliText
│   │   ├── config-*.ts              # cli config.json + cname launcher (types/paths/store/launcher)
│   │   ├── registry-*.ts            # prompt/confirm/validate/paths/types (storage lives in mgr)
│   │   └── system-*.ts              # systeminformation adapters + lazy loader
│   └── web/frontend/                # panel frontend (index.html + main.js + components/ + styles/)
├── scripts/                         # panel-server.mjs / gen-manifest.mjs / install-builtin.cjs / bench
├── tests/                           # vitest (core/ modules/ runtime/ + src/shared colocated) — 336 cases
├── docs/                            # design docs + evidence/ per-round gate results
└── package.json                     # "je-cd" / bin jc → bin/jc.mjs / files: dist+bin+install-builtin.cjs
```

## 🚀 Entry Points

| Entry | Path | Purpose |
|-------|------|---------|
| **CLI** | `src/index.ts` → `runtime/cli.ts` `route()` | `node dist/index.js` (or `bin: jc` from npm) |
| **Dev** | `pnpm start` → `scripts/dev.mjs` → Vite(:5182) + `scripts/serve-dev.mjs`(:7878) | one-click dev env, single Ctrl+C, `/api` + `/docs` proxy, isolated `.tool/jc.db` |
| **Panel** | `pnpm run panel` → `scripts/panel-server.mjs` → `dist/runtime/serve-entry.js` | HTTP panel on `src/web/frontend/` + `/api/*` |
| **Container** | `src/runtime/container.ts` | `container.get('services')` → Lite DB service layer (lazy) |
| **Tests** | `pnpm test` → vitest | 41 test files / 334 cases |

## 📦 Core Modules

### `src/runtime/cli.ts` — Routing engine
- `parseArgs` (in `args.ts`) → `{ group, command, args }` (length-aware)
- `route(argv)` — top-level help shortcuts (`l`, `?`, `help`); else `routeDispatch`
- `routeDispatch` — recursive single point; handles:
  - `jc r <alias>` shortcut → `mgr run`
  - unknown group + registered alias → `mgr run <rest>`
  - `jc <group> l` → group help
  - selection-style fallback for `mgr`: `jc <alias>` → `mgr run`
- **Priority**: group name > group alias > registered alias fallback
- `dispatchUserSpace` — user-space commands via `container.get('services')()`

### `src/core/dispatch.ts` — Template method (single call site)
- Invariants converge here: `enabled` / `platform` / `bindParams` / `expandTemplate` (`{{@rest}}`, `{{name}}`) / danger `ctx.confirm` / dryRun / audit
- Capabilities only implement `run` — no structural bypass of confirm

### `src/modules/commands/service.ts` — Lite DB service layer
- `openServices()` / `closeServices()` — node:sqlite, lazy-loaded (kept off the startup path)
- Shared by panel API and CLI user-space dispatch
- DTOs: `modules/commands/ui/wire.ts` (`toWire` / `fromWire`)

### `src/shared/meta.ts` — Brand constants
```ts
{ binaryName: 'jc', dataDirName: 'jc', envPrefix: 'JC_', packageName: 'je-cd' }
```
Single source of truth for all hardcoded `jc`/`JC_` literals.

### `src/modules/mgr/infra/registry-store.ts` — Persistent registry
- `readRegistry()` — missing/empty file → empty `{ version: 1, items: [] }` (no throw)
- `writeRegistry()` — atomic via `tmp + renameSync`
- `withFile(mutator)` — fold read-modify-write
- `getItem / addItem / removeItem / renameItem / updateItemDesc / updateItemVerifiedAt`
- alias always lowercase

### `src/shared/registry-paths.ts` — Path resolution (priority high → low)
1. `JC_REGISTRY_PATH` env
2. `XDG_CONFIG_HOME/jc/registry.json` (even on Windows)
3. Platform default: `APPDATA\jc\registry.json` (win) | `~/.config/jc/registry.json` (unix)

### `src/modules/mgr/infra/handlers/base.ts` — Abstract ItemHandler
- `kind`, `validate(item)`, `preflight(item)`, `run(item, args)`
- `localPath(exec)` — handles spaces in Windows paths; interpreter prefixes take the whole rest
- Subclasses: `npm.ts` (`npx -p <pkg> <bin>`), `py.ts`, `exe.ts`

### `src/shared/config-launcher.ts` — CLI alias launcher (cname)
- `LAUNCHER_MARKER = '# jc-managed-launcher:'`
- POSIX: symlink `bb → jc`; Windows: `bb.cmd` + bash shim
- `planLauncherFiles` (pure) / `installLauncher` (rollback on failure) / `uninstallLauncher` (only deletes owned)
- `detectJcBinDir()` — `which jc` / `where jc` → dirname

### `src/shared/config-store.ts` — CLI config
- `readCliConfig()` — validates version + cliName regex
- `getCliNameInfo()` — `JC_CLI_NAME` env > config.json > `DEFAULT_CLI_NAME`
- `isCliNameLockedByEnv()` — guards `cname set/reset`

### `src/runtime/container.ts` — Dependency container (nx-kv isomorph)
- `Container.register()/get()`, lazy `services` → `openServices()` (Lite DB)
- Keeps `core/` free of runtime imports while runtime wires everything

## 🔧 Configuration

| File | Purpose |
|------|---------|
| `package.json` | `name: je-cd`, `bin: jc → bin/jc.mjs`, `files: [dist, bin, scripts/install-builtin.cjs]` |
| `tsup.config.ts` | 2 entries: `src/index.ts` + `src/runtime/serve-entry.ts`; `.toml` loader: text |
| `tsconfig.json` | `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`, `strict` |
| `scripts/install-builtin.cjs` | postinstall: builtin.toml → user disk (preserves user customization) |
| `scripts/gen-manifest.mjs` | generates `src/modules/*/_manifest.generated.ts` (`npm run gen:manifest`) |
| `.github/workflows/` | release-please + npm-publish |

## 🧪 Test Coverage

- **Framework**: vitest — 41 test files / **334 cases** (baseline before #7: 333)
- **Layout**: `tests/{core,modules,runtime}/` + colocated `src/shared/*.test.ts`
- **Isolation**: `tests/setup-env.ts` gives each file a temp `JC_DB`; `JC_CONFIG_PATH` must be isolated per-file where tests touch cliName

## 🔗 Key Dependencies

| Dep | Version | Purpose |
|-----|---------|---------|
| `adm-zip` | ^0.6.0 | backup/restore zip (lazy import) |
| `open` | ^10.1.0 | open URLs/files (lazy import) |
| `systeminformation` | ^5.25.11 | hardware/OS info (lazy import via `shared/system-si.ts`) |
| `smol-toml` / `tsup` / `vitest` | dev | build + parse |

> `chalk` was removed in round #5 (zero-dep ANSI in `src/shared/color.ts`, startup −32ms).

## 📝 Quick Start

```bash
pnpm install          # install (postinstall copies builtin.toml)
pnpm start            # one-click dev env: Vite :5182 + serve :7878 (Ctrl+C kills both)
pnpm run build        # tsup → dist/ + sync:builtin
pnpm test             # vitest run (336 cases)
pnpm run gen:manifest # regenerate module action manifests
pnpm run panel        # panel server (scripts/panel-server.mjs)
node dist/index.js    # invoke CLI as `jc`
```

## 🧭 Conventions for Extending

1. New toml-only command → `src/core/builtin.toml` `[[command]]` (no code)
2. New logic command → `src/modules/<domain>/actions/<domain>-<action>.ts` + register hook in `src/core/capabilities.ts` + toml
3. New domain module → `src/modules/<domain>/` with `actions/ infra/ ops/ ui/ service.ts index.ts paths.ts` + manifest via `pnpm run gen:manifest` + register in `src/runtime/registry.ts`
4. **New panel route or CLI subcommand (action face)** → one file `src/modules/<domain>/actions/<domain>-<action>.ts` declaring `@action({ cli, http, input })` (zod contract) → `pnpm run gen:manifest` regenerates the class manifest; `ApiRouter` (HTTP) and `runtime/action-cli.ts` (CLI) both derive from that declaration — no hand-written routes
5. Cross-domain helper → `src/shared/` flat file + colocated same-name `.test.ts`
6. Metadata uses `{cli}` placeholder (never bare `jc`) — `cliText()` rewrites at runtime

## ⚠️ Critical Invariants

- **Layering (nx-kv isomorph)**: `core/` never imports `runtime/`; `shared/` imports nothing upper; `runtime/ → modules/ → core/`
- **dispatch single call site** — confirm/platform/dryRun/audit converge there
- **`{cli}` single literal token** — missed rewrite fails loudly
- **Load-time full validation** — every `[[command]]` runs `cap.parse`
- **Atomic registry writes** (`tmp + renameSync`)
- **Alias lowercase only**
- **Non-TTY → explicit `NoTTYError` exit** — never block in pipes
- **`y`-only confirm** — `Y`/`yes`/empty/`n` all count as "no"
- **cname env lock** — `JC_CLI_NAME` set → `cname set/reset` refused
- **CLI name ≠ data dir name** — `bb` alias keeps `jc` data dir
- **ws & mgr registries are separate files**
- **prompt module never attaches stdin listeners at import time**
- **REPL intercepts `process.exit`** → throws `CliExitError`
- **Manifests are generated** — never hand-edit `_manifest.generated.ts`
