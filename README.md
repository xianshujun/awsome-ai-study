# 拾问文库

一个公开的学习文档分享站。访客无需登录即可阅读、按类别浏览、检索标题和正文；注册并验证邮箱后，可以发布 Markdown / TXT 笔记，或者用 MCP 上传。

**站点：[xianshujun.github.io/awsome-ai-study](https://xianshujun.github.io/awsome-ai-study/)**

## 本地运行

需要 Node.js 22.12+。

```sh
npm ci
npm run dev
npm test
npm run build
```

开发地址为 `http://127.0.0.1:5173/`，监听 `0.0.0.0` 方便可信局域网预览。没有 Supabase 配置时，站点只显示公开示例，不假装登录或上传成功。搜索和自动分类在浏览器运行；社区文档从共享公开库加载。内容增长后可将检索迁移到数据库索引。

## 启用邮箱账号和共享上传

1. 在 [Supabase Dashboard](https://supabase.com/dashboard) 创建并管理自己的项目。通过 SQL Editor 执行 `supabase/migrations/20261204000000_create_documents.sql`。该迁移允许任何人读取公开文档，只有登录用户能以自己的身份发布或删除自己的文档。
2. 在 Authentication 启用 Email，并保留 Confirm email。把 Site URL 设为 `https://xianshujun.github.io/awsome-ai-study/`，将需要的本地测试地址（如 `http://127.0.0.1:5173/`）加入重定向允许列表。面向公众注册前需配置 [自定义 SMTP](https://supabase.com/docs/guides/auth/auth-smtp)，默认发信服务仅向项目团队地址投递。
3. 设置 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables** 中的 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`，然后重新运行 **Deploy document library** workflow。两项都会进入前端构建，只填项目 URL 和 publishable key（或旧版 anon key），绝不填 `service_role` 或 secret key。本地开发可复制 `.env.example` 为 `.env.local` 后填写同样的两项。
4. 用测试邮箱实测注册 → 验证 → 登录 → 发布。另开无痕窗口验证公开直链与检索。启用公共注册前应配置合适的认证限流和发信策略，并监控公开内容与用量。

网页发布默认公开，不是私有空间。上传前先脱敏并人工核对；删除不能撤回别人已保存的副本。自动过滤无法识别所有秘密，不要上传真实凭证或私有对话。浏览器和 MCP 使用同一套脱敏规则；直接调用公共数据库接口不属于该过滤流程，因此数据库权限不可替代内容审核。

## MCP 上传

先在文库注册并完成邮箱验证。创建本机的 `.env.mcp`（已忽略，不要提交；请限制文件读取权限），只放普通用户凭据：

```dotenv
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_EMAIL=
SUPABASE_PASSWORD=
# 可选：更换返回的文档链接前缀
# SITE_URL=https://xianshujun.github.io/awsome-ai-study/
```

在支持 stdio 的 MCP 客户端中添加：

```json
{
  "mcpServers": {
    "study-library": {
      "command": "node",
      "args": ["--env-file=/绝对路径/awsome-ai-study/.env.mcp", "/绝对路径/awsome-ai-study/mcp/index.js"]
    }
  }
}
```

- `preview_document({title, markdown})` 返回脱敏正文、分类及 5 分钟有效的 `confirmationId`，这一步不联网。
- 人工确认可以公开后才调用 `publish_document({confirmationId, confirm: true})`。它用普通账号写入同一个公开库，并返回可分享链接。不支持上传任意本地文件路径，也不接受工具参数传入密码。

## 部署与验证

GitHub Pages 使用 `.github/workflows/pages.yml` 在 `main` 提交后构建部署。`npm test` 验证离线数据、脱敏、文档渲染、分类检索和模拟 MCP 请求；数据库迁移的角色测试见 `supabase/tests/documents.sql`，可在已应用迁移的本地 Supabase 实例运行 `psql -X "$LOCAL_DB_URL" -f supabase/tests/documents.sql`。
