[Unit]
Description=虚拟电厂数据融合系统 算法参数作业 @NAME@ 定时

[Timer]
OnCalendar=@CAL@
Persistent=true

[Install]
WantedBy=timers.target
