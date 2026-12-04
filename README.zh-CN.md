<div align="center">

# Hive

[English](README.md) · **简体中文**

**一个在 git 里自我协调的 AI agent 蜂群。**

没有服务端。没有数据库。没有守护进程。没有 SDK。

5 个自家 CLI · 35+ 个命令 · 零第三方依赖

[![npm](https://img.shields.io/npm/v/@d86e/hive?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/@d86e/hive)
[![CI](https://img.shields.io/github/actions/workflow/status/d86e/hive/ci.yml?style=for-the-badge&logo=github)](https://github.com/d86e/hive/actions)
[![License](https://img.shields.io/badge/license-MIT-yellow?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-brightgreen?style=for-the-badge&logo=node.js)](https://nodejs.org)

</div>

---

## 跑第一个任务

在一个已经在 git 下的项目里：

```bash
npx @d86e/hive init
```

它会装好提交钩子、协调用的 ref 和角色契约，然后打印它接了什么。四个核心 CLI 是
`@d86e/hive` 的 dependencies，npx 会把它们和主包一起装好；`init` 解析每个核心时先看
主包自带的 `node_modules`、再看 `PATH`，所以旧版本的全局命令抢不走 npx 装下的版本。
全程不需要全局安装。给蜂群一件活：

```bash
hive tasks add --title "auth 改成对象入参" --role coder --scope src/auth.ts --acceptance "npm test -- auth"
hive run --once --agent w1
```

一轮：runner 领走卡片、公告卡上的路径、拉起 agent、在它干活时续约、对提交的干净快照跑验收命令、记账，然后退出。

**检查结果。** `hive tasks list` 显示这张卡是 done 并带结果提交；`git log -1` 显示 agent 真正提交了什么；`hive panel` 打开只读看板。验收命令失败的话，卡片是 `failed` 并附上命令输出——绝不会悄悄 done。

```bash
hive panel     # http://127.0.0.1:7717
```

## 一句话，五个问题

| 你问 | Hive 用谁回答 |
| --- | --- |
| 还剩什么？ | **hive-tasks** —— 一棵 git 树里的卡片，带依赖、优先级和验收 |
| 谁在做什么？ | **hive-consensus** —— 共享公告板加上集体记忆 |
| 有没有人丢掉改动？ | **merge-on-commit** —— 提交时三方合并，冲突带着标记提交而不是阻塞 |
| 谁来起 agent？ | **hive-runner** —— 一轮：解冲突、领卡、起进程、心跳、验收、记账、退出 |
| 现在在发生什么？ | **hive-panel** —— 同一批 ref 上的只读看板 |

**共识 = 共享状态 + 集体记忆：** 公告板说明谁在写什么，经验、角色与裁决让后来的 agent 直接继承同一批事实。

## 状态放在哪

```
refs/hive/v1/tasks    一棵树：每张卡一个 blob
refs/hive/v1/lease    谁公告了要写这个路径，公告到什么时候
refs/hive/v1/board    每个 agent 现在在做什么
refs/hive/v1/mode     free，或测试红时暂停派发的 freeze（只是建议）
.hive/events.jsonl    发生了什么，一行一个事件
```

这就是全部数据库。每次修改都是对同一个 ref 的 CAS，所以两个 agent 抢同一张卡只会产生一个赢家——而且不需要协调服务。

## 为什么这么小

| 决定 | 省掉了什么 |
| --- | --- |
| 状态放在 ref 和文件里 | 没有数据库、没有迁移、没有备份方案、没有同步 bug |
| 用 CAS 而不是协调服务 | 没有服务、没有死锁、没有选主 |
| 公告是知情，合并是正确性 | 漏掉一次公告也不会写坏仓库 |
| 冲突带着标记提交，而不是阻塞 | 队列从不等一个人 |
| 执行器跑完一轮就退出 | 没有守护进程、没有监督树、没有卡住的进程 |
| 主包只依赖自家 CLI | npx 一次装上五个；没有第三方供应链 |

## 为什么不要控制面

Agent 框架通常从控制面开始：一个调度服务、一个队列、一个数据库。协调因此活在仓库**旁边**，仓库变成了控制面复制来复制去的载荷。

Hive 押的是反面：**一个蜂群需要达成的共识，本来就装得进 git。** git 给了原子 CAS、内容寻址、历史和 diff。我们不需要第二个数据库——只需要不再把 git 当成"最终 diff 落地的地方"。

| | 控制面 | Hive |
| --- | --- | --- |
| 要跑的进程 | 服务 + 队列 + worker | 没有；你调用的一个 CLI |
| 状态 | 数据库 | ref 加一个 JSONL 文件 |
| 安装 | 服务、凭据、端口 | `npx @d86e/hive init` |
| 故障模式 | 控制面挂了 | git 还好；每个命令都是本地的 |
| 协调住在哪 | 仓库旁边 | 仓库里面，跟着 `git push` 走 |

## 架构

```
        人 / IDE / CLI                        也可以直接用 git
               │
               ▼
      ┌──────────────────┐
      │    @d86e/hive     │   init · plan · run · tasks · stats · board · commit · doctor
      └────────┬─────────┘
    ┌──────────┼──────────────┬──────────────────┐
    ▼          ▼              ▼                  ▼
 hive-runner  hive-tasks  hive-consensus   merge-on-commit      hive-panel
 跑一轮       卡片与 DAG   公告、记忆      提交时三方合并       只读看板
    │          │              │                  │                  │
    └──────────┴──────┬───────┴──────────────────┴──────────────────┘
                      ▼
        Git 仓库——唯一的数据库
          refs/hive/v1/tasks   一棵卡片树
          refs/hive/v1/lease   谁公告了要写这个路径，公告到什么时候
          refs/hive/v1/board   agent 的在场与心跳
          refs/hive/v1/mode    free | freeze（测试红时暂停派发，只是建议）
          .hive/events.jsonl   只追加的遥测
```

指向最底层的每一根箭头，都是一次 ref 上的 CAS 或一次日志追加：`claim` 换卡片 blob 并公告卡上的路径，
提交走钩子和 `merge-tree`，看板与面板只读。除此之外没有共享的东西，也就没有会漂移的东西。

`hive init` 还会维护 `AGENTS.md` 里一个带标记的区块（`<!-- hive:start -->` … `<!-- hive:end -->`），
任何 agent 打开仓库就能读到协议，不需要口头交代。标记之外的内容永远不动，区块原地替换。
`hive init` 还会在角色契约旁写出项目 DSH skill（`.dsh/skills/hive-queen/SKILL.md`），女王会话可按需加载操作清单与命令示例。

## 你得到什么

| 能力 | 含义 |
| --- | --- |
| **任务卡** | 目标、范围、依赖、优先级、验收命令、尝试次数、结果提交。ready 和 next 是算出来的，不存储。 |
| **会过期的路径公告** | 认领时对卡上写明的每个路径——或 `resource:...` key——发一条带过期时间的公告。`hive claim` 和 `hive guard` 永远成功；同一路径上别人的公告以 `overlaps` 返回——是信息，不是红灯。多个 agent 可以同时写同一个文件，提交时由 merge-on-commit 合并。公告过期后就不再被报告。 |
| **合并安全的提交** | 并发提交在提交时三方合并。真冲突带着标记提交并排进队列。 |
| **一轮执行** | 解冲突、领卡、起进程、按 TTL 的 60% 续约认领与公告、在 HEAD 快照上验收、记账、退出。 |
| **会协调的蜂皇** | 把目标拆成细粒度卡片（一张卡 = 一个可独立验收的操作，验收命令必填，默认最多 50 张、0 = 不限），并负责排序节流、每 5 分钟巡检、卡住处置、架构复审、按门禁编排测试与汇报。她不写代码、不 commit。 |
| **发版流水线，而不是一堆卡** | `gate:group` 与 `gate:overall` 测试卡按顺序派发：普通工作 → 模块集成测试 → 总体测试（冒烟、端到端、回归、性能、兼容、安全、文档）→ 全部全绿才允许发版。 |
| **验收，而不是自报** | 退出时没有提交 = 失败；验收跑在提交的干净快照上，不是工作区。 |
| **看板** | agent、任务泳道、事件尾巴——只读。 |
| **一个入口** | `hive init` 接好一切；每个子命令路由到拥有它的工具。 |

## 女王做什么

女王是蜂群的协调者：规划、排序、监督、复审、治理与汇报——除了写代码，其余协调工作都由她承担。

| 职责 | 具体做什么 |
| --- | --- |
| 规划 | 读仓库、现有卡与经验；把目标拆成细粒度卡片——一张卡 = 一个可独立验收的操作（单个函数、接口、页面元素、迁移或测试文件），每张都必须带可执行验收命令；约 15 分钟一张，真实依赖写进 `after`；宁可 60 张小卡也不要 6 张大卡，但不拆无意义的碎步 |
| 排序 | 优先级、真实的 `after`、门禁标签；用 supervisor 的 pause/resume 与每角色并发上限节流 |
| 监督 | 默认每 5 分钟巡检：读看板、supervisor 状态、最近 run 记录与事件尾部；心跳 warn、超时、反复失败、长期不消的 overlap、缺失复审、门禁错位都要动手处理，而不是只报告 |
| 处置 | 读 `.hive/runs/<id>.json` 与事件后按序处置：reopen 并把指导写进 reason（下一次 worker prompt 顶部会带上）→ 拆分 → 改角色/重建 → pause（环境）→ 删除 → 升级；每个动作落 `queen_intervention { card, action, reason }` 事件，删除事件带被删卡摘要，同一张卡处置超过 3 次升级为需要人类决策的红旗 |
| 复审 | 验收后按模块边界、依赖方向、命名、重复实现、错误处理、文档/ADR、测试覆盖复审，落 `arch_review { card, verdict, findings }`；reject 则 reopen 原卡并补细粒度修复卡 |
| 治理 | 用 ADR（`docs/adr/NNNN-title.md`）定架构；把命名、提交格式、验收模板、测试、评审合并、失败重试规范写进仓库文件（`AGENTS.md`、`CONTRIBUTING.md`、`docs/CONVENTIONS.md`、`.hive/roles/*.md`）；规范变更留痕；同一类问题第 3 次升级为规则 |
| 汇报 | 简短状态（已完成 / 运行中 / 阻塞）、需要的决策与带推荐的选项；产品决策留给人类 |

完整职责矩阵、门禁定义，以及 `docs/CONVENTIONS.md`、`docs/adr/README.md` 的推荐骨架见
[docs/QUEEN.md](docs/QUEEN.md)。`hive init` 会把生效契约写到 `.hive/roles/queen.md`（中文参考
`.hive/roles/queen.zh-CN.md`），把操作清单写到 `.dsh/skills/hive-queen/SKILL.md`，女王会话
可按需加载。

触发是机械的：DSH 的 Hive runner 把监督事件合并成一条摘要注入女王会话；没有活着的女王会话时
摘要留在待处理列表。健康蜂群不会收到任何消息。

## 模式 A —— 装进 DSH：常驻蜂群 + 面板

前置：Node ≥ 22.19，DSH 桌面版以服务方式常驻（或使用 CLI 管理的 DSH profile）。

1. **装五个 CLI。** `@d86e/hive` 是入口（`init`、`roles` 和所有子命令），`hive-consensus` 管公告板、共享经验与裁决，`hive-tasks` 管任务卡，`hive-runner` 跑一轮，`merge-on-commit` 在提交时做三方合并：
```bash
npm i -g @d86e/hive hive-consensus hive-tasks hive-runner merge-on-commit
```

2. **初始化仓库。** 依次执行 moc、consensus、tasks 的初始化，然后写入 `.hive/roles.yaml`、角色契约、钩子和 `AGENTS.md` 区块：
```bash
hive init
```

3. **把两个 DSH 插件装进 profile。** 先完全退出 DSH 桌面版；`dsh` CLI 的版本要与桌面运行时一致，并且在 PATH 上。命令会同时更新 `dependencies` 和 `dsh.profile.bundles`：
```bash
dsh plugin --profile desktop add dsh-hive-panel dsh-hive-runner
```
   桌面应用从没打开过的话，先启动一次让它生成 profile，再退出后执行。CLI 管理的 profile 用
   `dsh plugin --profile web add ...`，重启方式换成 `dsh web`。

4. **在同一个 profile 的 `cordis.patch.yml` 里指向你的仓库。** 二进制不需要绝对路径：插件从
   PATH（DSH 的 shell）调用 `hive`、`hive-tasks`、`hive-run`、`moc`，找不到时自动用 npx
   重试。只有要固定某个 checkout 时才写 `bins`；`repos` 是唯一必需的绝对路径（在仓库里跑 `pwd`）：
```yaml
- id: hive-panel
  name: dsh-hive-panel
  config: { writable: true }
  # 可选：某个 CLI 没全局安装时
  # bins: { hive: /abs/hive, tasks: /abs/hive-tasks, run: /abs/hive-run, moc: /abs/moc }
- id: hive-runner
  name: dsh-hive-runner
  config: { repos: [/abs/your-repo] }
```
然后完全退出 DSH 桌面版再启动——刷新页面不够（之后每次改配置也一样）。用源码 checkout 的话，
第 3 步把 npm 包名换成 `link:/path/to/dsh-hive-panel`。

5. **用起来。** 打开该仓库的会话 → **Hive / 蜂群** 标签 → 自动进入女王模式，或点「让女王接管」 → 在输入框说目标 → 女王拆卡 → 智能体自动接卡 → 面板看进度；每个角色的并发在面板里改（默认 5，0 表示暂停该角色）。仓库跟着会话走，没初始化的仓库可以在标签页里初始化，女王模式按会话算（`/queen off` 退出），面板命令走会话的 sandbox。只有 DSH 进程在跑，蜂群才会继续执行——关掉就停，已认领的卡在认领过期后回到看板。

**最小 5 分钟清单：** 装 CLI → `hive init` → 退出桌面版后 `dsh plugin --profile desktop add dsh-hive-panel dsh-hive-runner` → 配 `repos`（可选 `bins`）→ 重启 DSH → 打开 Hive 标签说一个目标。

## 模式 B —— 和 Claude Code 配合：让它当执行者

`hive init` 还会把 Claude Code 接进公告板。

1. **`.claude/settings.json` 里的 PreToolUse 钩子。** 每次 `Write`/`Edit`/`MultiEdit` 之前，Claude Code 都会跑 `hive guard`；它公告这次要碰的路径，永远不阻塞工具调用。路径也被别人公告时，钩子打印一条 overlap 提示，模型照常干活——是信息，不是闸。
2. **pre-commit 钩子只做公告，链在 merge-on-commit 前面。** hive 把 staged 路径公告到看板（一行输出，永远 exit 0），然后 merge-on-commit 把基于旧版本的改动三方合并进本次提交，而不是静默覆盖别人的修改。**不要用 `--no-verify` 绕过**：那会把两个钩子都跳掉。

两种用法：

- **（a）你自己在 Claude Code 里干活。** 钩子会在你碰每个路径时替你公告；别人也在写时，你只看到一条 overlap 提示，继续干活。先给钩子一个稳定身份：`export HIVE_AGENT=you`。
- **（b）让 Claude Code 当执行器。** 把卡片排进队列，用一轮执行驱动：
```bash
hive tasks add --title "add token refresh" --role coder --scope src/auth.ts --acceptance "npm test -- auth"
hive run --once --agent w1 --adapter claude
```
`--adapter claude` 让 `claude -p` 当执行器（角色在 `.hive/roles.yaml` 里写了 `adapter` 时以角色为准），需要 `claude` CLI 在 PATH 上。

**和模式 A 的差别：** 没有常驻 supervisor，也没有面板；靠 `hive tasks ready/claim/done` 和 `hive run` 推进，你不敲命令时不会有东西自己动。

**最小 5 分钟清单：** `hive init` → 检查 `.claude/settings.json` → `export HIVE_AGENT=you` → 加一张卡 → `hive tasks ready` → `hive run --once --adapter claude`。

## 命令

| 命令 | 去向 |
| --- | --- |
| `hive init [--force]` | 三个 init、`.hive/roles.yaml`、角色契约 |
| `hive roles <list\|add\|rm>` | `.hive/roles.yaml` 里的角色——列出、新增或更新、删除 |
| `hive tasks <cmd>` | add、ready、next、claim、done、fail、retry、block、renew、plan、stats |
| `hive run <cmd>` | 一轮；`--concurrency`、`--budget`、`--shadow`、`--timeout` |
| `hive plan --goal ... [--max-cards 50] [--apply]` | 蜂皇写细粒度 plan.json（默认 50 张，`0` = 不限）；`--apply` 才创建卡片 |
| `hive board / mode / claim / release / renew / verdict / learn / recall / events` | 协调 |
| `hive commit ...` | merge-on-commit |
| `hive stats [--since 24h]` | 卡片与执行的聚合 |
| `hive panel [--port 7717]` | 只读看板 |
| `hive doctor` | git、HEAD、二进制、task ref、角色、钩子 |

## 角色

`.hive/roles.yaml` 是这个 umbrella 唯一拥有的文件，把角色映射到 runner 使用的设置：

```yaml
queen:
  adapter: dsh
  model: deepseek-pro
  prompt: .hive/roles/queen.md
```

`adapter` 是编码宿主（`dsh`、`claude`、`codex`；runner 默认 `dsh`），`model` 传给适配器，`prompt` 是契约文件，从仓库根解析，注入到卡片提示的开头。也接受行内映射（`queen: { model: deepseek-pro }`）。

女王契约不是占位符：`hive init` 会从 `templates/roles/queen.md` / `templates/roles/queen.zh-CN.md` 写出 `.hive/roles/queen.md`（英文）与 `.hive/roles/queen.zh-CN.md`（中文参考），覆盖完整职责矩阵——规划、排序、监督、失败处置、冲突处理、质量门、架构复审、测试门禁编排、规范治理、知识管理与汇报——以及硬边界（不写代码、不 commit、不领卡）。

| 命令 | 做什么 |
| --- | --- |
| `hive roles list [--json]` | 名字、adapter、model，以及契约文件是否存在 |
| `hive roles add <name> [--adapter dsh] [--model M] [--prompt PATH] [--description TEXT] [--force]` | 新建角色和 `.hive/roles/<name>.md`；`--force` 更新已有角色并重写契约 |
| `hive roles rm <name> [--keep-file]` | 从 yaml 删除角色；契约文件保留，`--keep-file` 静默提示 |

`add` 校验名字（`^[a-z][a-z0-9-]{1,31}$`），`--force` 下逐字节幂等。`--description TEXT` 把一行描述写进生成文件的 `## Contract` 小节：换行折叠成空格、去掉首尾空白，超过 2000 字符会被拒绝；`--force` 也会写入新描述。文件由一个面向行的子集解析器读写——没有 YAML 依赖——所以未被改动的行的注释、缩进和引号都会保留。

## 怎样算生效

`npm run test:e2e` 是验收闸门：八个场景，真实 git + 真实 CLI 二进制，在一次性临时仓库里跑（不 mock），
一个场景一个临时目录。八条全过才算 Hive 可用：

1. **重叠公告** —— A 跑 `hive claim src/a.ts` 退出 0；B 认领同一路径也退出 0，并把 A 报成
   overlap；第三个 agent 的 `hive guard` 会把 B 报成 overlap；公告期间提交照常落地——没有任何一方被拒绝。
2. **TTL 到期** —— `--ttl 1s` 的公告在有效期内会被报告为 overlap，过期后（`sleep 1.4s`）
   就不再被报告；B 的 `hive claim` 照样退出 0。
3. **建议性 freeze** —— `hive mode freeze` 暂停派发：普通卡 claim 被拒绝并说明原因；
   带 `fix` 标签的卡仍可 claim；`hive mode free` 后恢复。公告和写文件永远不受影响。
4. **board 可见性** —— claim 之后 `hive board --json`（以及 `refs/hive/v1/board/<agent>`）
   里有 agent、task 和 files。
5. **merge-on-commit** —— 两个写入者改同一文件不同行并先后提交，后一次提交同时包含
   两边改动（三方合并）；`.git/hooks/pre-commit` 里含 merge-on-commit，并链式
   调用它替换掉的那个钩子。
6. **阶段链** —— code → test 的卡 `done` 之后推进到 `test`（stage 变化、卡仍
   `pending`）；tester `done` 后整卡 `done`；带 `onFail` 的阶段失败时回退到
   目标阶段，而不是把卡判死。
7. **reopen** —— `done` 卡 reopen 回 `pending` 且 attempt + 1；`--review-of` 的评审卡
   fail 时上游卡被 reopen。
8. **打包安装** —— 五个本地同级仓库分别 npm pack 后装进一个临时工程；装出来的
   `@d86e/hive` 自带四个核心 CLI 依赖，它的 `init` 只用主包自己的 node_modules
   就把空仓库接好，钩子可移植，`.hive` 脚手架完整（`PATH` 上没有全局安装）。

默认找同级 checkout，也可以显式指定二进制；只需要真实 CLI，不需要安装：

```bash
HIVE_E2E_HIVE_BIN=/path/to/hive/bin/hive.js \
HIVE_E2E_CONSENSUS_BIN=/path/to/hive-consensus/bin/hive.js \
HIVE_E2E_TASKS_BIN=/path/to/hive-tasks/bin/hive-tasks.js \
HIVE_E2E_MOC_BIN=/path/to/merge-on-commit/bin/moc.js \
npm run test:e2e
```

每个场景都在系统临时目录下自己 `git init` 一个仓库，跑完删除；测试不会写它验证的
那几个 checkout。机器上没有同级 checkout、PATH 上也没有这些 CLI 时，整套 e2e 会带着
缺失清单跳过，而不是失败——单独 clone 本仓库时 `npm test`（单元测试）就够了。

## 它拒绝成为什么

- 不做拓扑（mesh、ring、层级）：公告板已经说明谁在做什么，拓扑只是记账。
- 不做共识协议：共享状态就是 git refs，写入的原子性由 git 保证。
- 不做工具目录：工具属于宿主，不属于协调层。
- 不内置模型或向量库：经验是文本、按路径限定；先证明便宜的不够，再买贵的。
- 看板不做写操作：看得见就是功能。

## 限制

- 单机、单仓库；ref 在你 push 之前都是本地的。
- 公告只是提示：hive-consensus 不装任何闸门，只装一个只做公告的 pre-commit 钩子，而钩子可以被绕过（`--no-verify`）。
- 执行器不是调度器：它不决定"什么时候干"，只决定"这一轮怎么干"。
- 经验只有文本；检索靠路径和子串。

## 许可

MIT