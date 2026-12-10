# Hive

[中文](README.zh-CN.md) · [English](README.md)

[![npm](https://img.shields.io/npm/v/@d86e/hive)](https://www.npmjs.com/package/@d86e/hive)
[![CI](https://github.com/d86e/hive/actions/workflows/ci.yml/badge.svg)](https://github.com/d86e/hive/actions/workflows/ci.yml)
[![dsh-plugin](https://img.shields.io/badge/dsh--plugin-4D6BFE)](https://github.com/topics/dsh-plugin)

**多个智能体在同一个仓库里协作，状态就是 git。**

Hive 用一条命令把 Claude Code、Codex 和 DeepSeek Harness 接成一支蜂群。"轻"不是口号，来自三个
取舍：

- **状态存 git ref，不存服务。** 任务、租约、裁决、事件都是 ref：clone/fetch 就带走，跑
  `hive` 不需要数据库、队列、向量库或记忆服务——没有要部署、备份、迁移的东西。
- **不加新的运行时，只调度你已有的 CLI。** 执行器仍是 claude / codex / dsh：Hive 负责写任务、
  派发、判定验收、合并提交；没有自己的 agent runtime，也没有常驻控制平面。
- **并发靠 git，不靠锁。** 认领是带 TTL 的租约，冲突交给 git、按机械规则回收；任务只有四个
  状态，DAG 是普通字段，派发时现场求值。

所以运行时依赖只有 Node 内置模块：`npx -y @d86e/hive`、clone、跑，三步之内开始干活。

## 为什么用 Hive

大多数多智能体方案会卡在下面某一堵墙上。Hive 的设计目标就是绕过它们，而且不要你额外养一套
平台。

| 别人卡在哪 | 你得到什么优势 |
|---|---|
| **一个 agent 一次一件事。** 吞吐被单个上下文窗口锁死，窗口还会越用越满。 | **真正的并行。** 多个任务同时跑：女王规划，循环把每个就绪任务派出去，任务可以切得足够小。 |
| **要运维一套平台。** 数据库、队列、向量库、事件总线、要一直活着的服务。 | **零运维。** 状态就是 git ref；运行时只有 Node 内置模块和你已有的 CLI。没有要部署、备份、迁移的东西。 |
| **多个 agent 在同一个仓库里互踩。** 加锁、worktree、给每个 agent 复制一份、合并到崩。 | **同一个 checkout + 租约。** 认领是带 TTL 的租约，乐观干活，冲突按机械规则回收，而不是把所有人堵住。 |
| **自己给自己打分。** agent 说"做完了"就往下走。 | **算数的验收。** 任务只有在验收命令通过时才算完成；group/overall 门禁决定什么时候允许发版。 |
| **过程不透明。** 说不清谁做了什么、为什么。 | **默认可审计。** 任务、租约、裁决、事件都是 ref；`hive events`、`git log` 和任务对应的 commit 能还原全过程。 |
| **模型锁定。** 工作流只能在某一家 agent 上跑。 | **执行器自由。** claude、codex 或 dsh；装进 DSH 常驻、在 Claude Code/Codex 里接管、或在终端独立跑。 |
| **会失忆的对话。** 每一轮都重新推导计划。 | **有连续性的女王。** 每个 adapter 一个持续会话（每个任务也各有一个），计划和上次尝试都留得住。 |

落到日常就是：少花 token 反复读同样的文件、少出现"它说完成了其实没有"、有一张能盯着看的看板，
而且人始终在环里（`/task` 指挥某个任务，`/pause` 停派发，`esc` 回女王）。

**什么时候别用。** 一个 agent 改一个文件的活、你控制不了的仓库（那种情况用
`hive init --stealth`）、以及当下就需要智能体硬隔离和多机吞吐的场景——Hive 目前是单机、
单 checkout；联邦模式还在计划中。
## 安装

三种方式任选，效果完全一样：

```bash
npx -y @d86e/hive        # 不安装，永远指本包
npm i -g @d86e/hive      # 之后直接敲 hive
npm i -D @d86e/hive      # 之后用 npx hive
```

四个核心 CLI（hive-tasks、hive-runner、hive-consensus、merge-on-commit）是 `@d86e/hive` 的
dependencies，npm 会一起装好。万一某个缺失，路由器启动时会自动补（目录只读时退到
`~/.hive/tools`），不需要你手动装 hive-tasks。

第一次启动女王时，Hive 会在机器上找 claude / codex / dsh；都没有就给出安装选项或让你指定已有
二进制。没有执行器不会进女王界面。

## 第一个五分钟

一条命令就够——如果仓库还没接过，`hive` 会当场接好，然后打开女王：看板 + 对话 + 派发循环。

```bash
cd your-repo
hive
```

普通文件夹也可以：目录还不是 Git 仓库时，`hive` 会先替你 `git init`（没装 Git 会提示先安装）。
想显式接、或用 `--stealth`/`--force` 时再跑 `hive init`；不跑它 `hive` 也会替你接好。

然后在提示框里说你要什么。女王建任务，循环派发，worker 提交，看板往前走。想查看或指挥某一个
任务，用 `/task` 进入它的子会话，`esc` 回到女王。

更习惯现有宿主？

- **Claude Code**：`/queen`
- **Codex**：`/prompts:queen`

## 女王 TUI 一览

![女王 TUI：状态栏、四列看板、女王对话与输入框](docs/queen-tui.zh-CN.png)

*`hive tui --demo` 渲染出的女王界面：状态栏、四列看板（待办 · 进行中 · 已完成 · 失败）、
女王对话、事件尾部与输入框。输入 `/` 打开命令面板；输入框为空时 ↑/↓ 滚动对话。*

| 按键 | 作用 |
| --- | --- |
| 可打印字符 | 直接输入到提示框（没有裸字母快捷键） |
| `/` | 命令面板：↑↓ 选择，enter 执行，esc 关闭 |
| tab | 焦点在 对话 → 看板 → 事件 之间切换 |
| ↑ / ↓ | 输入框为空时滚动对话；否则翻输入历史 |
| enter | 发送；空输入框时展开/折叠思考块 |
| ctrl-c | 退出 |

日常操作都在 `/` 里：`/task`（把一个任务开成子会话，选择器按 待办 → 进行中 → 已完成 → 失败
分组）、`/add`、`/claim`、`/done`、`/fail`、`/retry`、`/rm`、`/limit`（角色并发上限）、
`/pause`/`/resume`、`/archive`、`/adapter`（选 claude / codex / dsh），以及 `/doctor`、
`/watch`。输入 `/help` 可以看到每条命令的一行说明。

界面按"错误不致命"设计：渲染或命令出错只会变成日志里的一条消息，不会把界面弄没；任何终端尺寸
下都保证不越界。

## 三种跑法

| 模式 | 在哪 | 意味着什么 |
| --- | --- | --- |
| A —— 常驻 | DeepSeek Harness 里 | 蜂群面板在 DSH 里，蜂群在 DSH 里运行 |
| B —— 宿主接管 | Claude Code / Codex | 宿主智能体成为女王，`/queen` 启动 |
| C —— 终端 | `hive` | 独立女王 TUI，自带派发循环，退出即结束 |

## DSH 面板（模式 A）

DSH 自带 Hive 面板：看板、女王对话、按角色的智能体并发上限。面板自带常驻 supervisor，所以
面板或窗口关掉后，任务仍在 DSH 宿主里继续跑。

> **`@d86e/hive` 是 CLI，不是 DSH 插件。** DSH 里的蜂群标签页只来自一个插件包
> `dsh-hive-panel`，它已经包含 supervisor。装这一个就够：不需要再装第二个插件，也不需要改任何
> profile 文件。DSH 侧以 **dsh-plugin** 包发布（GitHub 标签 [dsh-plugin](https://github.com/topics/dsh-plugin)）；只需要装面板这一个。

**安装**（`dsh` 在 PATH 上；先完全退出 DSH Desktop，运行时 desktop profile 是锁住的）：

```bash
dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.3'
```

<sub>显式写版本范围是故意的：pnpm 的 24 小时 `minimumReleaseAge` 会把新版本挡回去，只写包名曾装成
2.0.x（没有内置 supervisor）。从 2.1.0 之前的版本升级：退出 DSH Desktop 后跑同一条带范围的 add，
再删掉 `cordis.patch.yml` 里旧的独立 `hive-runner` 条目——现在由面板自己挂载 supervisor。
DSH 插件管理器的更新按钮也受同一限制，发版当天可能显示「已是最新」；显式 add 最可靠。</sub>

CLI profile（如 `web`）用 `--profile web`，然后用 `dsh web` 重启。

`desktop` profile 归 Electron 应用独占，npm 安装的 `dsh` 会被拒绝；改用 DSH Desktop 自带的 CLI（macOS）：
`"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add 'dsh-hive-panel@^2.1.3'`。

**重启 DSH Desktop。** 只刷新页面不够——宿主插件在启动时加载。

然后在蜂群标签页里打开你的仓库：已初始化的仓库会自动成为女王，面板也会把它自动注册给
supervisor——不需要往 `cordis.patch.yml` 里加东西，也没有仓库列表要手维护。

完整说明：[dsh-hive-panel](https://github.com/d86e/dsh-hive-panel)。

## 常用命令

```bash
hive init                 # 可选：首次跑 hive 时已自动接好
hive                      # 女王 TUI
hive tasks list           # 看板
hive tasks add --title "..." --role coder --acceptance "npm test"
hive run --once           # 跑一轮 worker，无头模式
hive stats                # 计数与耗时
hive doctor               # 检查接线
```

## 深入阅读

- [女王 TUI、宿主模式、adapter 与无头服务](docs/QUEEN.md)
- [日常运维：经验、gc、跨仓监听](docs/OPERATIONS.md)
- [技术细节：git ref 里的状态、架构、门禁、分布式、Token 纪律](docs/REFERENCE.zh-CN.md)
- [可移植性说明](docs/PORTABILITY.md)
- [dsh-hive-panel](https://github.com/d86e/dsh-hive-panel)：DSH 面板，自带常驻 supervisor（装一个就够）

## 许可

MIT，见 [LICENSE](LICENSE)。
