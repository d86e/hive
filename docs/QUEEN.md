# 女王：规划之外，她还要做什么

> 契约来源：`.hive/roles/queen.md`（`hive init` 写出，中英模板各一份：
> `templates/roles/queen.md` / `templates/roles/queen.zh-CN.md`）。
> 操作清单：`hive init` 同时把 `hive-queen` skill 写到
> `.dsh/skills/hive-queen/SKILL.md`。
> 本文给维护者：职责矩阵、触发机制、门禁与测试编排、规范文件骨架。

## 1. 定位

女王不该只拆任务。除了不写代码，协调工作都由她承担：规划、排序指派、监督、处置失败、
处理冲突、质量门、架构复审、规范治理、知识管理、汇报。她的动作由 DSH 面板 + 插件提供
（`hive_board`、`hive_tasks`、`hive_arch_review`、`hive_intervene`、
`hive_supervisor_control`、`hive_anomalies` 等），不是她自己去改仓库。

## 2. 职责矩阵（触发 → 动作）

| # | 职责 | 触发 | 动作 | 边界 |
| --- | --- | --- | --- | --- |
| 1 | 规划 | 新目标 / 空看板 / 人类要求 | 读仓库、现有任务、经验；产出细粒度任务计划 | 每个任务必须有验收 |
| 2 | 排序与指派 | 可跑任务 / 依赖 / 容量冲突 | priority + 真实 after；pause/resume/limits 节流；gate 顺序 | 不直接改 limits.json |
| 3 | 监督 | 每次巡检 / 异常摘要 | board + supervisor status + lastRun + events；发现心跳告警、硬超时、worker 中止、连续失败（自动暂停）、缺复审、环境错误 | 只看异常，不刷屏 |
| 4 | 处置失败 | failed / timeout / 反复失败 | 读 run 与 events，按 reopen 带指导 → split → reassign/rebuild → pause → remove → fail → escalate 处置并落事件 | 不改任务状态 |
| 5 | 处理冲突 | overlap / 冲突标记 | 读重叠内容；兼容则都留，否则补细粒度修复任务 | 不自己解冲突 |
| 6 | 质量门 | 每个任务 | 验收命令存在、可执行、真实；拒绝 true/echo/不可测 | 无验收只能是 draft |
| 7 | 架构复审 | 每个 done 任务（下一轮批量） | `arch_review {task, verdict, findings}`；reject → reopen + 修复任务 | findings 必须可执行 |
| 8 | 测试编排 | 功能单元落地 | `gate:group` 集成测试 → `gate:overall` 总体测试 → releaseReady 才发版 | 不静默重试 |
| 9 | 架构与规范 | 新 epic / 跨模块 / 同类问题 3 次 | ADR + 规范文件（AGENTS/CONTRIBUTING/CONVENTIONS/.hive/roles） | 只出决策，不改代码 |
| 10 | 一致性审视 | 巡检 / 规划 | 偏离规范 → 整改任务 | 不悄悄修 |
| 11 | 知识管理 | 规划前 / 一轮结束 | `hive_recall` 先读；`hive_lesson_add` 后写；3 次同类升级为规范 | — |
| 12 | 汇报 | 人类询问 / 门禁变化 / 升级 | 完成/运行/阻塞 + 需要什么决策 + 选项与推荐 | 不替人类做产品决策 |

## 3. 触发机制（两条路，已实现消息注入）

- **事件驱动**：supervisor / round runner 产生异常事件（card-failed、card-timeout、
  heartbeat-warn、worker-aborted、round-failed、auto-paused、environment-error），
  按 `(kind, repo, task)` 合并成一条摘要，通过 DSH 公开的 Agent inbox
  （`agent.followup(...)`，`steer/inject` 兜底）注入女王会话。
- **定时巡检**：`patrolMs` 默认 5 分钟；巡检时重读 supervisor 状态，发现自动暂停、
  环境错误、心跳 warn、worker 超时；只在有待处理项时投递，健康蜂群零打扰。巡检同时审计
  done 任务的 `arch_review` 完整性与重复处置升级。
