# 虚拟电厂数据融合系统 V1.0 —— 由 install.sh 生成
server {
    listen @WEB_PORT@ ssl http2;
    server_name @SERVER_NAME@;
    ssl_certificate     @SSL_CERT@;
    ssl_certificate_key @SSL_KEY@;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    client_max_body_size 20m;

    location = / { return 302 /@PREFIX_URL@/; }
    location = /@PREFIX_URL@ { return 302 /@PREFIX_URL@/; }

    # 外部关联数据服务
    location ^~ /@PREFIX_URL@/api/ext/ {
        proxy_pass http://127.0.0.1:@EXT_PORT@/api/ext/;
        proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme; proxy_read_timeout 120s;
    }
    # 主业务服务
    location ^~ /@PREFIX_URL@/api/ {
        proxy_pass http://127.0.0.1:@API_PORT@/api/;
        proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https; proxy_read_timeout 300s;
    }
    # 前端静态页面
    location ^~ /@PREFIX_URL@/ {
        root @WEBROOT@;
        index index.html;
        try_files $uri $uri/ /@PREFIX_URL@/index.html;
        add_header Cache-Control "no-cache";
    }
}
