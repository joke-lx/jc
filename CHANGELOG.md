# Changelog

## [0.5.0](https://github.com/joke-lx/jc/compare/v0.4.0...v0.5.0) (2027-01-02)


### Features

* **caps:** migrate all 13 mgr commands + happy stop to Capability ([7fcf5da](https://github.com/joke-lx/jc/commit/7fcf5da79cf6344f28cfd12087e5784e4f6a73d5))
* **caps:** migrate all 61 w-group commands to Capability + TOML ([72fe607](https://github.com/joke-lx/jc/commit/72fe607e498e17de61908706de699e25df84f333))
* **commands:** [#13](https://github.com/joke-lx/jc/issues/13) 命令目录 CLI CRUD + combo 执行语义落地（面板/CLI/serve 同源） ([43cb253](https://github.com/joke-lx/jc/commit/43cb25326ed4afbd7e9a65df2b2b437067796769))
* **core:** declarative command kernel — Capability + dispatch + TOML ([6717449](https://github.com/joke-lx/jc/commit/67174498a1502038e04e7387204d67db9e0774cf))
* **dev:** [#12](https://github.com/joke-lx/jc/issues/12) ② 一键开发环境落地（pnpm start + Vite + serve + /api/bootstrap 认领签名） ([d753f4f](https://github.com/joke-lx/jc/commit/d753f4fa82b4cd9cc592e605e5df3f0e0740de9f))
* **jc:** [#5](https://github.com/joke-lx/jc/issues/5) 轮 — 表结构 7→4 精简定稿 + jc &lt;space&gt; &lt;cmd&gt; 纠偏 + 启动 −55% 实测 + 第5轮面板 ([de9d8b7](https://github.com/joke-lx/jc/commit/de9d8b7967fcac8134849de1be83dbc35ea4fad5))
* **jc:** [#6](https://github.com/joke-lx/jc/issues/6) 轮 — Lite DB 上线 + 空间模型 + service 层同构 + 面板 SQLite ([079a943](https://github.com/joke-lx/jc/commit/079a943af8a9f07820194e8214a87546c19e7b5e))
* **mgr:** backfill files missed in cname commit ([e2dbf88](https://github.com/joke-lx/jc/commit/e2dbf88d12707ecd4f3f6f3defd7e5c8328888d6))
* **mgr:** cname alias + meta + cliText helpText rendering ([eea345e](https://github.com/joke-lx/jc/commit/eea345e176a2acebf0d758112fdd3736285f6eb2))
* **panel:** [#20](https://github.com/joke-lx/jc/issues/20) 空间管理 UI——选择器/新建/重命名/删除/筛选 ([32025ed](https://github.com/joke-lx/jc/commit/32025ed9d3ece35087db42a5213457c15d925658))
* **panel:** [#23](https://github.com/joke-lx/jc/issues/23) 点击启动 + 终端面板实时输出 + 每命令终端进程隔离 ([ac27a48](https://github.com/joke-lx/jc/commit/ac27a481a1b01afda3554bac5afe936782f62f4c))
* **panel:** [#24](https://github.com/joke-lx/jc/issues/24) 运行终端面板 dock 视口底部、宽度占满 ([55639ae](https://github.com/joke-lx/jc/commit/55639ae906ba3699e7edf0da63da3850978bc55a))
* **panel:** jc 面板原型 + nx 一体化重构调研 ([8edfe09](https://github.com/joke-lx/jc/commit/8edfe091484462569d9c41d086d8e9f1c53667a3))
* **panel:** 方案展示区回归 + 原型打磨（第4轮） ([adfc38d](https://github.com/joke-lx/jc/commit/adfc38df4e9b79fc3ea42d488136acc0b8ddad15))
* **panel:** 极简可启动面板 + 隔离反馈提交 ([d943d34](https://github.com/joke-lx/jc/commit/d943d343180d4d40b948f4038c10b224b2b6d5fa))
* phase 4 REPL + ws group + GOWORK=off for go workspace ([050a8e2](https://github.com/joke-lx/jc/commit/050a8e246dc2add5b89bdcbfe914d8a62b9fe7c8))
* **toml:** builtin.toml now lives on user disk, not just in bundle ([022e5dd](https://github.com/joke-lx/jc/commit/022e5dd2aee84c65237e9cb0c832c0d32f206963))
* **toml:** migrate L1 commands to builtin.toml (36 commands) ([9d23cb8](https://github.com/joke-lx/jc/commit/9d23cb81ef52b0eb6d60ae2a219ab236475a882d))


### Bug Fixes

* **dev:** [#16](https://github.com/joke-lx/jc/issues/16) pnpm start 先构建并按内容指纹校验，杜绝复用旧后端进程 ([edb1bba](https://github.com/joke-lx/jc/commit/edb1bbaff8b633623b457a110ead368a9f60482a))
* **dev:** [#17](https://github.com/joke-lx/jc/issues/17) start 自动替换本工作区旧构建实例 + 面板页脚构建标识 ([687757b](https://github.com/joke-lx/jc/commit/687757bb059c6497e3c098fde91603b40f0794c7))
* **dev:** [#18](https://github.com/joke-lx/jc/issues/18) 语义合流——最新启动器 + 子进程看门狗合体（主人侧一条命令可同步） ([1ba7aa5](https://github.com/joke-lx/jc/commit/1ba7aa5ffc5fef8e3d6eab63819303fd63c3685c))
* **dev:** 子进程看门狗，dev 启动器被强杀不再留孤儿占端口 ([a1b5246](https://github.com/joke-lx/jc/commit/a1b5246bab1e0733ae05fcf9211955c9fdc71a70))
* **panel:** [#14](https://github.com/joke-lx/jc/issues/14) 命令列表表格展示不全（操作列被推出可视区） ([eddccb8](https://github.com/joke-lx/jc/commit/eddccb8d32910c9fd9c80fcb8baeefb67e9ce085))
* **panel:** 删除命令输出区 div#output（任务 [#10](https://github.com/joke-lx/jc/issues/10)） ([9163c01](https://github.com/joke-lx/jc/commit/9163c01b7c72daccb008bfca28dc2080a500cda4))
* **panel:** 删除整个反馈体系（任务 [#11](https://github.com/joke-lx/jc/issues/11)） ([f4b3783](https://github.com/joke-lx/jc/commit/f4b37838a5175673c1d3abad8b3fcf27c95d552f))
* **panel:** 删除重构方案卡片 #planCard（任务 [#9](https://github.com/joke-lx/jc/issues/9)） ([efbd6b4](https://github.com/joke-lx/jc/commit/efbd6b41bed2034010b7565fecc9f48801afa9c0))

## [0.4.0](https://github.com/joke-lx/jc/compare/v0.3.2...v0.4.0) (2026-08-02)


### Features

* **mgr:** add --install mode for one-shot install-and-alias workflow ([932d76e](https://github.com/joke-lx/jc/commit/932d76e95abfc3f4f07bced701ea6c69ad72c3ae))
* **mgr:** add standalone 'install' verb for one-shot tool registration ([765dc54](https://github.com/joke-lx/jc/commit/765dc54ee0962d58fbb801955e5ca8fee88ef0b7))

## [0.3.2](https://github.com/joke-lx/jc/compare/v0.3.1...v0.3.2) (2026-08-02)


### Bug Fixes

* **mgr:** quote spaced exec paths before shell spawn ([245aad9](https://github.com/joke-lx/jc/commit/245aad9af278fa039641b88bbc3af4d1fc49742e))

## [0.3.1](https://github.com/joke-lx/jc/compare/v0.3.0...v0.3.1) (2026-08-02)


### Bug Fixes

* **mgr:** don't attach stdin listeners at module load ([8b21e48](https://github.com/joke-lx/jc/commit/8b21e4879f9eed788aab7f35c3268c7581910163))
* **mgr:** preserve spaced Windows paths in handler preflight ([d682384](https://github.com/joke-lx/jc/commit/d68238488ede7b7dfd5c07146b8121297420f6e3))

## [0.3.0](https://github.com/joke-lx/jc/compare/v0.2.0...v0.3.0) (2026-08-02)


### Features

* **mgr:** add backup and restore for portable registry snapshots ([e73aa23](https://github.com/joke-lx/jc/commit/e73aa23b42cb03084495e660af1f8bb66e674b3a))
* **mgr:** interactive prompts when arguments are missing ([bce1e53](https://github.com/joke-lx/jc/commit/bce1e5328f0c2bf2505c838ea1e5fad675f6d72e))


### Bug Fixes

* **router:** support top-level help shortcuts and direct alias invocation ([2611372](https://github.com/joke-lx/jc/commit/2611372e96d3431ae673df205114f7381f818dbc))

## [0.2.0](https://github.com/joke-lx/jc/compare/v0.1.2...v0.2.0) (2026-08-01)


### Features

* **jc:** jc-development skill, jc mgr unified manager, and handler abstraction ([a6ddf31](https://github.com/joke-lx/jc/commit/a6ddf31bd47fcb1c0172a713cf8540f8947e16f2))

## [0.1.2](https://github.com/joke-lx/jc/compare/v0.1.1...v0.1.2) (2026-06-21)


### Bug Fixes

* **ci:** remove tag creation — release-please already owns this ([491ae89](https://github.com/joke-lx/jc/commit/491ae898a01dedc51ce9746dd311fe7bfb1fbca6))

## [0.1.1](https://github.com/joke-lx/jc/compare/v0.1.0...v0.1.1) (2026-06-20)


### Bug Fixes

* add a 'repository' field pointing at the canonical git URL. ([694e40e](https://github.com/joke-lx/jc/commit/694e40e7d141c5e409d121d797e1c5b62642d39a))
* **ci:** grant id-token write permission for npm --provenance ([cc57964](https://github.com/joke-lx/jc/commit/cc57964c39e0aa1cd842d5e8c2bb073875ca3950))
* **ci:** install deps before publish — tsup not found on runner ([a8088ee](https://github.com/joke-lx/jc/commit/a8088eed5095cb51a5af89fc9f247c4232c97db6))
* **ci:** update npm view check to match the actual package name ([c7f82ff](https://github.com/joke-lx/jc/commit/c7f82fffb44a3d3ea141aea2a9e3918b73b7a3c4))
* **package:** add repository field for npm --provenance validation ([694e40e](https://github.com/joke-lx/jc/commit/694e40e7d141c5e409d121d797e1c5b62642d39a))
* **package:** revert name from @joke-lx/jc to je-cd ([6fb05db](https://github.com/joke-lx/jc/commit/6fb05db0add52a4eb41e0159dbb08f2864f7b352))
* point the existence check at the current package name 'je-cd'. ([c7f82ff](https://github.com/joke-lx/jc/commit/c7f82fffb44a3d3ea141aea2a9e3918b73b7a3c4))
