FROM nginx:stable-alpine
COPY dist/ /usr/share/nginx/html/web/
COPY nginx.conf /etc/nginx/conf.d/default.conf
