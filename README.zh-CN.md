# Hive

[中文](README.zh-CN.md) · [English](README.md)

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

## 你能得到什么

- **一个能对话的女王。** 跑 `hive` 就打开终端控制台：实时看板、对话、派发循环都在一个窗口里。
  女王与执行器之间是**持续会话**，跨消息记得计划。
- **真 git、零 mock。** 任务、租约、裁决、事件都是 git ref；worker 在同一个 checkout 里提交；
  认领是租约，能自动回收。
- **乐观并发。** 没人等锁：认领、干活、让 git 合并；冲突机械回收，而不是把所有人堵住。
- **足迹很小。** 只用 Node 内置模块，运行时不依赖第三方，不需要全局安装，没有向量库、队列、
  记忆服务。clone、跑、结束。
- **在你本来就在的地方用。** 装进 DeepSeek Harness 常驻；在 Claude Code / Codex 里用 `/queen`
  接管；或者直接在终端里跑。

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

（想显式接、或用 `--stealth`/`--force` 时再跑 `hive init`；不跑它 `hive` 也会替你接好。）

然后在提示框里说你要什么。女王建任务，循环派发，worker 提交，看板往前走。想查看或指挥某一张
卡，用 `/task` 进入它的子会话，`esc` 回到女王。

更习惯现有宿主？

- **Claude Code**：`/queen`
- **Codex**：`/prompts:queen`

## 女王 TUI 一览

```text
Software · 监视器 运行中 · 12 个任务 · 最久待办 3 分钟        执行器 claude
┌ 看板 ─────────────────────────────────────────────────────────────────┐
   待办 4               │ 进行中 2             │ 已完成 5        │ 失败 1
   加翻页               │ 验收设置              │ 重构调度器      │ 修复刷新
   ...                  │                      │                 │
┌ 女王 ─────────────────────────────────────────────────────────────────┐
   你   把发布检查清单补上
   女王 已拆成两张（各有验收）：补清单、跑一次演练。下一轮派发。
```

| 按键 | 作用 |
| --- | --- |
| 可打印字符 | 直接输入到提示框（没有裸字母快捷键） |
| `/` | 命令面板：↑↓ 选择，enter 执行，esc 关闭 |
| tab | 焦点在 对话 → 看板 → 事件 之间切换 |
| ↑ / ↓ | 输入框为空时滚动对话；否则翻输入历史 |
| enter | 发送；空输入框时展开/折叠思考块 |
| ctrl-c | 退出 |

日常操作都在 `/` 里：`/task`（把一张卡开成子会话，选择器按 待办 → 进行中 → 已完成 → 失败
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

## 许可

MIT，见 [LICENSE](LICENSE)。
