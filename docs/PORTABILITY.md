# 可移植性审计：干净机器上「别人装不上 / 跑不起来」

> 审计日期：2026-12-04（Asia/Shanghai）
> 审计对象：`/Users/admin/Codes` 下的 Hive 全家桶 + 两个 DSH 插件
> 审计者：portability-audit（subagent）；结论按“陌生用户在一台干净机器上按 README 走”这一条路径整理
> 环境：macOS 27.2.1 (arm64)、node v24.14.0、npm 11.10.1、git 2.56.0
> 验证方式：逐仓库 `npm test`；把单仓库复制到 `/tmp`、去掉同级 checkout 并收窄 PATH 模拟干净机器；CJK + 空格路径实测。**没有**真机/真 VM 复测，**没有**重启 DSH，**没有**改动 `~/.dsh` 的实际配置（只读）。

严重度：**blocker** = 干净机器按 README 走会直接失败；**major** = 需要用户额外知识/手工补救才能跑通；**minor** = 可跑但体验或文档有坑。

---

## 1. 总表

| 仓库 | `engines.node` | 原有主要阻塞 | 本次已修 | 仍记录未修（有归属） |
| --- | --- | --- | --- | --- |
| [hive](https://github.com/d86e/hive)（`@d86e/hive`） | `>=22.19` | README 要求手工改 desktop profile、把 bins 写成绝对路径；e2e 隐式依赖同级 checkout | README Mode A 改为 `dsh plugin ... add` + PATH/npx 默认；e2e 缺依赖时整组 skip 并给出前置 | 裸 checkout 的 `node bin/hive.js init` 失败无提示（@d86e/hive 解析归 portability） |
| [hive-consensus](https://github.com/d86e/hive-consensus) | `>=22.19` | hook/config.json 写死本机路径 | engines/CI（hook 与 config 由 config-portability 已修，见 `9a557ca`） | — |
| [hive-tasks](https://github.com/d86e/hive-tasks) | `>=22.19` | engines 与 DSH 插件不一致 | engines/CI | 状态机瘦身（删 block）由 four-states 负责 |
| [hive-runner](https://github.com/d86e/hive-runner) | `>=22.19` | 单测硬编码 `/Users/admin/Codes/...` 与 CI `sed` 补丁；Hive CLI/agent 解析只有 PATH 名 | `HIVE_RUNNER_*_BIN` → 同级 checkout → PATH，缺失则 skip；CLI/适配器 PATH→npx；`--exec` 明确报错；CI 去 sed | — |
| [hive-panel](https://github.com/d86e/hive-panel)（`@d86e/hive-panel`） | `>=22.19` | 默认端口被占用时裸抛堆栈；README 示例写死 `~/Codes` | EADDRINUSE 一行提示 + `--port 0`；参数校验；README 去掉本机路径 | — |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | `>=22.19` | hook 写死 node/checkout 路径（portability 已修） | engines/CI | checkout 里 `bin/moc.js` 无执行位（见 §6） |
| [dsh-hive-panel](https://github.com/d86e/dsh-hive-panel) | `>=22.19` | `bins` 没有自动回退，README 让用户填绝对路径；README 让用户手改 desktop profile | `bins` 默认 PATH 名，缺失时 `npx` 重试一次 + 安装提示；README 改为 `dsh plugin --profile desktop add` 并写清前置 | 历史研究文档里的本机路径（证据保留，见 §6） |
| [dsh-hive-runner](https://github.com/d86e/dsh-hive-runner) | `>=22.19` | `tasksBin/hiveBin` 同上；README 手改 profile | 同上（`npx -y -p hive-tasks` / `-p hive-consensus`） | — |

**engines 统一**：八个仓库现在全部 `"node": ">=22.19"`；CI 矩阵统一为 node 22/24（DSH 插件钉 22.19.0）。此前的混用是 `>=20`（核心 CLI）与 `>=22`/`>=22.19`（DSH 插件）。

---

## 2. 检查项逐条结论

### 2.1 路径假设（绝对路径 / /tmp / ~/Codes / macOS 专有 / Windows / shebang）

| 仓库 | 问题 | 严重度 | 证据 | 处理 |
| --- | --- | --- | --- | --- |
| hive-runner | 单测 helper 写死作者本机绝对路径，CI 用 `sed` 打补丁才能跑 | **blocker** | `test/helpers.mjs`（原 `/Users/admin/Codes/hive-tasks/...`）、`.github/workflows/ci.yml`（原 `sed -i.bak`） | **已修** `6480342`：env → 同级 checkout → PATH，缺依赖 skip |
| hive | e2e 默认找同级 checkout，缺了就报错而不是给前置 | **blocker**（文档体验） | `test/e2e.test.mjs` | **已修**：缺依赖整组 `skip` 并打印缺失清单；README 写清前置 |
| hive-panel | README 快速开始使用 `~/Codes/project` | minor | `README.md` / `README.zh-CN.md` | **已修** `430d709`：改为 `/path/to/repo` |
| dsh-hive-panel | dev 脚本 `scripts/verify-host-exec.mjs` 写死本机 checkout、`/tmp/hive-demo` | major（仅开发脚本，不在 `npm test`） | 同名文件 | **已修** `8c00fdb`：env → 同级 → cwd 默认，缺 demo repo 时 skip |
| dsh-hive-panel | 研究文档（`docs/RESEARCH.md`、`docs/DESIGN.md`、`docs/QUEEN-ACTIVATION.md`）含 `/Applications/...`、`/tmp/...` | minor | 这些是当时的实测证据 | **记录不改**：历史证据，正文已注明研究环境；运行时代码无本机路径 |
| merge-on-commit | checkout 的 `bin/moc.js` 是 644（git 内无执行位） | minor | `ls -l bin/moc.js` | **记录**：npm publish/install 会自动 chmod；直接 `./bin/moc.js` 才会失败。仓库归 portability/hook 范围 |
| 全部 | shebang 统一 `#!/usr/bin/env node`；bin 目录包在 npm `bin` 字段里 | — | 各 `bin/*.js` | 验证通过 |
| 全部 | Windows 不支持：POSIX shell hook、`chmod`、`/bin/sh`、`npx.cmd` 分支未测 | minor（未声明） | 代码与 hook | **记录**：建议 README 标注 “macOS/Linux only”；未在 Windows 实测 |

### 2.2 命令解析：绝对二进制路径 → 「PATH → npx」

| 位置 | 原行为 | 修复后 | 状态 |
| --- | --- | --- | --- |
| dsh-hive-panel `bins.hive/tasks/run/moc` | 默认 PATH 名；DSH 宿主 PATH 里没有时只能让用户填绝对路径 | 默认 PATH 名；shell 返回 127 时同 argv 用 `npx -y -p <包> ...` 重试一次；两者都失败 → stderr 带 `npm i -g ...` 与 `config.bins.<key>` 提示；用户显式配置的绝对路径**永不替换** | **已修** `d296a21`，verify 29→30 checks |
| dsh-hive-runner `tasksBin/hiveBin` | 同上 | `hive-tasks` → `npx -y -p hive-tasks hive-tasks`；`hive` → `npx -y -p hive-consensus hive`；绝对路径不替换；失败带 `tasksBin/hiveBin` 提示 | **已修** `f32ac69`，+2 测试 |
| hive-runner 三个 Hive CLI（`HIVE_TASKS_BIN/HIVE_BIN/MOC_BIN`） | env 覆盖或裸名，缺失时只有 ENOENT | env 覆盖 → PATH → `npx -y -p <包> <bin>`；显式路径按原样 | **已修** `6480342` |
| hive-runner `--adapter dsh/claude/codex` | 裸名，缺失时 ENOENT | PATH → `npx @deepseek-ai/dsh` / `@anthropic-ai/claude-code` / `@openai/codex` | **已修** `6480342` |
| hive-runner `--exec PATH` | 裸名或路径，缺失时 exit 127 + 模糊 stderr | 路径/裸名都解析；**不猜 npm 包**，裸名缺失立即报 `--exec X was not found on PATH; pass an absolute path or install it` | **已修** `6480342` |
| hive-panel `HIVE_BIN/HIVE_TASKS_BIN` | 已有 PATH 名默认 + env 覆盖（文档明确） | 保持：独立看板设计上“缺 CLI 退化为空数据”；不加 npx 自动下载 | 记录：设计如此，已验证 |
| @d86e/hive 核心解析 | 已由 portability 修成“依赖包内解析 → 同级 → PATH”（`37e79bf`） | 不在本次改动范围 | 记录 |

默认值与回退包（写进了两个插件 README/SPEC/cordis.patch.yml）：

- `hive` → `npx -y -p @d86e/hive -p hive-consensus -p hive-tasks -p hive-runner -p merge-on-commit hive`
- `tasks` → `npx -y -p hive-tasks hive-tasks`；`run` → `npx -y -p hive-runner hive-run`；`moc` → `npx -y -p merge-on-commit moc`
- dsh-hive-runner：`hive-tasks` → `npx -y -p hive-tasks hive-tasks`；`hive` → `npx -y -p hive-consensus hive`

### 2.3 版本 / 引擎 / peerDependencies

- 八个仓库 `engines.node` 已统一为 `>=22.19`；`package.json` + CI 矩阵同步（见 §5 提交列表）。
- peerDependencies：只有 dsh-hive-runner 声明了 `"@deepseek-ai/dsh-tools": "*"`，不是过窄；dsh-hive-panel 无 peerDeps，靠 `dsh.compatibility.dsh: "0.2.2-rc.5"` 声明宿主版本。
- 注意：npm 上 `@deepseek-ai/dsh@0.2.2-rc.5` 自身 `engines.node` 是 `>=24.9.0`。插件的 `>=22.19` 是包本身的下限，实际运行时由 DSH 宿主决定；**记录**而非改窄。
- 兼容性钉版本：两个插件都声明 `dsh.compatibility.dsh = 0.2.2-rc.5`，换 DSH 版本需要 `dsh plugin --profile <p> allow-version <pkg>@<ver> --dsh-version <exact> --accept-risk`（DSH CLI 自带提示）。**记录**：这是有意的窄兼容声明。

### 2.4 安装步骤（README 里只有本机成立的步骤）

| 仓库 | 原步骤 | 问题 | 修复 |
| --- | --- | --- | --- |
| hive / dsh-hive-panel / dsh-hive-runner | “desktop profile 由 App 管理，`dsh plugin` 会拒绝修改，请手工编辑 `~/.dsh/profiles/desktop/package.json` + `pnpm install`” | ①“会拒绝”与当前 DSH 实现不符（`dsh plugin --profile desktop add` 支持在 App 退出后改）；②手工编辑复制粘贴易错；③示例用 `link:/Users/...` 只有本机成立 | README 改为：完全退出 DSH Desktop → `dsh plugin --profile desktop add dsh-hive-panel dsh-hive-runner`（CLI 与宿主同版本、`dsh`/`pnpm` 在 PATH）→ 重启；附“手工编辑”折叠段，用 npm 版本号而非本机 link |
| hive | Mode A 第 4 步要求 `bins` 全写绝对路径 | 与新默认解析矛盾，且把“DSH 不继承 shell PATH”当必然 | 改为只配 `repos`；`bins` 变成“需要固定某 checkout 时的可选项” |
| dsh 插件 | 未写 `dsh`/`pnpm` 前置、未写 profile 首次初始化 | 干净机器会卡住 | 已写入两个插件 README 的 Install 段 |

> 验证方式：`dsh plugin --profile desktop` 的行为来自本机 DSH CLI 源码（`plugin-BGnVfe_D.js`：desktop profile 用 `runProfilePnpm` + `reconcile` 更新 `dsh.profile.bundles`）。**未实际执行**该命令——它会修改 `~/.dsh`，按约束只读。因此标记为“代码路径已验证、命令未执行”。

### 2.5 测试依赖（隐式同级 checkout）

| 仓库 | 原状 | 修复 | 验证 |
| --- | --- | --- | --- |
| hive-runner | `test/helpers.mjs` 写死 `/Users/admin/Codes/{hive-tasks,hive-consensus,merge-on-commit}/bin/*`；CI 里 `sed` 替换 | `HIVE_RUNNER_TASKS_BIN / HIVE_RUNNER_HIVE_BIN / HIVE_RUNNER_MOC_BIN` → `../hive-tasks` 等同级 checkout → PATH；缺失时 12 个集成用例 `skip` 并打印前置，10 个解析单测照跑；CI 改为设置三个 env（删掉 sed） | **已验证**：单仓库复制到 `/tmp/solo-hive-runner`、PATH 无 Hive CLI → `pass 10 / skip 12 / fail 0` |
| hive e2e | 同级 checkout 缺失时 scenario 直接失败 | 缺失时 8 个 scenario 全部 `skip` 并打印缺失清单；README 写明 `HIVE_E2E_*_BIN` 覆盖 | **已验证**：`/tmp/solo-hive` → `skipped 8 / failed 0`；本机齐全时 `pass 8` |
| dsh-hive-panel | `scripts/verify-host-exec.mjs` 写死路径 | env → 同级 → cwd；缺 demo repo 时第 10 项 skip | **已验证**：本机运行 `9 checks passed`（第 10 项 skip） |
| 其余仓库 | 无同级依赖 | — | 已在隔离副本验证 |

### 2.6 网络 / 端口

- **端口**：hive-panel 默认 `7717`，`--port 0` 让 OS 分配并从输出读回真实端口（原有）；本次补上 **EADDRINUSE 一行提示**（`--port 0` 或换端口）与非法 `--port/--repo` 校验，新增 `test/port.test.mjs`（占端口实测）。绑定地址仍是 `127.0.0.1`，无认证，README 已警告。两个 DSH 插件不监听端口（走 `connection.fetch` 同源路由）。
- **网络**：仓库本身零运行时下载；唯一需要网络的是**首次 npx 回退**（把缺失 CLI 拉进 npx cache）与 `npx` 自身。离线机器：`npm i -g ...` 或把 `bins/tasksBin/hiveBin/HIVE_*_BIN` 指向绝对路径；两个插件 README 已写明。
- **代理**：npx 走 npm 的 registry/proxy 配置（`npm_config_*` 继承）；未单独实现代理逻辑。

### 2.7 数据目录（`~/.dsh` / HOME）

- 运行时代码里没有写死 `~/.dsh`、`os.homedir()` 或绝对 HOME 路径（grep 验证；`~/.dsh` 只出现在 README 的安装步骤里，且现在由 `dsh plugin` CLI 代为修改）。
- 各 CLI 的状态都在仓库内（git refs + `.hive/`）；DSH 插件的状态在 DSH 进程内存/仓库内。
- 两个插件 README 现在明确“先退出 DSH Desktop 再装”，避免与运行中的 App 争 profile 锁。

### 2.8 权限 / 平台 / CJK

- bin 文件 shebang 统一 `#!/usr/bin/env node`；hive / hive-consensus / hive-panel / hive-runner / hive-tasks 的 bin 在 git 里是 755。
- merge-on-commit `bin/moc.js` 在 git 里是 644（见 §2.1）；npm 安装会修正。
- **CJK + 空格路径实测**：`/tmp/中文 仓库-check` 下 `hive init`、`hive claim`、`hive tasks add/list`、提交触发 pre-commit hook 全部成功，行为与 ASCII 路径一致（两者都有 moc init 的 dev-only 问题，见 §6）。
- POSIX-only（Windows 未支持/未测）。

---

## 3. 已验证 / 未验证

### 已验证（本机，2026-12-04）

| 仓库 | 命令 | 结果 |
| --- | --- | --- |
| hive | `npm test` | pass 32 / fail 0（隔离副本同样通过） |
| hive | `npm run test:e2e` | pass 8 / fail 0；隔离副本 skip 8 / fail 0 |
| hive-consensus | `npm test` | pass 24 / fail 0 |
| hive-panel | `npm test` | pass 64 / fail 0（含新增端口 3 例） |
| hive-runner | `npm test` | pass 22 / fail 0（four-states 修复 block 路径后；此前 1 例因 hive-tasks 并发删 block 失败，已由对方 `a9c3405` 收口） |
| hive-tasks | `npm test` | pass 41 / fail 0 |
| merge-on-commit | `npm test` | pass 18 / fail 0 |
| dsh-hive-panel | `npm test`（`node --check` + verify） | 30 checks passed |
| dsh-hive-runner | `npm test` | pass 112 / fail 0 |

> 测试数字会随并发 agent 的改动浮动（本审计期间 dsh-hive-runner、dsh-hive-panel、hive-panel、hive-tasks 都在被其他 agent 改动）。以上为报告写成时的最后一次全量结果。

### 未验证 / 不能验证

1. **真实干净机器/新 VM**：用 `/tmp` 独立副本 + 收窄 PATH 模拟，未在全新 macOS/Linux 上从零 clone 走一遍。
2. **DSH 插件在真实 DSH 里安装/加载**：没有重启/新起 DSH 进程，`dsh plugin --profile desktop add ...` 未实跑（会改 `~/.dsh`）。只从 DSH CLI 源码确认了行为路径。
3. **Linux**: CI 配置了 ubuntu，但本机没跑 Linux；Windows 完全未测。
4. **离线**：未断网实测 npx 回退失败时的提示（逻辑与测试覆盖了 127 分支，提示文本由单测断言）。
5. **npm 发布物**：`npm pack --dry-run` 在两个插件与核心包通过；未做真实 `npm i` 的端到端（hive e2e scenario 8 覆盖了本地打包安装的 umbrella 路径）。

---

## 4. 复现本审计

```bash
# 1) 干净机模拟：每个仓库单独放，不把同级 checkout 放到一起
mkdir -p /tmp/solo && cp -R hive /tmp/solo/hive && rm -rf /tmp/solo/hive/.git
cd /tmp/solo/hive && npm test            # pass
npm run test:e2e                          # skipped（缺同级 CLI），不是 failed

# 2) hive-runner 同理：
cp -R hive-runner /tmp/solo/hive-runner && cd /tmp/solo/hive-runner && npm test

# 3) 有同级 checkout 时验证真实 e2e：
cd <Codes>/hive && npm run test:e2e      # pass 8

# 4) DSH 插件（会改 ~/.dsh，按需执行）：
#    完全退出 DSH Desktop 后
dsh plugin --profile desktop add dsh-hive-panel dsh-hive-runner
```

---

## 5. 本次提交

| 仓库 | commit | 内容 |
| --- | --- | --- |
| hive | （本文件同 commit） | README Mode A 可复现安装、e2e skip、`docs/PORTABILITY.md`、CI matrix；engines 已随 portability 的 `37e79bf` 提交 |
| hive-consensus | `72d5b2e` | engines/CI/Node 文档 |
| hive-tasks | `acae82d` | engines/CI/Node 文档 |
| hive-runner | `6480342` | CLI/适配器 PATH→npx、`--exec` 报错、测试前置 env/skip、CI 去 sed、README/SPEC |
| hive-panel | `c1bf03f`, `430d709` | 端口冲突处理 + 测试、README 去本机路径、engines/CI |
| merge-on-commit | `f9db920` | engines/CI |
| dsh-hive-panel | `d296a21`, `8c00fdb` | bins PATH→npx + 提示、README 安装步骤、dev 脚本路径 |
| dsh-hive-runner | `f32ac69` | tasksBin/hiveBin PATH→npx + 提示、README 安装步骤、engines/CI |

> `docs/` 不在 `@d86e/hive` 的 npm `files` 里，本文件只随仓库 git 提供，不随 npm 包发布。

---

## 6. 记录但按边界未修

| 项 | 归属 | 说明 |
| --- | --- | --- |
| hive-consensus 的 pre-commit hook 与 `.hive/config.json` 可移植性 | config-portability（已提交 `9a557ca`：config 变 portable record，hook 运行时解析） | 只记录状态，未改 |
| @d86e/hive 的依赖/核心解析、merge-on-commit hook | portability（`37e79bf`、`08a5db7`） | 未改；但记录一个残余体验问题：**裸 checkout**（无 `node_modules`、无同级 checkout）执行 `node bin/hive.js init` 会 3 个核心全 fail 且**没有任何原因输出**（`runInherit` 把 ENOENT 吞成 exit 1）。README 的 `npx @d86e/hive init` 不受影响。建议在 `src/exec.js` 的 ENOENT 分支打印“未找到 X，npx 安装或 npm install”。 |
| hive-tasks 删除 block/unblock、hive-runner `--max-attempts` 路径 | four-states（`07a05c0`、`a9c3405`） | 未改；本审计期间曾出现跨仓库暂时不兼容（hive-runner 测试 1 例失败），已由对方收口 |
| dsh-hive-panel / dsh-hive-runner 的 last-run / 四泳道特性 | 其他并行 agent | 未改 |
| merge-on-commit `bin/moc.js` 执行位 | merge-on-commit 维护者（与 hook 同仓库） | 建议 `chmod +x bin/moc.js && git update-index --chmod=+x bin/moc.js`；npm 安装不受影响 |
| DSH 插件兼容性钉 `0.2.2-rc.5`、DSH 自身 `engines >=24.9` | DSH 插件维护者 | 有意为之；换版本用 `dsh plugin ... allow-version`，README 可补一句 |
