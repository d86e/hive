<div align="center">

# Hive

[English](README.md) · **简体中文**

**一个在 git 里自我协调的 AI 智能体蜂群。**

蜂群的状态存在 git 内部的 refs 里：它们不出现在你的代码目录，也不会进入 `git log`，更不会被 `git add .` 顺手提交。

没有服务端，没有数据库，没有守护进程，没有 SDK。

5 个 CLI · 1 个独立看板 · 2 个 DSH 插件 · 35+ 个命令

[![npm](https://img.shields.io/npm/v/@d86e/hive?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/@d86e/hive)
[![CI](https://img.shields.io/github/actions/workflow/status/d86e/hive/ci.yml?style=for-the-badge&logo=github)](https://github.com/d86e/hive/actions)
[![hive-panel CI](https://img.shields.io/github/actions/workflow/status/d86e/hive-panel/ci.yml?style=for-the-badge&logo=github&label=hive-panel)](https://github.com/d86e/hive-panel/actions)
[![License](https://img.shields.io/badge/license-MIT-yellow?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-brightgreen?style=for-the-badge&logo=node.js)](https://nodejs.org)

</div>

---

## 小到可以忽略的足迹

没有服务端、没有数据库、没有守护进程、没有 SDK，不是口号——它们省掉的是一整类基础设施：

- **没有向量数据库，也没有记忆服务** —— 经验就是 `.hive/` 下的 markdown 文件，没有索引要服务。
- **没有消息队列，也没有调度服务** —— 任务、公告与在场就是 ref；常驻模式的 supervisor 在宿主进程里。
- **没有工作流引擎** —— 任务 DAG 本身就是数据：依赖、阶段与门禁都是任务字段，派发工作时求值。
- **没有数据库迁移与备份运维** —— ref 跟着 git 走；clone/fetch 加一条 refspec 就把状态取回。
- **没有额外账号体系** —— 仓库权限就是权限，能 push 就能参与。
- **运行时没有第三方依赖** —— 只用 Node 内置模块，`npx` 一条命令就能跑。
- **到底该敲哪条命令？** `npx -y @d86e/hive` 永远指的是本包（不用安装）；`npm i -g @d86e/hive`
  之后可以直接敲 `hive`；本地 `npm i -D @d86e/hive` 只能用 bin 名 `npx hive`——用 npx 时建议
  带上 `@d86e/hive` 这个包名，避免 npm 解析到别的同名包。

轻不只是「少了什么」，也体现在它怎么跑、你怎么用：

- **同一份工作目录跑很多智能体** —— 所有智能体用同一个 checkout；不需要给谁复制一份代码，也没有 worktree 要建、要清理。
- **存储轻** —— 状态就是 ref 里少量小对象，不是每个智能体一份快照，也没有缓存或数据库文件要打理。
- **环境轻** —— 开发、测试、CI 都是「一份 checkout + git」，不必为每个智能体起容器、服务或队列。
- **使用轻** —— 五条命令（`init` / `tasks add` / `run` / `board` / `panel`），DSH 里就是一个标签页；懂 git 的人十分钟就能上手。

这些都不存在，协调能力却仍在：靠的是「一个 git 仓库 + 几条规则」。代价也照实写：它不擅长毫秒级
实时与海量并发——见[限制](#限制)。

### 结果

**一句话：小、简单、链路短、零运维、没有黑盒、状态透明、行为可预测。** 没有黑盒，是因为每一层都在同一个 git 仓库里：任何状态一条命令可见，背后没有看不见的中间层在改东西。

- **小** —— 整个系统就是 git + Node；没有常驻中间件要装、要升级、要监控。
- **简单** —— 五条命令上手：`init` / `tasks add` / `run` / `board` / `panel`；智能体和人用同一套接口。
- **链路短** —— 出问题只跨一层：`git for-each-ref` / `git cat-file` / `.hive/events.jsonl`，不用在服务、数据库、队列之间追。
- **零运维** —— 没有数据库迁移，也没有备份任务；clone 一份仓库（ref 走一条 refspec）就恢复状态，换机器或 CI 不用重建。
- **状态透明** —— ref 就是状态，一条命令看得见；写坏了再回退一次即可。
- **行为可预测** —— 写失败时旧 ref 原样保留，不会出现半套状态。

留下的是整套协作机制：
- **写入与合并** — 写入前重叠提示、提交时三方合并
- **共享状态** — 公告板、集体记忆、经验读写
- **任务** — DAG、依赖、任意长的阶段链与角色、验收、评审回流
- **派发与治理** — 按角色并发槽、门禁、看门狗、女王的决策与复审
- **观察与携带** — 事件审计、面板可视化、随仓库同步

少的是服务、队列、数据库，以及需要单独运维的后台守护进程——常驻执行并不缺失，它跑在 DSH 宿主服务里，
宿主在跑它就一直在跑；状态也不依赖进程，全部写在 git refs 里，进程重启或崩溃后重新读一次就恢复，
正在跑的任务由租约与看门狗接管重派。没有要守护的守护进程，是因为没有一个单独的进程可以掉线。

## 跑第一个任务

在一个已经在 git 下的项目里：

```bash
npx @d86e/hive init
```

它会装好钩子、协调状态和角色契约，写入 `AGENTS.md` 区块和 Claude Code 的 guard 钩子，然后打印它接了什么。四个核心 CLI 是 `@d86e/hive` 的 dependencies，npx 会把它们和主包一起装好；`init` 解析每个核心时先看主包自带的 `node_modules`、再看 `PATH`，所以旧版本的全局命令抢不走 npx 装下的版本。如果核心还是缺失，路由器会自己修：按声明的版本跑 `npm install --no-save`；目录只读时（比如本地 `npm i -D`）退到 `~/.hive/tools` 安装，并通过 `HIVE_*_BIN` 指过去；显式覆盖指向了不存在的文件则直接报错，不会被悄悄重装。全程不需要全局安装——下面的命令假设 `hive` 在 `PATH` 上：要么写成 `npx -y @d86e/hive <command>`，要么为模式 A 的常驻用法全局安装（`npm i -g @d86e/hive`）。给蜂群一件活：

```bash
hive tasks add --title "auth 改成对象入参" --role coder --scope src/auth.ts --acceptance "npm test -- auth"
hive run --once --agent w1
```

一轮：runner 先解冲突，再领走任务、公告任务的路径、拉起智能体、在它干活时续约认领与公告、对提交的干净快照跑验收命令、记账，然后退出。

**检查结果。** `hive tasks list` 显示任务是 done；结果提交在 `hive tasks show <id> --json` 里；`git log -1` 显示智能体真正提交了什么；独立看板里同一个任务显示为 done。验收命令失败的话，任务是 `failed` 并附上命令输出——绝不会悄悄 done。

```bash
npx @d86e/hive-panel --repo .   # http://127.0.0.1:7717 —— 闭环在这里：任务已 done
# 装了 hive-panel CLI 后 `hive panel` 同样可用（npm i -g @d86e/hive-panel）
```

## Hive 给你什么

### 乐观并发，而不是互斥等待

写文件之前，`hive guard` 先把要碰的路径公告出去——`hive init` 把它装成
`.claude/settings.json` 里的 Claude Code `PreToolUse` 钩子，工具调用永远不会被拦。两人各自
提交时，`merge-on-commit` 在提交时做三方合并；机械性冲突先自动回收（import 并集 + 仓库自带
格式化器），只有仍冲突的部分才带着标记和 `Merge-Conflict` id 一起提交，由后续提交解决。没有
谁等谁，不会悄悄丢改动，并发不会因为排队下降，token 也不会花在等别人收工上。

> 验证：`hive init` 会把 `hive guard --from-stdin` 的 PreToolUse 钩子写进 `.claude/settings.json`。

### 机械性冲突自动回收

底层仍是直接三方合并，变化在兜底：原本会带着冲突标记落地的提交，现在会先对**真正冲突的
路径**自动重试一次，而不是立刻写标记。冲突块两侧只有单行 `import`、`export ... from` 或
`require` 时，用去重后的并集替换；随后用仓库自己已有的格式化器（prettier 或 eslint 配置）
规范化两侧、重试三方合并。完全回收的路径以干净结果提交并记为 `Merged-Stale`；只有仍然冲突
的片段保留标记，照旧以 `Merge-Conflict:` 提交。

限制：import 并集只处理单行语句——多行 import 留给人工；冲突块里只要还有其它代码就逐字节
原样保留；没有冲突的路径永远不会被格式化或改写。不新增任何依赖——只有仓库自己装了格式化器
才会调用；格式化器报错、崩溃或超时都 fail open（提交照常落地）。预算是单个冲突文件 5 秒、
整轮 15 秒；设 `MOC_RENORMALIZE_DISABLE=1` 可跳过重试。

### 冲突复用（git rerere）

`hive init` 会在仓库里开启 git rerere（`git config --local rerere.enabled true`，幂等；
刻意不设 `rerere.autoupdate`，避免复用解法时静默暂存文件）。rerere 记录冲突前后两侧的
指纹与最终解法，同一冲突再次出现时会自动填充——之前怎么解，现在就怎么解。它与
merge-on-commit 的机械回收互补而不是替代：rerere 重放的是人（或 agent）上一次的解法，
而 import 并集 / formatter 重规范化在冲突被记录之前就先尝试回收。

### 分层合并列车（按模块局部验收）

`moc train --onto <ref> --range <a..b>` 在临时 worktree 里重放分支，只把通过验收的部分快进
到目标分支。默认分层是 `module`：仓库是 pnpm workspace（`pnpm-workspace.yaml` + 各包的
`package.json` name）时，提交在重放前先按 workspace 包分组。

- 连续修改同一个包的提交归为一个 batch：整批先 cherry-pick，然后只跑该包的
  `pnpm --filter <pkg>... test`（`...` 后缀同时覆盖其 dependents）。整批通过才作为一个整体
  落地；整批失败则作为整体回滚，**不会拖累其它 batch**，报告会写明 batch 的包名与最后失败的
  提交。`--test "<command>"` 可覆盖每批测试命令。
- 同时改动**多个包**的提交按跨包保守处理：单独成为一个 batch，并测试所有涉及的包
  （`pnpm --filter a... --filter b... test`），绝不会被悄悄归到某一个包。
- 不属于任何 workspace 包的提交（根 README、共享配置）成为 `(root)` batch：正常重放，但测试
  明确标注 `skipped: no workspace package`——对它跑任何包测试都没有意义。
- `--layer auto` 表示"有可用 workspace 就用 module，否则 commit"；`--layer module` 在没有
  可用 workspace 时回退到 `--layer commit`，报告里会有 `note:`；`--layer commit` 保持原来的
  逐提交行为。

```bash
moc train --onto main --range main..feature                  # 默认 layer: module
moc train --onto main --range main..feature --layer commit   # 退回逐提交
# 别名：moc merge-train ...
```

汇总按 batch 计数（`merged N batches, ejected M batches, ...`），每行都带包名，因此失败只
归因到某一层，而不是整趟列车。既有限制不变：`--onto` 必须是本地分支；区间里的 merge 提交会
被跳过；测试前不会尝试安装依赖；列车只做快进，从不 push。

### 为什么暂不做语义感知合并（AST merge）

真正的 AST 合并是研究级问题：函数体级的意图无法可靠推断，而合错会静默产生语义错误——这比
冲突更危险，因为冲突至少看得见。保留注释与格式需要无损 CST 加重打印；覆盖仓库实际用到的
语言（TS、JS、JSX、Vue、Svelte、JSON）是逐语言的大工程。pre-commit 还必须保持快：对每个
暂存文件做解析和类型检查会拖慢每一次提交。引入 tree-sitter/Babel 这类解析栈也会带来依赖与
版本维护成本，而钩子刻意保持零依赖。

因此当前只回收「可证明安全」的机械冲突：单行 import/require 并集、用仓库自带 formatter
重新规范化、按模块分批验收的分层合并列车，以及作为兜底的冲突标记。钩子从不猜测意图，误合风险
接近零。

### 跨仓只读订阅

可以只读地观察另一个仓库的契约文件：`.hive/watch.json` 指定目标仓库、分支与路径；被观察文件
变更且目标 gate 为绿时，supervisor 记录 `cross_repo_change` 事件，带 `createTasks` 时再建一张
适配任务——被观察仓库永远不会被写入。

为什么重要：多仓库（前端/后端、微服务）各自自治时，一个仓库的契约变更不会自动通知下游，只能靠
人工传话，联调问题往往到集成时才暴露。订阅让 A 观察 B 的 `openapi`/`proto`，只在 B 的 gate 为
绿且契约 blob 变化时投递事件（可选建适配任务），把契约漂移在提交后立刻暴露。只读保证不越权写
对方、不破坏单仓自治，也不需要服务或消息队列——代价只是一条配置加一次 git 读取。

细节见[日常运维](#日常运维)与 [docs/OPERATIONS.md](docs/OPERATIONS.md)。

### 三种模式，同一仓库

- **女王 TUI（模式 C）：** 在仓库里直接跑 `hive` 就在终端打开女王——看板、对话和输入框；
  `hive tui` 是显式写法。它是前台进程：退出就什么都不剩。
- **DSH 里常驻（模式 A）：** `dsh-hive-runner` 常驻 supervisor 每 5 分钟巡检、按门禁顺序派发、
  按角色控制并发；`dsh-hive-panel` 把同一块看板放进 DSH 的 Hive 标签页，任务能下钻到对应
  智能体的会话。
- **宿主接管（模式 B）：** `npx @d86e/hive init` 写好宿主绑定——Claude Code 的 `/queen`、
  Codex 的 `/prompts:queen`——以及 `.claude/settings.json` 的 guard 钩子、`AGENTS.md` 区块和
  角色契约，用 `hive tasks` / `hive run` 自己驱动；不敲命令时没有任何东西在跑。

三种模式读写同一份 `.hive/` 任务树、事件日志和角色。

> 验证：`npx @d86e/hive init`，然后看 `.claude/commands/queen.md`、`.codex/prompts/queen.md`、
> `.claude/settings.json`、`AGENTS.md`、`.hive/roles/`。

### 流水线，而不是任务清单

阶段链让一个任务在 `done` 时从 code 推进到 test，`onFail` 阶段失败时回退链条而不是判死任务。
常驻模式下 supervisor 每 5 分钟巡检，把异常摘要交给女王会话；女王的处置与复审落成
`queen_intervention` / `arch_review` 事件。任务打上 `gate:group` / `gate:overall` 标签后，
supervisor 按 基础工作 → 组测试 → 总体测试 派发，全部全绿才 `releaseReady`。

> 验证：`test/e2e.test.mjs` 的 scenario 6 用真实 CLI 跑通 code → test 阶段链与 onFail 回退。

### 真 git、零 mock

`npm run test:e2e` 在一次性临时仓库里跑八个场景，用真实 git、真实 CLI 二进制和 npm pack 出来
的 tarball：重叠公告、TTL 到期、建议性冻结、看板可见性、提交时三方合并、阶段链回退、
reopen/review-of，以及只用自带 `node_modules` 的打包安装（不依赖全局安装）。全程没有 mock。

> 验证：`npm run test:e2e`（需要同级 checkout 或 `HIVE_E2E_*` 二进制路径）。

## 一句话，五个问题

| 你问 | Hive 用谁回答 |
| --- | --- |
| 还剩什么？ | **hive-tasks** —— 一棵 git 树里的任务，带依赖、优先级和验收 |
| 谁在做什么？ | **hive-consensus** —— 共享公告板加上集体记忆 |
| 有没有人丢掉改动？ | **merge-on-commit** —— 提交时三方合并，机械性冲突自动回收，真冲突带着标记提交而不是阻塞 |
| 谁来起智能体？ | **hive-runner** —— 一轮：解冲突、领任务、起进程、心跳、验收、记账、退出 |
| 现在在发生什么？ | **hive-panel** —— 同一批 ref 上的只读看板 |

**共识 = 共享状态 + 集体记忆：** 公告板说明谁在写什么，经验、角色与裁决让后来的智能体直接继承同一批事实。

## 状态放在哪

```
refs/hive/v1/tasks    一棵树：每个任务一个 blob
refs/hive/v1/lease    谁公告了要写这个路径，公告到什么时候
refs/hive/v1/board    每个智能体现在在做什么
refs/hive/v1/mode     free，或测试红时暂停派发的 freeze（只是建议）
.hive/events.jsonl    发生了什么，一行一个事件
```

`lease` 是历史遗留的 ref 名：里面存的是公告，不是排他声明。

这就是全部数据库。每次修改都是对同一个 ref 的 CAS，所以两个智能体抢同一个任务只会产生一个赢家——而且不需要协调服务。

## 保持小的取舍

| 决定 | 省掉了什么 |
| --- | --- |
| 状态放在 ref 和文件里 | 没有数据库、没有迁移、没有备份方案、没有同步 bug |
| 用 CAS 而不是协调服务 | 没有服务、没有中心协调器、没有选主 |
| 公告是知情，合并是正确性 | 漏掉一次公告也不会写坏仓库 |
| 冲突带着标记提交，而不是阻塞 | 队列从不等一个人 |
| 执行器跑完一轮就退出 | 没有守护进程、没有监督树、没有卡住的进程 |
| 主包只依赖自家 CLI | npx 一次装上主包和四个核心 CLI；没有第三方供应链 |

## 没有控制平面：智能体靠仓库协调

**没有编排器，也没有队列服务——只有一个所有智能体都能读写的 git 仓库。**

Agent 框架通常从控制面开始：一个调度服务、一个队列、一个数据库。协调因此活在仓库**旁边**，仓库变成了控制面复制来复制去的载荷。

Hive 押的是反面：**一个蜂群需要达成的共识，本来就装得进 git。** git 给了原子 CAS、内容寻址、历史和 diff。我们不需要第二个数据库——只需要不再把 git 当成"最终 diff 落地的地方"。

| | 控制面 | Hive |
| --- | --- | --- |
| 要跑的进程 | 服务 + 队列 + worker | 没有；你调用的一个 CLI |
| 状态 | 数据库 | ref 加一个 JSONL 文件 |
| 安装 | 服务、凭据、端口 | `npx @d86e/hive init` |
| 故障模式 | 控制面挂了 | git 还好；每个命令都是本地的 |
| 协调住在哪 | 仓库旁边 | 仓库里面，跟着 `git push` 走 |

## 状态存在 git refs 里

README 标题说「在 git 里自我协调」——先弄明白 ref 是什么，这句话才有意义。

**为什么这样更好。** 提交历史保持干净，代码评审只看代码。状态与代码互不干扰：重置或清理
任何一边，都不会伤到另一边。状态不会被误提交或误合并，也不会因为 `.gitignore` 漏配而混进
仓库。它仍然跟着仓库走——可以 push 同步——只是独立于代码历史。

### 三层结构

**ref（引用）** 是一个对象的别名：`.git/refs/` 下的一个小文件（或 `.git/packed-refs` 里的一行），
内容就是一个对象哈希。分支和标签都是 ref，而且 ref 可以直接指向 blob 或 tree，不必是 commit——
Hive 正是这么用的。

1. **对象** —— blob、tree、commit；内容寻址、不可变，哈希永远对应同一份字节。
2. **ref** —— 名字 → 哈希，名字可以移动，对象不动。
3. **`git update-ref`** —— 先拿锁文件，核对旧值，再把新值改名就位；这就是 Hive 每次写入依赖的
   比较并交换（CAS）。

### Hive 存了什么

Hive 用自己的命名空间 `refs/hive/v1/*`：`tasks` 是一棵 **tree**（每个任务一个 blob，文件名就是
任务 id），`board/**`、`lease/**` 与 `mode` 则是各自独立的 ref，存 JSON blob。这些状态放在 git
自己的存储里：工作区不写文件，`git log` 也不带它的提交。

### 收益

- **写入无冲突**：每次修改都是 CAS，输的一方重试即可。
- **没有中间件**：没有 SQLite、没有 Redis、也没有要起的服务——git 就是存储。
- **不污染工作区**：文件和索引永远不会被动到。
- **原生跨机传输**：ref 和分支一样走 push/fetch——一条 refspec（例如
  `git push origin 'refs/hive/*:refs/hive/*'`）就能同步，不用自建通道。
- **离线可用、可直接审计**：`for-each-ref`、`cat-file`、`bundle` 都能用。
- **失败不丢状态**：更新失败时旧 ref 原样保留，不会留下半截写入。

在一个领过任务、改过 mode 的仓库里自己看：

```bash
git for-each-ref refs/hive/v1 --format='%(refname)'
git cat-file -p refs/hive/v1/mode   # 执行过 `hive mode freeze` / `hive mode free` 之后
```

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
 跑一轮       任务与 DAG   公告、记忆      提交时三方合并       只读看板
    │          │              │                  │                  │
    └──────────┴──────┬───────┴──────────────────┴──────────────────┘
                      ▼
        Git 仓库——唯一的数据库
          refs/hive/v1/tasks   一棵任务树
          refs/hive/v1/lease   谁公告了要写这个路径，公告到什么时候
          refs/hive/v1/board   智能体的在场与心跳
          refs/hive/v1/mode    free | freeze（测试红时暂停派发，只是建议）
          .hive/events.jsonl   只追加的遥测
```

指向最底层的每一根箭头，都是一次 ref 上的 CAS 或一次日志追加：`claim` 换任务 blob 并公告任务的路径，
提交走钩子和 `merge-tree`，看板与面板只读。除此之外没有共享的东西，也就没有会漂移的东西。

`hive init` 还会维护 `AGENTS.md` 里一个带标记的区块（`<!-- hive:start -->` … `<!-- hive:end -->`），
任何智能体打开仓库就能读到协议，不需要口头交代。标记之外的内容永远不动，区块原地替换。
`hive init` 还会在角色契约旁写出项目 DSH skill（`.dsh/skills/hive-queen/SKILL.md`），女王会话可按需加载操作清单与命令示例。

## 生态与各仓库职责

5 个独立 CLI、1 个独立看板与 2 个 DSH 插件——围绕同一份共享状态的 8 个仓库：共享状态就是你在里面运行它的那个 git 仓库。所有组件要么写、要么读同一批 ref 和文件。

```
                        ┌─────────────────────────────┐
                        │        @d86e/hive           │
                        │  入口与路由                  │
                        │  init · tasks · run · plan  │
                        └──────────────┬──────────────┘
                每条命令都路由到拥有它的仓库
      ┌──────────────┬──────────────┬──────────────┬──────────────┐
      ▼              ▼              ▼              ▼              ▼
  hive-tasks   hive-consensus   hive-runner  merge-on-commit  hive-panel
  任务 DAG      共享状态         执行一轮      提交时合并        浏览器看板
      │              │              │              │              │
      └──────────────┴──────┬───────┴──────────────┴──────────────┘
                            ▼
                    git 仓库（refs/hive/v1/**、.hive/**）
                            ▲
                            │ 同一批 ref、同一批文件
          ┌─────────────────┴─────────────────┐
          ▼                                   ▼
   dsh-hive-runner                       dsh-hive-panel
   常驻 supervisor（DSH 内）              DSH GUI 里的 Hive 标签页
```

| 仓库 | 负责 |
| --- | --- |
| `@d86e/hive` | 入口与路由：`init`、`roles`，以及所有子命令——`tasks`、`run`、`plan`、`board`、`claim`、`commit`、`stats`、`panel`、`doctor`——都转发给拥有它的仓库。 |
| `hive-consensus` | 共享状态：谁在写什么的公告板、在场、建议性 mode、经验与裁决，全部在 git refs 里。 |
| `hive-tasks` | 任务 DAG：一棵 git 树里的任务，带依赖、优先级、角色、阶段链与验收命令；四个状态 pending / claimed / done / failed。 |
| `hive-runner` | 执行一轮：解冲突、认领、拉起智能体、执行期间续约认领与公告、对提交快照验收、记账、退出。 |
| `merge-on-commit` | 提交时合并：先做脏检查（冲突标记/空白/未跟踪垃圾）拦截，再对并发改动做三方合并，机械性冲突自动回收；真冲突带着标记和 `Merge-Conflict` id 提交；`moc train --layer module` 按 workspace 包逐层落分支；AST merge 刻意暂不做（[原因](https://github.com/d86e/merge-on-commit#为什么暂不做-ast-merge)）。 |
| `hive-panel` | 同一批 ref 上的独立浏览器看板：四泳道按进入状态时间排序、虚拟滚动、任务详情里是最近一次执行——只读、只在本机。 |
| `dsh-hive-runner` | DSH 里的常驻 supervisor：按仓库跑轮次、门禁顺序、按角色并发，把异常摘要投递给女王会话（没有活着的女王时进待处理列表）。 |
| `dsh-hive-panel` | DSH GUI 里的 Hive 标签页：同一块看板、女王状态、按角色并发设置、跳到智能体会话——开启可写时可操作。 |

### 流水线

一个任务穿过整个生态，每一步只有一个负责人：

```
任务 → 派发 → 公告 → 执行 → 提交合并 → 验收 → 复审 → 组测试 → 总体测试 → 发版
```

- **任务** —— `hive-tasks` 把它写进任务树（`hive tasks add`，或 `hive plan --apply`）；`add` 必须带验收命令，除非是 `--draft`，而草稿永远不会被派发。
- **派发** —— `dsh-hive-runner`（常驻）或 `hive run --once`（手动）在有角色空位时取下一个 ready 任务；门禁阶段决定此刻能不能跑基础工作、`gate:group` 或 `gate:overall`。
- **公告** —— 认领时把任务的 scope 路径与 `resource:` key 公告到 `hive-consensus` 公告板。公告永不阻塞：重叠只是信息。
- **执行** —— `hive-runner` 拉起该角色的智能体，并按 TTL 的 60% 续约认领与公告；智能体照常提交。
- **提交合并** —— `merge-on-commit` 钩子把基于旧版本的提交做三方合并，机械性冲突自动回收；只有仍冲突的部分才带着标记和冲突 id 一起提交。
- **验收** —— 验收命令跑在提交的干净快照上；失败则任务记为 `failed`，附上命令输出。
- **复审** —— 女王对每个已验收任务做架构与规范复审（`arch_review`）；reject 会 reopen 并补细粒度修复任务。
- **组测试** —— 基础工作完成后跑 `gate:group` 集成测试任务。
- **总体测试** —— 每个组门禁之后跑 `gate:overall` 任务（冒烟、端到端、回归、性能、兼容、安全、文档）。
- **发版** —— 只有所有门禁全绿（`releaseReady`）才发版；女王汇报，人来发。

## 你得到什么

| 能力 | 含义 |
| --- | --- |
| **任务** | 标题、角色、目标、范围、依赖、优先级、阶段链、验收命令、尝试次数与结果提交；`add` 必须带验收命令，除非是 `--draft`，而草稿永远不会被派发。ready 和 next 是算出来的，不存储。 |
| **会过期的路径公告** | 认领时对任务上写明的每个路径——或 `resource:...` key——发一条带过期时间的公告。`hive claim` 和 `hive guard` 永远成功；同一路径上别人的公告以 `overlaps` 返回——是信息，不是红灯。多个智能体可以同时写同一个文件，提交时由 merge-on-commit 合并。公告过期后就不再被报告。 |
| **合并安全的提交** | 并发提交在提交时三方合并，机械性冲突自动回收。真冲突带着标记和冲突 id 提交，随后作为 `conflict/<id>` 处置项交给智能体解决。 |
| **一轮执行** | 解冲突、领任务、起进程、按 TTL 的 60% 续约认领与公告、在 HEAD 快照上验收、记账、退出。 |
| **会协调的女王** | 把目标拆成细粒度任务（一个任务 = 一个可独立验收的操作，验收命令必填，默认最多 50 个、0 = 不限），**随目标演进调整任务树（edit/split/supersede/rm，在已确认目标内自主决定）**，并负责排序节流、每 5 分钟巡检、卡住处置、架构复审、按门禁编排测试与汇报。她不写代码、不 commit。 |
| **发版流水线，而不是一堆任务** | `gate:group` 与 `gate:overall` 测试任务按顺序派发：基础工作 → 模块集成测试 → 总体测试（冒烟、端到端、回归、性能、兼容、安全、文档）→ 全部全绿才允许发版。 |
| **验收，而不是自报** | 退出时没有提交 = 失败；验收跑在提交的干净快照上，不是工作区。 |
| **看板** | 智能体、任务泳道、事件尾巴——只读。 |
| **一个入口** | `hive init` 接好一切；每个子命令路由到拥有它的工具。 |

## 女王做什么

女王是蜂群的协调者：规划、随目标演进调整任务树、排序、监督、复审、治理与汇报——除了写代码，其余协调工作都由她承担。在已确认的目标内她自主决定并事后汇报；只有目标本身变了/含糊到无法判断范围、要求互相冲突、不可逆或高代价动作、同一任务处置 3 次仍无进展这四类情况找人类。

**女王绝不自己实现。** 目标只转成 Hive 任务：禁止调用 `subagent`/`subagent_fork`/`subagent_claude_code` 或任何直接执行工具，也不许用 shell/文件工具自己干活。正确序列：读看板/任务/经验 → 用 `hive_tasks action=add` / `plan` 建细粒度任务（每张都带验收）→ 返回任务列表 → 停，由 supervisor 派发。违反即生产故障：看板为空、蜂群无任务可派。

女王每轮先判断对话意图：闲聊、进度询问、目标变更、方向讨论、澄清提问、明确执行请求。闲聊/进度/提问不建任务；讨论只有在对方明确要执行时才拆任务（不确定按讨论处理）。意图判断本身不必宣告，只有判断会改变对方预期时才用一句短话说明（例如把听起来像执行的请求按讨论处理）。

女王的工具边界是硬性的：读取只用 `read`/`grep`/`glob`/`web_*`；任务与状态只用 `hive_*` 工具。禁止使用 `write`/`edit`/`apply_patch`/`bash`/`cua` 或任何修改文件/执行命令的工具；也禁止 `claim`/`done`/`fail`——认领与收尾是 worker/supervisor 的动作。实现工作一律由 supervisor 派发的 worker 完成。每个 checkpoint（队列排空 / 轮次或阶段结束 / 巡检 idle）都要主动评估目标达成度：还差就拆下一批细粒度任务（不重复已完成任务），有失败任务先处置，已达成则做架构复审 + 门禁检查并请人类确认发布——任务清空绝不静默等待。

| 职责 | 具体做什么 |
| --- | --- |
| 规划 | 读仓库、现有任务与经验；把目标拆成细粒度任务——一个任务 = 一个可独立验收的操作（单个函数、接口、页面元素、迁移或测试文件），每个都必须带可执行验收命令；约 15 分钟一个，真实依赖写进 `after`；宁可 60 个小任务也不要 6 个大任务，但不拆无意义的碎步 |
| 目标演进 | 人类的每次发言先判断是不是目标变更——新增 / 修改 / 删除 / 收窄 / 放宽——说出理解再调整任务树；绝不悄悄改目标 |
| 生命周期 | 用 `edit`（标题/scope/验收/依赖/优先级）、`split`（事务式细粒度替换）、`supersede`（停派发但不改四态）、`rm`（删除无价值任务，先写事件）保持任务树活着；评估对运行中/已认领/已完成任务的影响；每轮只规划现在能确定的任务，后续继续拆 |
| 排序 | 优先级、真实的 `after`、门禁标签；用 supervisor 的 pause/resume 与每角色并发上限节流 |
| 监督 | 默认每 5 分钟巡检：读看板、supervisor 状态、最近 run 记录与事件尾部；心跳告警、硬超时、被中止的 worker、反复的轮次失败（会自动暂停仓库）、缺失的架构复审和环境错误都要动手处理，而不是只报告 |
| 处置 | 读 `.hive/runs/<id>.json` 与事件后按序处置：reopen 并把指导写进 reason（下一次智能体提示词顶部会带上）→ 拆分 → 改角色/重建 → pause（环境）→ 删除 → 升级；每个动作落 `queen_intervention { task, action, reason }` 事件，删除事件带被删任务摘要，同一个任务处置超过 3 次升级为需要人类决策的红旗 |
| 复审 | 验收后按模块边界、依赖方向、命名、重复实现、错误处理、文档/ADR、测试覆盖复审，落 `arch_review { task, verdict, findings }`；reject 则 reopen 原任务并补细粒度修复任务 |
| 治理 | 用 ADR（`docs/adr/NNNN-title.md`）定架构；把命名、提交格式、验收模板、测试、评审合并、失败重试规范写进仓库文件（`AGENTS.md`、`CONTRIBUTING.md`、`docs/CONVENTIONS.md`、`.hive/roles/*.md`）；规范变更留痕；同一类问题第 3 次升级为规则 |
| 汇报 | 简短状态（已完成 / 运行中 / 阻塞）；目标/生命周期变更要说清**改了什么、为什么、影响了哪些任务**；需要决策时（仅四类）给出选项与推荐 |

完整职责矩阵、门禁定义，以及 `docs/CONVENTIONS.md`、`docs/adr/README.md` 的推荐骨架见
[docs/QUEEN.md](docs/QUEEN.md)。`hive init` 会把生效契约写到 `.hive/roles/queen.md`（中文参考
`.hive/roles/queen.zh-CN.md`），把操作清单写到 `.dsh/skills/hive-queen/SKILL.md`，女王会话
可按需加载。

触发是机械的：DSH 的 Hive runner 把监督事件合并成一条摘要注入女王会话；没有活着的女王会话时
摘要留在待处理列表。健康蜂群不会收到任何消息。

## 模式 A —— 装进 DSH：常驻蜂群 + 面板

前置：Node ≥ 22.19，DSH 桌面版以服务方式常驻（或使用 CLI 管理的 DSH profile）。

1. **装五个 CLI。** `@d86e/hive` 是入口（`init`、`roles` 和所有子命令），`hive-consensus` 管公告板、共享经验与裁决，`hive-tasks` 管任务，`hive-runner` 跑一轮，`merge-on-commit` 在提交时做三方合并：
```bash
npm i -g @d86e/hive hive-consensus hive-tasks hive-runner merge-on-commit
```

2. **初始化仓库。** 依次执行 consensus、tasks、moc 的初始化，然后写入 `.hive/roles.yaml`（含 queen / coder / tester / worker 四个内置角色）、角色契约、钩子和 `AGENTS.md` 区块：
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

5. **用起来。** 打开该仓库的会话 → **Hive / 蜂群** 标签 → 自动进入女王模式，或点「让女王接管」 → 在输入框说目标 → 女王拆任务 → 智能体自动接任务 → 面板看进度；每个角色的并发在面板里改（默认 5，0 表示暂停该角色）。仓库跟着会话走，没初始化的仓库可以在标签页里初始化，女王模式按会话算（`/queen off` 退出），面板命令走会话的 sandbox。只有 DSH 进程在跑，蜂群才会继续执行——关掉就停，已认领的任务在认领过期后回到看板。

**最小 5 分钟清单：** 装 CLI → `hive init` → 退出桌面版后 `dsh plugin --profile desktop add dsh-hive-panel dsh-hive-runner` → 配 `repos`（可选 `bins`）→ 重启 DSH → 打开 Hive 标签说一个目标。

## 模式 B —— 和 Claude Code / Codex 配合：让它当执行者

`hive init` 还会把 Claude Code 接进公告板，并写好 Codex 的接管提示词
（`.codex/prompts/queen.md`，用 `/prompts:queen` 调用）。

1. **`.claude/settings.json` 里的 PreToolUse 钩子。** 每次 `Write`/`Edit`/`MultiEdit` 之前，Claude Code 都会跑 `hive guard`；它公告这次要碰的路径，永远不阻塞工具调用。路径也被别人公告时，钩子打印一条 overlap 提示，模型照常干活——是信息，不是闸。
2. **pre-commit 钩子只做公告，链在 merge-on-commit 前面。** hive 把 staged 路径公告到看板（一行输出，永远 exit 0），然后 merge-on-commit 把基于旧版本的改动三方合并进本次提交（机械性 import/格式化冲突会先自动回收），而不是静默覆盖别人的修改。**不要用 `--no-verify` 绕过**：那会把两个钩子都跳掉。

两种用法：

- **（a）你自己在 Claude Code 里干活。** 钩子会在你碰每个路径时替你公告；别人也在写时，你只看到一条 overlap 提示，继续干活。先给钩子一个稳定身份：`export HIVE_AGENT=you`。
- **（b）让 Claude Code 当执行器。** 把任务排进队列，用一轮执行驱动：
```bash
hive tasks add --title "add token refresh" --role coder --scope src/auth.ts --acceptance "npm test -- auth"
hive run --once --agent w1 --adapter claude
```
`--adapter claude` 让 `claude -p` 当执行器（角色在 `.hive/roles.yaml` 里写了 `adapter` 时以角色为准），需要 `claude` CLI 在 PATH 上。

**和模式 A 的差别：** 没有常驻 supervisor，也没有面板；靠 `hive tasks ready/claim/done` 和 `hive run` 推进，你不敲命令时不会有东西自己动。

**最小 5 分钟清单：** `hive init` → 检查 `.claude/settings.json` → `export HIVE_AGENT=you` → 加一个任务 → `hive tasks ready` → `hive run --once --adapter claude`。

## 模式 C —— 女王 TUI

在终端里直接跑 `hive` 就为当前仓库打开女王界面；`hive tui` 是显式写法。它不需要 DSH
会话，也不需要常驻 supervisor：进程自己渲染界面、跑内嵌的派发循环，退出即结束。

> 验证：`hive tui --demo --once` 不调用 adapter，直接打印一帧。

从上到下依次是：状态行、四列泳道看板、女王对话、事件尾部、提示规则行和输入框。状态行对齐
DSH 面板——仓库、监视器状态、任务总数、最久待办，然后是执行器和异常数；窗口窄时整段丢弃，
不会截出半个词。看板沿用面板冻结的列顺序（`待办` · `进行中` · `已完成` · `失败`），
卡片只显示任务名，占窗口约 2/5（最少 5–7 行，最多 20 行）。`/board` 切换全屏看板。
**思考块默认折叠**，在空输入框按 enter 或 `/think` 展开。

### 按键与命令

所有可打印字符都输入到提示框——没有裸字母快捷键。

| 按键 | 动作 |
| --- | --- |
| 可打印字符 | 插入到光标处（CJK 与 emoji 按整字符移动） |
| tab | 循环焦点：对话 → 看板 → 事件 |
| enter | 发送提示；输入框为空时展开/折叠思考块 |
| ↑ / ↓ | 输入框为空时滚动对话；否则浏览输入历史 |
| PageUp / PageDown | 一次滚动十行 |
| ← / → | 移动光标 |
| ctrl-c | 退出（SIGINT/SIGTERM/SIGHUP 同样清理退出） |
| 粘贴 | 插入首行；粘贴内容包含换行时直接发送该行 |

| 斜杠命令 | 动作 |
| --- | --- |
| `/help` | 按键与命令帮助，一条命令一行 |
| `/board` | 切换全屏看板（`esc` 退出） |
| `/events` | 展开或收起事件面板 |
| `/collapse` | 折叠或展开对话 |
| `/think` | 展开或折叠思考块 |
| `/adapter <claude\|codex\|dsh> <path>` | 校验可执行文件并写入 `.hive/adapters.json` |
| `/quit` | 退出 TUI |

输入 `/` 会弹出带边框的命令面板：↑↓ 选择，enter 执行当前项，esc 关闭。说明过长时按整词
丢弃，边框不会被撑破。面板里是日常操作：

| 命令 | 作用 |
|---|---|
| `/task` | 打开任务子会话（选择器按 待办 → 进行中 → 已完成 → 失败 分组） |
| `/add <标题> \| <验收命令>` | 新建任务 |
| `/claim`、`/done`、`/fail`、`/retry`、`/rm` | 从列表里选一张卡（↑↓、enter）；`/fail` 选完再输入原因 |
| `/limit <角色> <数量>` | 写入 `.hive/limits.json` 的角色上限 |
| `/pause [原因]`、`/resume` | 暂停/恢复派发（与监视器共用同一个标记） |
| `/archive` | 归档已完成任务 |
| `/doctor`、`/watch ...` | 健康检查、跨仓库监听 |

任务子会话一眼可辨：状态行最左边是 `子会话：<任务名>`，看板和女王分隔线消失，`esc`
立即回到女王。在那里输入的内容只发给这张卡——有在线 worker 就走
`hive intervene --action guide`，否则带指令重开、下一轮执行。

界面按「错误不致命」设计：渲染失败退回一帧纯文本；按键、命令、监视器出错都变成聊天里的一行，
不会退出，也不会画到一半。

### 会话连续性

女王不是一次性调用，而是一个持续会话：第一轮用 `--session-id` 认领 claude 会话 id，之后
每轮 `--resume`；dsh 从 `headless --json` 里拿到 `sessionId`，用 `--session-id` 续聊；
codex 用 `exec resume`。id 存在 `.hive/queen/session.json`，会话失效时自动换新，不会卡住。

worker 的每张卡也保留一个会话，存在 `.hive/runs/sessions/<card>.json`：重试或被重新打开的
卡会接着上一次的上下文继续，而不是从零开始。

回复与思考持久化在 `.hive/queen/chat.jsonl`。

### Adapter 探测

探测顺序是 **claude → codex → dsh**；对每个 adapter 先看 `.hive/adapters.json` 里保存的路径，
再看 `HIVE_CLAUDE_BIN` / `HIVE_CODEX_BIN` / `HIVE_DSH_BIN` 覆盖，最后看 `PATH`。
`/adapter <name> <path>` 写入仓库级路径（必须是可执行文件）。只写名字（如 `/adapter codex`）表示直接选用该执行器：TUI 自己找路径并把选择存成 `.hive/adapters.json` 里的 `preferred`，以后即使 claude 也装着也优先用 codex。`hive --adapter codex` 直接以 codex 启动女王；`/adapter` 不带参数会弹出本机已安装执行器的选择列表。进入全屏 UI 之前，TUI 会查 `.hive/adapters.json`、`HIVE_*_BIN`、`PATH`、`~/.local/bin`、npm `-g`/bun/pnpm/homebrew 前缀；都没有就给出 **claude / codex / dsh** 的安装选项，或让你填已有二进制路径——没有执行器不会进女王界面。
`npm install -g @anthropic-ai/claude-code`、`@openai/codex` 或 `@deepseek-ai/dsh`。

女王每条消息调用一次 adapter：`claude -p <prompt> --allowedTools Bash(hive:*)`（女王只能通过
hive CLI 行动）、`codex exec [--model M] <prompt>` 或 `dsh headless <prompt>`。stdout 是回复，
stderr 存为思考。没有 adapter 时看板与命令照常可用，TUI 会提示如何设置或安装。

## 无头服务

hive 内部没有守护进程，也从不自己 daemonize。无头派发是一个**前台循环**，由操作系统的服务
管理器持有：

```bash
hive supervise run [--once|--watch] [--interval 15s] [--adapter claude|codex|dsh] [--json]
```

它一次只跑一轮 `hive-runner supervise --once`，轮与轮之间休眠；`--once` 只跑一轮，`--watch`
循环，SIGTERM 在当前轮结束后停止，不会留下孤儿 worker。`hive service` 把这个循环变成用户级服务：

```bash
hive service install [--platform systemd|launchd] [--name N] [--dry-run]
hive service status  [--platform systemd|launchd] [--name N]
hive service uninstall [--platform systemd|launchd] [--name N]
```

`install` 用 `templates/service/` 里的模板渲染单元（渲染器是 `src/service.js`），在
`.hive/service/<name>.service`（systemd）或 `.hive/service/<name>.plist`（launchd）留一份参考
副本，写入用户 unit，设为开机启用并立即启动——systemd `--user`
（`~/.config/systemd/user/hive-<name>.service`）或 launchd
（`~/Library/LaunchAgents/com.hive.<name>.plist`）——不需要 sudo。`--dry-run` 只打印计划、
不安装。默认名字取仓库目录名并转成文件安全的形式。

> 验证：`hive service install --dry-run` 只打印安装计划，不碰服务管理器。

unit 执行 `node <hive> supervise run --watch`，`WorkingDirectory` 指向仓库，失败自动重启
（systemd `Restart=on-failure` / launchd `KeepAlive`）；输出进 journal（systemd）或
`.hive/logs/<name>.out.log`、`.hive/logs/<name>.err.log`（launchd）。`hive init --service`
先做正常 init，再安装该 unit。

## 无痕运行：在别人的仓库里使用 Hive

`hive init --stealth` 在一个不属于你的仓库里提供完整本地能力，上游零污染。模式 A（DSH 内常驻
蜂群）和模式 B（Claude Code）都能用：

- **只写 `.git/info/exclude`。** 绝不创建、修改或追加 `.gitignore`——上游忽略规则逐字节
  不变——`git status` 保持干净；`.hive/`、`.claude/settings.local.json` 和本地 `AGENTS.md`
  都列在这个本地文件里；
- **已跟踪文件一律不改。** 已跟踪的 `AGENTS.md` 或 `.claude/settings.json` 会被跳过并列入
  `skipped`；不创建、不改写任何已跟踪文件；
- guard 钩子写 `.claude/settings.local.json`；git hooks 仍写 `.git/hooks`；
- roles、女王技能与经验都落在 `.hive/`（技能是 `.hive/skills/hive-queen/SKILL.md`）；
- 输出会打印 `excluded` 和 `skipped` 清单。

在非 git 目录里运行 `--stealth` 会以 exit 1 报错，因为没有 `.git/info/exclude` 可写。

## 分布式能力：突破单机瓶颈

分布式通过 SSH 把 worker 放到其他机器上：模式 A（DSH 内常驻蜂群）和模式 B（Claude Code）都
可以作为 worker 运行。当前实现是中心星型模式，联邦模式是未来方向。

### 单机的真实上限

一个 checkout 跑在一台机器上，有真实的瓶颈——具体落点取决于机器和项目，所以这里列的是
瓶颈种类，不是 benchmark 数字：

1. **CPU 和内存** —— 并行 worker 抢同一批核心和内存。
2. **活跃会话数** —— 每个智能体会话都占内存和模型上下文，单机能同时跑多少有实际上限。
3. **token 成本** —— 上下文越长，每个任务越贵；同时跑很多智能体会成倍放大成本。
4. **同一个工作目录** —— 多个智能体改同一个 checkout：写冲突、guard 公告、merge-on-commit
   的合并压力，以及 git 的 `index.lock` 与 ref CAS 让写入串行。
5. **测试** —— 同机并行测试抢端口、数据库和 CPU，结果变得不稳定、超时变多。
6. **依赖** —— 每个 checkout 一份 `node_modules` 和 pnpm store：安装/升级是串行的，需要不同
   版本的任务会互相打架。
7. **记录持续增长** —— `.hive/events.jsonl` 与运行记录不断变大，读取有放大效应。

### 中心星型模式（hub-and-spoke）

中心星型模式（hub-and-spoke）是「hub + worker」拓扑：只用 SSH 和 git refs 传输，没有服务端、没有守护进程，也
**没有心跳 ref**——节点通过租约被看见：

```bash
hive sync init --role hub    --remote git@host:/srv/hive/panel.git --name m1
hive sync init --role worker --remote git@host:/srv/hive/panel.git --name m2
hive sync once                    # 拉取远端 hive refs，把本地 refs 用 CAS 推上去
hive sync loop --interval 30      # 可选的前台循环；Ctrl-C 停止（不是守护进程）
hive nodes list [--json]          # 从 lease + board 推导节点
```

- hub 是任务定义的唯一写者（`refs/hive/v1/tasks`、`mode`）。worker 拉取它们，并推送
  `lease`、`board`、`runs/*` refs。
- 每次推送都是针对刚拉取的远端值的 `--force-with-lease` CAS；被拒绝时 exit 2，并提示用
  `hive sync once` 重新读取。
- `hive nodes list` 从 `refs/hive/v1/lease`（及 `board`）推导节点：**节点在持有未过期
  租约时才算 online**。当前任务、最后活动和运行数来自 lease/board/task refs。没有任何后台
  进程需要常驻。
- 配置按仓库放在 `.hive/sync.json`；同名节点仍在线时拒绝重复的 name。远端不可达会给出明确错误。

**逐条缓解：** checkout 与 `node_modules` 各机一份，第 4、6 条的 `index.lock`/ref 串行与依赖
版本冲突留在本机；CPU、内存与测试（第 1、2、5 条）分散到各自的核心、端口和数据库；hub 是任务
定义的唯一写者，任务树不是多写者；租约过期后 hub 会回收死掉或失联 worker 留下的认领。运行记录
（第 7 条）只在各节点增长，没有任何东西会自动清理。

**中心星型模式不解决什么：**

- **同步延迟** —— 协调的新鲜度取决于上一次 `hive sync once` 或 loop 间隔，不是实时。
- **hub 是单点** —— 连不上 hub 时，worker 跑完当前任务就空闲，不会认领新任务。
- **worker 的 token 成本按节点独立** —— 每个节点可以独立配置模型、provider、key 与上下文
  窗口，worker 的 token 成本与上下文彼此独立。只有 hub 上的女王仍受她所用模型的上下文与预算
  限制；只有你自己集中管理 key/配额时才会产生共享成本。
- **记录仍会增长** —— 每个节点的事件与运行文件继续累积。

### 联邦模式（federated，未来）

联邦模式（federated queens）只是远期方向：每个节点都会跑一个女王，节点之间发现彼此，智能体在
认领前先公告。它需要多写者任务树（CRDT 或选主）、跨节点依赖和节点发现协议，严格来说比中心星型
模式更重。完整设计（包括为何暂不实现）见 [docs/DISTRIBUTED.md](docs/DISTRIBUTED.md)。

## 命令

| 命令 | 去向 |
| --- | --- |
| `hive` / `hive tui [--demo] [--once]` | 当前仓库的女王 TUI（模式 C） |
| `hive init [--force] [--stealth] [--service]` | 三个 init、`.hive/roles.yaml`（四个内置角色）、角色契约；`--force` 刷新内置契约并补齐缺失的内置角色；`--stealth` 无痕本地安装，不污染上游；`--service` 额外把无头 supervisor 装成用户服务 |
| `hive roles <list\|add\|rm>` | `.hive/roles.yaml` 里的角色——列出、新增或更新、删除 |
| `hive sync <init\|once\|loop>` | 通过 SSH 与 hub 做分布式 ref 同步（中心星型模式） |
| `hive nodes list [--json]` | 从未过期租约与看板推导节点 |
| `hive watch <list\|add\|rm>` | `.hive/watch.json` 里的跨仓只读订阅；`add --name --repo --ref --paths [--create-tasks]`（格式见 [docs/OPERATIONS.md](docs/OPERATIONS.md)） |
| `hive tasks <cmd>` | add、edit、split、supersede、list、show、ready、next、claim、renew、plan、done、fail、retry、reopen、unstick、rm、stats |
| `hive intervene --action A --card\|--task ID --reason R` | 针对任务记录女王处置（见下） |
| `hive review --task ID --verdict pass\|fail` | 架构复审写入 `.hive/events.jsonl` |
| `hive anomalies <list\|ack>` | `.hive/anomalies.jsonl` 里的待处理异常摘要 |
| `hive supervise <status\|pause\|resume\|run>` | supervisor 状态、暂停标记或无头前台循环 |
| `hive service <install\|uninstall\|status>` | 无头 supervisor 的用户级 systemd/launchd unit |
| `hive mcp` | 通过 stdio 提供女王工具面（见下） |
| `hive gc --archive [--before ISO] [--keep-events-mb N]` / `hive gc --list` | 归档或清理本地状态（hive-tasks） |
| `hive run <cmd>` | 一轮；`--concurrency`、`--budget`、`--shadow`、`--timeout` |
| `hive plan --goal ... [--max-cards 50] [--apply]` | 女王写细粒度 plan.json（默认 50 个任务，`0` = 不限）；`--apply` 才创建任务 |
| `hive board / mode / claim / guard / release / renew / verdict / recall` | 协调 |
| `hive lesson <add\|list\|record\|stale> ...` | 记录或整理共享经验；用 `hive recall` 读回 |
| `<repo>/.hive/watch.json` | 由 `dsh-hive-runner` 读取的跨仓只读订阅；格式见 [docs/OPERATIONS.md](docs/OPERATIONS.md) |
| `hive commit ...` | merge-on-commit |
| `moc train --onto <ref> --range <a..b> [--layer module\|commit\|auto]` | 合并列车（默认按 pnpm workspace 包逐层落地；别名：`merge-train`） |
| `hive stats [--since 24h]` | 任务与执行的聚合 |
| `hive panel [--port 7717]` | 只读看板 |
| `hive doctor` | git、HEAD、二进制、task ref、角色、钩子 |

### 女王动词与 MCP

- **`hive tasks unstick [--agent A] [--json]`** —— 路由到 hive-tasks：重开 TTL 已过期的认领
  （运行进程死掉却没释放认领时的恢复手段）。
- **`hive intervene --action A --card ID --reason R [--cards JSON]`** —— 与宿主无关的女王处置面。
  `reopen`、`retry`、`supersede`、`remove`、`fail`、`split`、`reassign`、`rebuild` 走
  hive-tasks；`split` 至少需要两个 `--cards`，其余动作一个；`reassign`/`rebuild` 先按
  `--cards` 建任务，再重开或删除原任务。`pause` / `resume` 写入或删除
  `.hive/supervise/paused.json`（reason 可选）。`escalate` 追加到
  `.hive/supervise/escalations.jsonl`。`guide` 追加 `queen_intervention` 事件并带 reason
  重开任务，reason 会出现在下一次 worker 提示词顶部。`abort` 只记事件：CLI 无法通知正在运行的
  宿主 worker 会话，需要到宿主里停止它。
- **`hive review --task ID --verdict pass|fail [--summary S] [--findings "a;b;c"]`** —— 向
  `.hive/events.jsonl` 追加 `arch_review` 事件。任务必须存在；`fail` 至少要有一条 finding。
- **`hive anomalies list|ack [--json] [--all] [--ids a,b]`** —— 读
  `.hive/anomalies.jsonl`（同 id 以最新记录为准）；`ack` 追加一条 `delivered` 记录，不改写历史。
- **`hive supervise status|pause|resume [--json] [--reason R]`** —— 从 `.hive/supervise/`、
  任务计数和待处理异常数合成状态。

`hive mcp` 是无依赖的 stdio 服务器：每行一条 JSON-RPC 2.0 消息，支持 `initialize` /
`notifications/initialized` / `ping` / `tools/list` / `tools/call`，stdout 只输出回复。
它暴露 **20 个工具**：`board`、`status`、九个 `tasks_*` 动词（list、show、add、edit、split、
supersede、reopen、retry、rm）、`intervene`、`intervene_abort`、`intervene_guide`、
`review`、`anomalies_list`、`anomalies_ack`、`supervise_status`、`supervise_pause` 和
`supervise_resume`。`hive init` 会把这条配置合并进 `.mcp.json`：

```json
{ "mcpServers": { "hive": { "command": "npx", "args": ["-y", "@d86e/hive", "mcp"] } } }
```

## 角色

`.hive/roles.yaml` 是这个 umbrella 唯一拥有的文件，把角色映射到 runner 使用的设置：

```yaml
queen:
  prompt: .hive/roles/queen.md
coder:
  adapter: dsh          # 可选；runner 默认 dsh
  model: deepseek-pro   # 可选
  prompt: .hive/roles/coder.md
```

`adapter` 是编码宿主（`dsh`、`claude`、`codex`；runner 默认 `dsh`），`model` 传给适配器，`prompt` 是契约文件，从仓库根解析，注入到任务提示的开头。也接受行内映射（`queen: { model: deepseek-pro }`）。

女王契约不是占位符：`hive init` 会从 `templates/roles/queen.md` / `templates/roles/queen.zh-CN.md` 写出 `.hive/roles/queen.md`（英文）与 `.hive/roles/queen.zh-CN.md`（中文参考），覆盖完整职责矩阵——规划、排序、监督、失败处置、冲突处理、质量门、架构复审、测试门禁编排、规范治理、知识管理与汇报——以及硬边界（不写代码、不 commit、不领任务）。

内置角色是 `queen`、`coder`、`tester` 和 `worker`（通用执行者）。`hive init` 会写出它们，
但保留已存在的内置契约；`hive init --force` 会从模板刷新内置契约（含 `queen.zh-CN.md` 中文参考），
并把 `.hive/roles.yaml` 里缺失的内置角色补上，让老仓库跟上契约修正。自定义角色文件和用户改过的
roles.yaml 条目永远不会被重写。`hive roles rm` 拒绝删除内置角色：请新增角色或改名。

| 命令 | 做什么 |
| --- | --- |
| `hive roles list [--json]` | 名字、adapter、model、契约文件是否存在，以及是否为内置角色 |
| `hive roles add <name> [--adapter dsh] [--model M] [--prompt PATH] [--description TEXT] [--force]` | 新建角色和 `.hive/roles/<name>.md`；`--force` 更新已有角色并重写契约 |
| `hive roles rm <name> [--keep-file]` | 从 yaml 删除角色；内置角色会被拒绝；契约文件保留，`--keep-file` 静默提示 |

`add` 校验名字（`^[a-z][a-z0-9-]{1,31}$`），`--force` 下逐字节幂等。`--description TEXT` 把一行描述写进生成文件的 `## Contract` 小节：换行折叠成空格、去掉首尾空白，超过 2000 字符会被拒绝；`--force` 也会写入新描述。文件由一个面向行的子集解析器读写——没有 YAML 依赖——所以未被改动的行的注释、缩进和引号都会保留。

## 怎样算生效

`npm run test:e2e` 是验收闸门：八个场景，真实 git + 真实 CLI 二进制，在一次性临时仓库里跑（不 mock），
一个场景一个临时目录。八条全过才算 Hive 可用：

1. **重叠公告** —— A 跑 `hive claim src/a.ts` 退出 0；B 认领同一路径也退出 0，并把 A 报成
   overlap；第三个智能体的 `hive guard` 会把 B 报成 overlap；公告期间提交照常落地——没有任何一方被拒绝。
2. **TTL 到期** —— `--ttl 1s` 的公告在有效期内会被报告为 overlap，过期后（`sleep 1.4s`）
   就不再被报告；B 的 `hive claim` 照样退出 0。
3. **建议性 freeze** —— `hive mode freeze` 暂停派发：普通任务 claim 被拒绝并说明原因；
   带 `fix` 标签的任务仍可 claim；`hive mode free` 后恢复。公告和写文件永远不受影响。
4. **board 可见性** —— claim 之后 `hive board --json`（以及 `refs/hive/v1/board/<agent>`）
   里有 agent、task 和 files。
5. **merge-on-commit** —— 两个写入者改同一文件不同行并先后提交，后一次提交同时包含
   两边改动（三方合并）；`.git/hooks/pre-commit` 里含 merge-on-commit，并链式
   调用它替换掉的那个钩子。
6. **阶段链** —— code → test 的任务 `done` 之后推进到 `test`（stage 变化、任务仍
   `pending`）；tester `done` 后整任务 `done`；带 `onFail` 的阶段失败时回退到
   目标阶段，而不是把任务判死。
7. **reopen** —— `done` 任务 reopen 回 `pending` 且 attempt + 1；`--review-of` 的评审任务
   fail 时上游任务被 reopen。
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

## 日常运维

- **经验衰减** —— `hive recall` 计一次读取并按 `wins - losses` 排序；`hive lesson record`
  给任务用过的经验打分，`hive lesson stale` 只读列出已衰减的建议——不会删除任何内容。
- **归档与事件轮转** —— `hive gc --archive --before <ISO>` 把已终结且无人引用的任务归档进
  一次性批次 ref，删除它们的 run ref、打包 ref，并裁剪 `.hive/events.jsonl`（默认保留最新
  4 MiB）；有任务被 claimed 时拒绝。
- **跨仓只读订阅** —— `.hive/watch.json` 让 DSH supervisor 观察另一个仓库的分支；被观察的变更
  在 gate 变绿后落地时，记录 `cross_repo_change` 事件或创建适配任务；被观察仓库永远不会被写入。
- **任务范围强制** —— 导出 `HIVE_TASK_ID` + `HIVE_TASK_SCOPE` 时（runner 会为 worker 导出），
  pre-commit 钩子拒绝任务范围外的 staged 路径（exit 1）；`.hive/` 与 `HIVE_SCOPE_ALLOW` 放行，
  声明缺失/损坏/被禁用时 fail open。

`hive gc --list`、`hive lesson record|stale`、scope 强制与 watch 格式见
[docs/OPERATIONS.md](docs/OPERATIONS.md)；面板在设置里提供归档动作。

## Token 纪律

agent 每一轮都会重发不断增长的历史，prompt token 随会话长度近似平方增长；工具输出与重复注入
还会叠加。八条纪律压住曲线：一个任务一个 worker（done = stop）、先定位再读、只输出补丁/结论/
命令、经验按 scope 取 top-3、公告增量、稳定 prompt 前缀、到阈值压缩、按复杂度选强度。
DeepSeek 运行时暴露 `off`/`low`/`high`/`max`；Hive 的任务词表多出 `none`（读作 `off`）和
`medium`（读作 `high`）。

模型与 effort 提示受能力门控：只有宿主「子智能体可选择自己的模型」开关打开、且值在其授权列表里
才生效。否则——开关关闭、未授权或级别不支持——worker 继承父级，run record 记能力缺口，任务绝不
失败；派发后还会核对子会话实际的 model/effort，不一致记为同一类缺口。子代理默认继承父级；
父级开思考时，子代理仍可设成 `off`/`low`。女王只用
`hive_set_model(provider, model, reasoningEffort)` 调自己，下一步生效，工具不可用时如实说明。

女王会自动为你做这些，无需你要求：把目标拆成小任务（每个任务只带自己的上下文，失败只重跑
这一张）、把 scope 写准（worker 少读无关文件、少抢文件，冲突和重试更少）、要求 worker 定点读取
（只有相关片段进入上下文）、把长工作切成多个任务（会话短，历史不会按平方膨胀，完成即结束）、按
复杂度设置 `effort`（机械工作不思考，只有架构才用 `max`，简单改动不付高思考成本）。你只给目标
和验收——指定任务或 scope 可以，但不是要求。细节见
[docs/OPERATIONS.md](docs/OPERATIONS.md)。

## 刻意不做的事

- 不做拓扑（mesh、ring、层级）：公告板已经说明谁在做什么，拓扑只是记账。
- 不做共识协议：共享状态就是 git refs，写入的原子性由 git 保证。
- 不做工具目录：工具属于宿主，不属于协调层。
- 不内置模型或向量库：经验是文本、按路径限定；先证明便宜的不够，再买贵的。
- 看板不做写操作：看得见就是功能。

## 限制

- 每个蜂群一个仓库：中心星型模式（hub-and-spoke）通过 SSH 加远端 worker，但任务树仍是单写者（hub）；ref 在你 push 之前都是本地的。
- 分布式同步只实现中心星型模式：远端认领 CAS/重试、运行结果同步，以及联邦模式（federated，多写者任务树、节点发现）都只是文档里的下一阶段；在线状态由租约推导，没有心跳服务。
- 公告只是提示：hive-consensus 不装任何闸门，只装一个只做公告的 pre-commit 钩子，而钩子可以被绕过（`--no-verify`）。
- 执行器不是调度器：它不决定"什么时候干"，只决定"这一轮怎么干"。
- 经验只有文本；检索靠路径和子串。
- 不适合毫秒级实时或超高并发：每一步都是 git ref 加一个本地进程。

## 许可

MIT
