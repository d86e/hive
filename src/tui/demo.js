/** Static fixture for the renderer preview (no repo, no model, no monitor). */
export function demoState() {
  const tasks = [
    ["task-6352", "tester", "pending", "逐页断言本地区块可见", "1m"],
    ["hk-3ce8", "tester", "pending", "空气质量对齐HK验收", "3m"],
    ["dsl-400-263b", "coder", "failed", "修复DSL组合400错误并重推", "12m"],
    ["vocs-b94f", "coder", "failed", "汽修VOCs改造上线", "30m"],
    ["task-e04b", "coder", "claimed", "分批最小停机发布", "8m"],
    ["task-5721", "tester", "claimed", "首页两态交互验收", "2m"],
    ["cma-6a37", "tester", "pending", "线上功能与CMA回归验收", "9m"],
    ["task-f427", "tester", "pending", "文案规范回归核验", "14m"],
    ["task-8be2", "coder", "done", "修复DSL推送脚本", "1h"],
    ["vocs-b82e", "coder", "done", "汽修VOCs数据层改造", "2h"],
  ].map(([id, role, state, title, age]) => ({ id, role, state, title, age }));
  return {
    repo: "demo",
    status: { state: "running", round: 142, since: "8s", queue: 0, coder: "2/5", tester: "0/5", anomalies: 1, adapter: null },
    counts: { pending: 6, claimed: 2, failed: 2, done: 97 },
    tasks,
    more: 87,
    chat: [
      { role: "queen", text: "收到。base 还差 1 张：task-e04b（分批停机发布）。要我拆了它再往下推吗？" },
      { role: "thinking", seconds: 2.3, segments: 3, text: "先查门禁相位，再看失败卡的重试预算，然后比较拆分方案。" },
      { role: "user", text: "拆" },
      { role: "queen", text: "已拆 task-x1 / task-x2（各有验收），下一轮派发。" },
    ],
    events: [
      { ts: "10:31:02", kind: "round done", text: "2 卡完成 / 0 失败" },
      { ts: "10:30:52", kind: "task_fail", text: "dsl-400-263b subagent stopped: error" },
      { ts: "10:30:31", kind: "claim", text: "vocs-b94f coder agent-3" },
    ],
  };
}
