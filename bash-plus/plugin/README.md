# Bash+

仅用于 Pi Roam 1.12.0 隔离实验。模型直接调用 `bash` 时默认等待 10 秒，`wait` 可调，`timeout` 才终止命令。实验中直接调用的 `timeout` 默认且最多 3600 秒。只有 `bash` 权限而无 `bash_job` 时同步执行。Code Mode 内 `tools.bash` 保留原生同步结果。

收到 `running job=<id>` 后不要重跑。原 Conversation 可调用 `bash_job`：用 `action: "list"` 查看状态和 ID，用 `id` 加 `read`、`wait` 或 `stop` 读取、等待或终止。后台最多保留约 8 KiB 输出，完成后最多保留五分钟。正常卸载时尝试取消，不跨 Worker 重启恢复。

主会话中未主动取得终态的任务完成后，Bash+ 会尝试发送只含 ID 和状态的通知，空闲时可唤醒主 Agent。主动停止、先前已取得终态、原生 Stop 或权限复验失败时不再提交通知。子 Agent 和其他分支请用 `bash_job` 取得结果。
