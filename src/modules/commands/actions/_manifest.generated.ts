// AUTO-GENERATED —— 由 scripts/gen-manifest.mjs 生成，勿手改。
//
// ACTIONS 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm run gen:manifest`**；模块的 index.ts 不需要改。
// TOML_COMMANDS 存目 builtin.toml 里本域的声明式命令（hook 由 core 能力实现，不走 action 通道）。

import type { ActionBase } from '../../../runtime/action-base.js';
import type { Container } from '../../../runtime/container.js';

import { CommandsBatchAction } from './commands-batch.js';
import { CommandsCreateAction } from './commands-create.js';
import { CommandsListAction } from './commands-list.js';
import { NsAddAction } from './commands-ns-add.js';
import { NsListAction } from './commands-ns-list.js';
import { NsRemoveAction } from './commands-ns-remove.js';
import { NsRenameAction } from './commands-ns-rename.js';
import { CommandsRemoveAction } from './commands-remove.js';
import { CommandsRunKillAction } from './commands-run-kill.js';
import { CommandsRunListAction } from './commands-run-list.js';
import { CommandsRunStatusAction } from './commands-run-status.js';
import { CommandsRunAction } from './commands-run.js';
import { CommandsUpdateAction } from './commands-update.js';

/** 本模块的全部 action 类（容器按这个顺序建实例）。 */
export const ACTIONS: readonly (new (deps: Container) => ActionBase)[] = [
  CommandsBatchAction,
  CommandsCreateAction,
  CommandsListAction,
  NsAddAction,
  NsListAction,
  NsRemoveAction,
  NsRenameAction,
  CommandsRemoveAction,
  CommandsRunKillAction,
  CommandsRunListAction,
  CommandsRunStatusAction,
  CommandsRunAction,
  CommandsUpdateAction,
]

/** 声明式命令存目（id: `<group>.<name>`，hook: 能力名）。 */
export interface TomlCommandEntry {
  id: string
  hook: string
}

export const TOML_COMMANDS: readonly TomlCommandEntry[] = [
  // （本域暂无声明式命令）
]
