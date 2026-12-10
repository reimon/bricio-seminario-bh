FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html /var/www/bricio-seminario-bh/index.html
COPY assets /var/www/bricio-seminario-bh/assets
COPY css /var/www/bricio-seminario-bh/css
COPY js /var/www/bricio-seminario-bh/js
EXPOSE 80
