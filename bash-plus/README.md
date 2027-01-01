# Bash+ · Pi Roam 1.12.0 隔离实验

普通 `bash` 不要求 Agent 预判耗时。短命令保留原生结果；直接调用超过等待窗口时，返回当前输出尾部和 `running job=<id>`。原进程继续执行，**不要重跑命令**。本模块不在仓库根安装清单内，不用于真实工作负载。

## 使用语义

- `wait` 是让出前等待的秒数，默认 10，`0` 表示不主动等待。`timeout` 才会终止命令。隔离实验的直接调用暂设 3600 秒默认值和上限，正式版待移除实验保护。
- `bash_job` 的 `action` 可选 `list`、`read`、`wait`、`stop`。除 `list` 外均需 `id`。列表仅显示状态和 ID，不返回命令及输出。`wait` 或 `stop` 可用 `wait` 指定此次最多等多久；若仍是 `running`，不能推断进程已退出。
- 单独取消一次等待不会停止已让出的命令；在 Roam 界面停止原 Conversation 时，通过 `StopsDoc` 请求取消其中的命令。Job 结束后最多保留五分钟，后续读取仅返回受当前权限和限额约束的输出尾部（最多约 8 KiB）。
- 只有 `bash` 而无 `bash_job` 的 Agent 同步执行，不留下不可管理的任务。Code Mode 的 `tools.bash` 透传原生命令，保持同步返回及 `exitCode`；不提供 `tools.bash_job`。两种调用者共享 bash 的 schema，所以工具发现中仍可看到让出相关字段。

## 完成通知

只有在**主 Conversation** 让出、投递时它仍为主会话且授权复验通过的任务，才尝试通知。子 Agent 和非主分支继续使用 `bash_job`，不把结果转发给主 Agent。通知由 Bash+ 署名，只含 Job ID 和固定终态摘要，不附命令、目录、输出或环境错误文本。

- 同一会话、相同执行环境与 Stop 代次的任务在约 250ms 内完成时合并投递。忙时用 `steer` 进入下一步，空闲时可启动新一轮模型请求。赶上当前轮收尾时，`steer` 也可能进入下一轮。
- 读取运行中的输出不会取消通知；`read` / `wait` / `list` 准备返回终态时即按已读处理。主动 `stop` 时也会撤销尚未提交的通知。单次等待超时后仍可收到通知。
- 原生 Stop 使旧任务失去唤醒资格，并撤回仍排队的 Bash+ 输入。已经进入模型上下文的消息无法撤回。会话失败、空闲但有遗留输入、待处理 reset、权限不明、Worker 关闭等情况下宁可不投递，不盲目重试。通知准入成功不等于模型已处理。

## 代码边界

- `plugin/worker.ts`：`HarnessPlugins.wraps` 包装原生工具，经 `base.execute` 走 Coding tools 准入，仅代理本次 `env.exec`。注册 `WorkerBusy`，监听原 Conversation 的 Stop，并在正常卸载时关闭管理器。显式 `replay: "unsafe"`，不把命令交给可恢复任务重播。
- `plugin/jobs.ts`：每个 Worker 最多 16 个在途、48 条已让出记录。独立可取消上下文；让出前仍受原调用取消约束，让出后不再向旧调用发送输出。以原生执行落定而非发出取消请求作为释放名额的时点。
- `plugin/access.ts`：绑定 Conversation、机器、目录及 Coding tools 来源；管理动作、长等待返回和通知前复验授权。撤权不等于回滚已启动的命令。
- `plugin/notices.ts`：完成时接续保活，协调等待、已读与合并；只在本 Worker 内保留待通知记录。`plugin/delivery.ts` 在一次事务内核对 Stop 代次、准入消息并更新 Conversation Document。按批次使用确定的 `requestId`，另存最近 48 个已准入 ID，避免子集重复投递。去重记录不是可恢复的任务表。

## 隔离验证

在 macOS 上使用 Pi Roam 1.12.0 和 PATH 中的 `tsc`，从仓库根运行 `./bash-plus/check.sh`。脚本在临时目录复制运行时依赖和模块，隔离 HOME、TMPDIR、测试服务器及进程内 Worker，使用脚本模型和真实 shell。不安装插件，不连接正在运行的 Pi。复制依赖可能耗时数分钟，勿设置过短的外层超时。

脚本依次做类型检查、插件检查、原生对照、快速让出与 Job 管理测试、真实 10 秒窗口及 10.5 秒 Code Mode 测试。

| 测试入口 | 验证内容 |
| --- | --- |
| `tests/check.mjs` | 用文件放行真实进程，核对首尾 PID 和启动次数；覆盖工具白名单、撤权、Stop 和超时 |
| `tests/bounds.mjs` | 用可控的模拟 `exec` 检查并发名额、历史淘汰、取消边界及多字节尾部截断 |
| `tests/lifecycle.mjs` | 保活计数、正常重启及旧任务隔离 |
| `tests/notifications.mjs` | 通过脚本模型请求、收件队列与会话记录核对唤醒、合并、去重和 Stop |
| `tests/guards.mjs` | 撤权期间与非主会话完成时的静默行为，恢复权限后不重投 |

## 尚未覆盖

不保存跨重启的可执行任务或输出。远端断线、机器切换竞态和强制退出仍需专项验证。跨 Worker 重启接管原进程、保证崩溃后没有孤儿进程不在目标内；记录丢失不代表命令已停止。
