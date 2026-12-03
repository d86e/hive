# Hive

[English](README.md) · **简体中文**

[![CI](https://github.com/d86e/hive/actions/workflows/ci.yml/badge.svg)](https://github.com/d86e/hive/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## 一个在 git 里自我协调的 agent 蜂群

**没有服务端，没有数据库，没有守护进程，没有 SDK。** 只有 3,679 行零依赖的 JavaScript，
给你任务卡、路径租约、合并安全的提交、agent 执行器、蜂皇和一块看板——
所有状态都是你已经会 push 的那个仓库里的一个 ref 或一个文件。

```bash
npx @thf85/hive init
hive tasks add --title "auth 改成对象入参" --role coder --scope src/auth.ts
hive run --once --agent w1
hive panel
```

## 我们的赌注

大多数 agent 框架从控制面开始：一个调度服务、一个队列、一个数据库、一个工具目录。
协调因此活在仓库旁边，而仓库变成了控制面复制来复制去的载荷。

Hive 押的是反面。**一个蜂群需要达成的共识，本来就装得进 git：**
谁在做什么（一组 board ref）、还剩什么（一棵卡片树）、谁可以碰这个路径（带过期时间的租约）、
到底做成了没有（一条判定 note）。git 已经给了我们原子 CAS、内容寻址、历史和 diff。
我们不需要第二个数据库，只需要不再把 git 当成"放最终 diff 的地方"。

这就是它小的原因：没有需要同步的状态，没有需要守护的进程，没有需要协商的协议版本。
每个工具读写同一批 ref，任何一个都可以被"命令对得上"的其它实现替换。

## 你得到什么

| 能力 | 含义 |
| --- | --- |
| **任务卡** | 每个工作单元是一张存在单棵 git 树里的卡：目标、范围、依赖、优先级、验收命令、尝试次数、结果提交。ready 和 next 是算出来的，不存储。 |
| **路径与资源租约** | 认领时对卡上写明的每个路径或资源拿一份会过期的租约。退出码 2 表示被别人占着。过期租约可被接管，所以崩溃的 agent 不会把卡卡死。 |
| **合并安全的提交** | 并发提交在提交时做三方合并。真冲突会带着标记提交并排进队列，队列不会因此停摆。 |
| **一轮执行** | 先解冲突、领就绪卡、每卡起一个 agent、按 TTL 的 60% 续约、在 HEAD 快照上验收、记账 done/fail，然后退出——下一轮什么时候跑由 cron、CI 或终端决定。 |
| **会规划的蜂皇** | planner 角色把一个目标变成经过校验的 plan.json：每张卡必须有验收命令，默认最多八张，只有真实的依赖才写 after。 |
| **验收，而不是自报** | 退出时没有提交 = 失败。验收跑在提交的干净快照上（git archive），不是工作区，所以测试永远看不到别人写了一半的代码。 |
| **看板** | agent、任务泳道和事件尾巴的只读视图，数据来自同一批 ref。 |
| **一个入口** | `hive init` 接好工具并写好角色契约；每个子命令路由到拥有它的工具。 |

## 为什么这么轻

| 决定 | 省掉了什么 |
| --- | --- |
| 状态放在 ref 和文件里 | 没有数据库、没有迁移、没有备份方案、没有同步 bug |
| 用 CAS 而不是锁 | 没有锁服务、没有死锁、没有 leader |
| 租约是效率，合并是正确性 | 漏掉一次租约也不会写坏仓库 |
| 冲突带着标记提交，而不是阻塞 | 队列从不等一个人 |
| 执行器跑完一轮就退出 | 没有守护进程、没有监督树、没有卡住的进程 |
| 零运行时依赖 | 没有供应链、没有安装步骤、没有版本矩阵 |

## 数字

| | |
| --- | --- |
| 5 个工具 + 1 个入口 | merge-on-commit、hive-consensus、hive-tasks、hive-runner、hive-panel、hive |
| 3,679 行 | 全部源码（含 CLI），零运行时依赖 |
| 55 个测试场景 | 并发抢卡、租约过期、合并冲突、崩溃回收、验收门禁 |
| 35+ 个命令 | 任务、租约、看板、模式、判定、经验、run、plan、stats、doctor |
| 4 个 ref + 1 个文件 | `refs/hive/v1/tasks`、`lease`、`board`、`mode`，以及 `.hive/events.jsonl` |

## 五个工具

| 工具 | 回答的问题 |
| --- | --- |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | 有没有人的改动被丢掉？ |
| [hive-consensus](https://github.com/d86e/hive-consensus) | 谁在干什么，我能不能碰这个？ |
| [hive-tasks](https://github.com/d86e/hive-tasks) | 还剩什么，什么顺序，做完了没有？ |
| [hive-runner](https://github.com/d86e/hive-runner) | 谁来把 agent 拉起来？ |
| [hive-panel](https://github.com/d86e/hive-panel) | 现在正在发生什么？ |

## 命令

| 命令 | 去向 |
| --- | --- |
| `hive init [--force]` | 三个 init + `.hive/roles.yaml` + 角色契约 |
| `hive tasks <cmd>` | hive-tasks（add、ready、next、claim、done、fail、retry、block、plan、stats） |
| `hive run <cmd>` | hive-runner（一轮；--concurrency、--budget、--shadow、--timeout） |
| `hive plan --goal ...` | 蜂皇写 plan.json；`--apply` 才创建卡片 |
| `hive board / mode / claim / release / renew / verdict / learn / recall / events` | hive-consensus |
| `hive commit ...` | merge-on-commit |
| `hive stats [--since 24h]` | 卡片与执行的聚合 |
| `hive panel [--port 7717]` | 只读看板 |
| `hive doctor` | 检查 git、HEAD、二进制、task ref、角色文件、钩子 |

## 它拒绝成为什么

- 不做拓扑（mesh、ring、层级）：租约已经表达互斥，拓扑只是记账。
- 不做共识协议：没有需要它的共享状态。
- 不做工具目录：工具属于宿主，不属于协调层。
- 不内置模型或向量库：经验是文本、按路径限定；先证明便宜的不够，再买贵的。
- 看板不做写操作：看得见就是功能。

## 限制

- 单机、单仓库；ref 在你 push 之前都是本地的。
- 租约是礼貌：闸门是钩子，而钩子可以被绕过（--no-verify）。
- 执行器不是调度器：它不决定"什么时候干"，只决定"这一轮怎么干"。
- 经验只有文本；检索靠路径和子串。

## 许可

MIT