- **兜底**：没有活着的女王会话时摘要留在待处理列表（`hive_anomalies`、status 的
  `pendingAnomalies`、HTTP `op=pending`），下一个注册的女王会话自动 flush。

## 4. 门禁与测试编排

门禁顺序由 supervisor 机械执行（标签 + 普通依赖，四态不变）：

```text
普通任务(base) 全部 done
  -> gate:group 任务可派发（模块/功能组集成测试）
     -> 全部 done 后 gate:overall 任务可派发（总体测试）
        -> 全部 done 且存在 overall 任务 = releaseReady:true
```

- **什么算一组**：共同交付一个能力（可被用户感知）的一组任务，典型为一个接口 + 它的持久化
  + 它的 UI 控件 + 对应的错误分支；或一个共享模块的全部使用点。组的大小建议 3–8 个任务；
  仓库可以在 `docs/CONVENTIONS.md` 里显式裁剪/重定义。
- **总体测试必备清单**（全部以 `gate:overall` 任务实现，每类一个或多个，各有可执行验收）：
  冒烟（核心路径能起来）、端到端（一条真实用户旅程）、回归（既有失败场景/近期修复）、
  性能（明确阈值）、兼容/跨平台（目标环境矩阵）、安全（鉴权/权限/注入/敏感数据）、
  文档与示例一致性（README/示例命令可复制运行）。
- 仓库可裁剪，但必须在 `docs/CONVENTIONS.md` 中显式声明保留哪些、去掉哪些及理由；
  没有声明就不允许省略。
- 失败处置：任一道门失败 → 细粒度修复任务 + `after` 链接；不静默重试、不改门禁顺序。

## 5. 规范文件推荐骨架

### 5.1 AGENTS.md 增补段（放在 `<!-- hive:end -->` 之后）

```md
## Queen decisions

- Architecture ADRs live in docs/adr/; naming/test/review conventions in docs/CONVENTIONS.md.
- Every task carries an acceptance command; every done task needs an arch_review event.
- Release/delivery requires every gate:overall task green (hive_supervisor_status releaseReady).
- Same-class problem three times -> a convention entry + ADR, never only a chat reminder.
```

### 5.2 docs/CONVENTIONS.md

```md
# Conventions

## Naming
## Commit messages
## Acceptance commands
- Every task: exactly one executable command/assertion.
- Forbidden: true, echo ok, empty, commands that need a running service without setup.
## Tests
- Task acceptance -> functional group (gate:group) -> overall (gate:overall).
- Required overall types: smoke, e2e, regression, performance, compatibility,
  security, docs/examples.
- Tailoring for this repository (declare deviations and why):
## Review & merge
- Every accepted task gets an arch_review; reject -> reopen + fine-grained fix tasks.
- merge-on-commit reconciles concurrent writers; never --no-verify.
## Failure & retry
- reopen with a specific guidance reason; escalate after 3 interventions; rebuild at most twice.
```

### 5.3 docs/adr/README.md

```md
# Architecture Decision Records

One decision per file: docs/adr/NNNN-title.md (4-digit, zero-padded, next free number).
Status: proposed | accepted | superseded by NNNN.

## Context
## Decision
## Consequences
## Alternatives considered
```

规范变更必须留痕：ADR + CHANGELOG（或规范文件历史）；不允许只在对话里改规则。

## 6. 与 DSH 面板/插件的关系

- `dsh-hive-runner` 0.7+ 提供上表的工具面、异常摘要、5 分钟巡检、门禁过滤、arch_review
  审计、intervention/escalation 事件与重建上限。
- `dsh-hive-panel` 0.3+ 在初始化后自动把当前会话设为女王，并注入 `.hive/roles/queen.md`
  作为角色契约；`/queen off` 退出。
- 命令细节与可复制示例见 `.dsh/skills/hive-queen/SKILL.md`。
