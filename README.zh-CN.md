# Hive

[English](README.md) · **简体中文**

[![CI](https://github.com/d86e/hive/actions/workflows/ci.yml/badge.svg)](https://github.com/d86e/hive/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**蜂群只有一个入口。Hive 把四个工具接起来、写好角色契约、把子命令路由出去——人和 agent 只需要记住一个词。**

```bash
npx @thf85/hive init
hive tasks add --title "auth 改成对象入参" --role coder --scope src/auth.ts
hive run --once --agent w1
hive panel
```

## 它接了什么

| 组件 | 作用 |
| --- | --- |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | 提交时三方合并 |
| [hive-consensus](https://github.com/d86e/hive-consensus) | 租约、看板、模式、判定、经验 |
| [hive-tasks](https://github.com/d86e/hive-tasks) | 一棵树里的任务卡 |
| [hive-runner](https://github.com/d86e/hive-runner) | 一轮 agent 工作 |
| [hive-panel](https://github.com/d86e/hive-panel) | 只读看板 |

`hive init` 依次执行 moc init、hive init、hive-tasks init，然后写：

```
.hive/roles.yaml          蜂皇 / coder / tester -> 模型、提示文件
.hive/roles/queen.md      只规划，不写代码
.hive/roles/coder.md      scope、提交、验收
.hive/roles/tester.md     要证据，不要功能
```

已存在的文件默认保留，`--force` 才覆盖。

## 命令

| 命令 | 去向 |
| --- | --- |
| hive init | 三个 init + 角色文件 |
| hive tasks <cmd> | hive-tasks |
| hive run <cmd> | hive-runner |
| hive plan --goal ... | hive-runner plan（蜂皇） |
| hive board / mode / claim / release / renew / verdict / learn / recall / events | hive-consensus |
| hive commit ... | merge-on-commit |
| hive stats [--since 24h] [--json] | hive-tasks stats |
| hive panel | hive-panel |
| hive doctor | 接线检查 |

## 解析顺序

底层二进制按顺序找：环境变量（HIVE_TASKS_BIN、HIVE_BIN、HIVE_RUN_BIN、MOC_BIN、
HIVE_PANEL_BIN）→ node_modules → PATH。

## 设计

- 自己不持有状态：只做路由和脚手架。
- 每个子命令就是底层 CLI 原样，不包装、不隐藏。
- init 幂等，`--force` 是唯一的覆盖方式。

## 限制

- 需要底层 CLI 已安装（或用环境变量指过去）。
- 面板是可选的；没装时 `hive panel` 只报缺失，不会失败。

## 许可

MIT