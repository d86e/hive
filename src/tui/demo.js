/** Static fixture for the renderer preview (no repo, no model, no monitor). */
export function demoState(lang = "en") {
  // Generic engineering work only: this fixture is user-facing and must never
  // quote a real customer's project.
  const tasks = [
    ["t-1001", "tester", "pending", "Cover the export flow with tests", "1m"],
    ["t-1002", "tester", "pending", "Check the empty states of the dashboard", "3m"],
    ["t-1003", "coder", "failed", "Fix the token refresh race", "12m"],
    ["t-1004", "coder", "failed", "Speed up the report query", "30m"],
    ["t-1005", "coder", "claimed", "Add pagination to the search API", "8m"],
    ["t-1006", "tester", "claimed", "Verify the settings dialog", "2m"],
    ["t-1007", "tester", "pending", "Audit the CSV importer errors", "9m"],
    ["t-1008", "tester", "pending", "Regression pass on the login form", "14m"],
    ["t-1009", "coder", "done", "Refactor the scheduler", "1h"],
    ["t-1010", "coder", "done", "Harden the upload path", "2h"],
  ];
  const zhTitles = new Map([
    ["Cover the export flow with tests", "用测试覆盖导出流程"],
    ["Check the empty states of the dashboard", "检查看板的空状态"],
    ["Fix the token refresh race", "修复令牌刷新的竞态"],
    ["Speed up the report query", "加快报表查询"],
    ["Add pagination to the search API", "给搜索接口加翻页"],
    ["Verify the settings dialog", "验收设置对话框"],
    ["Audit the CSV importer errors", "审计 CSV 导入器的错误"],
    ["Regression pass on the login form", "登录表单的回归测试"],
    ["Refactor the scheduler", "重构调度器"],
    ["Harden the upload path", "加固上传路径"],
  ]);
  const zh = String(lang).startsWith("zh");
  const cards = tasks.map(([id, role, state, title, age]) => ({
    id,
    role,
    state,
    title: zh ? (zhTitles.get(title) ?? title) : title,
    age,
  }));
  return {
    repo: "demo",
    status: {
      state: "running",
      phase: "base",
      lastRound: { dispatched: 3, done: 2, failed: 1, reconciled: 0 },
      coder: "2/5",
      tester: "0/5",
      anomalies: 1,
      oldestPending: new Date(Date.now() - 3 * 60000).toISOString(),
      adapter: null,
    },
    counts: { pending: 6, claimed: 2, failed: 2, done: 97 },
    tasks: cards,
    more: 87,
    chat: [
      ...(String(lang).startsWith("zh")
        ? [
            { role: "user", text: "把发布检查清单补上" },
            { role: "thinking", seconds: 2.3, segments: 3, text: "清单太长、无法一次验收，拆成两张更合适。" },
            { role: "queen", text: "已拆成两张（各有验收）：补清单、跑一次演练。下一轮派发，完成后我回报结果。" },
          ]
        : [
            { role: "user", text: "ship the release checklist" },
            { role: "thinking", seconds: 2.3, segments: 3, text: "Too long for one acceptance; two cards is a better fit." },
            { role: "queen", text: "Split into two cards with their own acceptance: the checklist and one rehearsal. Next round dispatches them, then I report back." },
          ]),
    ],
    events: [
      { ts: "10:31:02", kind: "round done", text: "2 done / 0 failed" },
      { ts: "10:30:52", kind: "task_fail", text: "subagent stopped: error" },
      { ts: "10:30:31", kind: "claim", text: "coder agent-3" },
    ],
  };
}
