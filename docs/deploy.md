# 部署：mubu.324614917.xyz

线上不是托管平台，是一台阿里云 ECS 上的 Docker（地址不进仓库，本地 `.deploy.env` 的 `DEPLOY_HOST`）。域名 `324614917.xyz` 由腾讯云 DNSPod 解析，`mubu` 是 A 记录指向该机。证书是 `/opt/gateway/certs` 里的泛域名 `*.324614917.xyz`。

## 拓扑

| 容器 | 作用 | 端口 |
|---|---|---|
| `https-proxy` | 唯一入口，按 server_name 反代；80 只做 301 跳 https | 80、443 |
| `mubu-web` | 静态站（`/www/wwwroot/mubu`），带前端路由回落 | 内网 80 |
| `mubu-api` | Node 接口，`/api/*` | 内网 8787 |
| `mubu-db` | Postgres，数据在 `/opt/mubu-api/pgdata` | 内网 5432 |

三者都在外部网络 `workbench_default` 里，互相用容器名访问。同一台机器还跑着 `workbench`、`homework-web`、`vbcd-*` 等别人的服务，动之前先 `docker ps` 看清。

## 目录

```
/www/wwwroot/mubu     静态文件（site/ 的镜像）
/opt/mubu-web         compose.yml + default.conf（try_files 回落）
/opt/mubu-api         compose.yml + .env + pgdata（数据库口令在 .env）
/opt/https-proxy/     conf.d/ 是挂载进入口代理的配置；证书在 /opt/gateway/certs
```

## 发布前端

```bash
bash site/deploy.sh          # tar 上传 + 校验线上 200
```

改的是 `site/` 里的文件时，静态文件按 ETag 重新校验，不用重启任何容器。

## 发布接口

```bash
cd /opt/mubu-api && docker compose up -d --build
```

改了 `server/` 才需要，构建约 1 分钟。

## 改 nginx

```bash
# 1. 改 /opt/https-proxy/conf.d/mubu.conf
docker exec https-proxy nginx -t && docker exec https-proxy nginx -s reload
```

先 `nginx -t` 再 reload；reload 不断连接，`restart` 才会。

## 备份与恢复

```bash
# 备份（建议加进 crontab，每日一次）
docker exec mubu-db pg_dump -U mubu mubu | gzip > /opt/backup/mubu-$(date +%F).sql.gz

# 恢复（会覆盖现有数据）
gunzip -c /opt/backup/mubu-2026-12-01.sql.gz | docker exec -i mubu-db psql -U mubu -d mubu
```

## 开第二个账号

首个账号是管理员。之后再开号要在 `/opt/mubu-api/.env` 加 `ALLOW_SIGNUP=1`，`docker compose up -d` 生效，注册完记得改回 `0`。

## 回滚

- 前端：`site/` 里回退代码后重新 `bash site/deploy.sh`。
- 接口：`git checkout <commit> -- server && cd /opt/mubu-api && docker compose up -d --build`。
- 入口配置：删掉或还原 `/opt/https-proxy/conf.d/*.conf` 后 reload；80 端口归属改过，备份在 `/opt/backup/20261201-http80/`。

## 踩过的坑

- **compose 里删 `ports:` 不能只删子项**，留一个空 key 会让校验失败（`ports must be a list`），容器起不来但旧容器还在跑，看起来像“没生效”。
- 改 80 端口归属前先 `ss -lntp` 确认端口真的空出来，否则新容器 `Bind for 0.0.0.0:80 failed`，整个 443 跟着停。
- 静态容器没有 `try_files` 回落时，`/doc/xxx` 会 404；`index.html` 里的资源必须是 `/js/...` 绝对路径，否则深链下会被解析成 `/doc/js/...`。
