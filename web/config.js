// 排行榜配置：一局几球、成绩存到哪个仓库的哪个 issue。
// 这个文件同时被浏览器（web/main.js）和本地服务（web/server.js）引用。
export const LEADERBOARD = {
  owner: 'yiyinyang',
  repo: 'fantasy',
  // 指定 issue 编号；填 0 表示自动：按标题找，找不到就在第一次提交成绩时自动创建
  issueNumber: 0,
  issueTitle: '🏀 TEXT SHOT 排行榜',
  rounds: 10,
  topN: 3, // 界面上显示前几名
  keep: 10, // issue 里最多留几条成绩（没进前 10 的不记录）
  prune: true, // 被挤出前 10 的旧成绩顺手删掉（false 则只增不删）
};
