[Unit]
Description=虚拟电厂数据融合系统 算法参数作业 @NAME@（@SCRIPT@）
After=clickhouse-server.service

[Service]
Type=oneshot
User=@USER@
Group=@USER@
WorkingDirectory=@PREFIX@/algo
EnvironmentFile=@CONF@/job.env
Environment=@LOGVAR@=@LOG@/algo-@NAME@.log
ExecStart=/usr/bin/python3 @PREFIX@/algo/@SCRIPT@
StandardOutput=append:@LOG@/algo-@NAME@.log
StandardError=append:@LOG@/algo-@NAME@.log
