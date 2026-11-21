# Genjutsu 免费额度被批量注册薅取（WaveSpeed 连续充值）排查

日期：2026-11-20
范围：Genjutsu 生产（`31.97.211.111`，`genjutsu` 库）→ WaveSpeed `wan-3.0/video-edit` / `reference-to-video`
状态：只读排查完成，未改代码、未改生产配置

## 结论

**是薅羊毛，不是密钥泄漏，也不是鉴权绕过。**

有人用批量 Google 账号（绝大多数是 `@qwiklabs.net`）领取每个新账号的 500 金币注册赠送，每个账号跑一单 5 秒 480p 的 `wan-3.0/video-edit`，把赠送额度刚好用掉。54 个任务全部成功、全部正常扣费、全部只尝试 1 次，没有重试风暴，也没有未授权调用。

WaveSpeed 侧连续两次 $50 自动充值，是这波免费额度被集中消耗的结果，不是计费异常。

## 影响面（生产库实测）

- `user_profiles`：59 个，其中 51 个 `@qwiklabs.net`，3 个 Gmail（`anasfalcoin2`、`anasfalcoin606`、`jamalaithammou63`），其余为站长/早期账号。
- 11-17 以来任务：**54 个，23,138 金币（≈2,314 站点积分）**。
  - 41 个 `video-edit`：17,388 金币
  - 13 个 `reference-to-video`：5,750 金币
- 全部为 `480p`、`source=canvas`、`status=succeeded`、`credits_deducted=true`、`attempts=1`。
- 按天：11-17 3 单 / 1,334 金币；11-18 20 单 / 9,200 金币；11-19 31 单 / 12,604 金币。
- 51 个 qwiklabs 账号合计 21,804 金币；3 个 Gmail 账号合计 1,334 金币。
- 注册风控：55 次放行注册，54 个不同 IP、53 个不同指纹、17 种 UA；其中 24 次使用完全相同的 `Firefox/160.0` UA。
- 付费订阅：`site_subscriptions` 只有 1 条 `nikosthrylos99@gmail.com` 的 `free / canceled` 记录；没有任何有效付费订阅。
- `site_credit_grants` 只有 3 条：站长 `heavenlxj@gmail.com` 的 100,000 手工测试额度（剩 98,850），以及 `nikosthrylos99` 的两条已退款/作废的订阅与补偿额度。

## 为什么能薅到

1. **赠送额度刚好够一单。** `.env.gentusu` 的 `DEFAULT_USER_CREDITS=500`（金币），`COINS_PER_CREDIT=10`，即 50 站点积分；5 秒 480p `video-edit` 按输入+输出计费为 460 金币（46 积分），送完剩 40 金币。库里的剩余余额正好是 40 / 86 / 132 / 178 / 224，都是 500 减去一单实际消耗。
2. **注册不需要任何支付方式。** Google OAuth 即开即用，账号本身是 Google Cloud Skills Boost 实验环境发的 `student-XX-<hash>@qwiklabs.net` 一次性账号。
3. **`qwiklabs.net` 不在一次性邮箱名单里。** 它是 Google 的合法实验域名，所以邮箱规则放行；但实验账号可以批量创建。
4. **按 IP / 指纹的限制被轮换绕过。** 现有规则是 `IP_RATE_MAX_REWARDED=1`、`FINGERPRINT_MAX_ACCOUNTS=2`，但攻击者每次换代理 IP、换浏览器指纹，54 个 IP / 53 个指纹全部落在阈值内。24 个账号复用同一 UA 是很强的批量信号，但目前没有据此拦截。
5. **前端 Google 登录不调 `/users/check-email`。** 后端 `auth.py` 在注册路径确实做了邮箱和 IP/指纹风控，但这波请求每一项都“看起来正常”，所以全部放行。

## 不是什么

- **不是 WaveSpeed 密钥泄漏。** 前端只有 Supabase anon key（公开的），所有生成请求都要 Supabase JWT；没有在仓库或构建产物里发现 WaveSpeed key。
- **不是鉴权绕过。** `POST /ai-generation/video` 每次都有 `check_ai_generation_credits("video")`，54 单全部真实扣费。
- **不是重试/worker 死循环。** 54 单 `attempts=1`，无重复提交，无删除后重跑。
- **不是付费用户被多扣。** 没有有效付费订阅，扣的都是注册赠送金币。

## WaveSpeed 账单

排查时 `GET https://api.wavespeed.ai/api/v3/balance` 返回 **$59.086449**。两次 $50 充值后余额 59，意味着这段时间净消耗约 $41，和 54 单生成（约 $0.76/单）量级吻合。精确到每单的 WaveSpeed 计费仍建议在 WaveSpeed 后台按 task id 对账。

## 当前状态

- `genjutsu-backend-6506wq` 副本数 **0/0**（2026-11-20 06:31 UTC 更新），`https://api.genjutsusi.app` 返回 **502**。
- 也就是说这波调用目前已经停了；但代码和配置里的漏洞还在，重新拉起后会被继续薅。

## 已实施（本地，未提交 / 未部署）

按确认的档位落地了第 3、4 项，第 1、2 项暂不处理。

### 3. 实验域名硬拒绝

- 新增 `kinkora-mcp/config/blocked_email_domains.txt`，当前写入 `qwiklabs.net`（含所有子域名、大小写不敏感）。
- `disposable_email_service.py` 新增 `is_blocked_email_domain()`，在 `check_registration_email_risk()` 最前面返回 `blocked_email_domain`，比 alias / disposable / LLM 检查更早短路，不产生额外 API 成本。
- `user_profile_service.create_user_profile()` 增加第二道防线：即使注册路径被绕过，命中硬拒绝域名也强制 `coins_balance=0`。
- 邮箱域名为空时行为不变。

### 4. 注册突增硬拒绝

`ip_fingerprint_service.py` 新增一次查询统计三个维度，命中即 403：

| 维度 | 阈值（24h 内奖励账号数） | 说明 |
|---|---|---|
| 非白名单邮箱域名 | ≥5 | gmail / outlook 等白名单域名跳过，避免误伤自然用户 |
| 完整 User-Agent | ≥10 | 按完整 UA 字符串精确匹配 |
| 同一 IPv4 /24 | ≥5 | IPv6 不做网段判断；查询失败时放行，由 IP / 指纹层兜底 |

新增风控事件：`blocked_domain_burst`、`blocked_ua_burst`、`blocked_subnet_burst`。

### 数据校准

- 这次攻击 54 个 IP 没有集中在同一 /24：同 /24 最多 2 个账号。**/24 规则抓不到这波攻击**，只能防未来的代理池聚集。
- 真正有效的是域名和 UA：51 个 qwiklabs 会被域名规则立刻拦住；24 个账号复用同一 `Firefox/160.0`，UA 规则会在第 11 个时开始拦截。
- 全站每小时注册峰值只有 7，因此没有采用“全站每小时 ≥N”的规则，避免攻击时误伤所有正常注册。

### 验证

- 新增 `kinkora-mcp/tests/security/test_registration_burst_risk.py`，10 个用例全部通过（先红后绿）。
- 突增 SQL 已在生产库只读执行（`PREPARE` + 参数化），确认 Postgres 能正确推断 `$1..$4` 类型；24h 窗口实测能聚合出域名 / UA / /24 三个计数。
- 全量后端测试：508 passed、47 skipped、4 failed。4 个失败均为当前 HEAD 已有的 pricing / agent 用例，与本次改动无关：
  - `tests/pricing/test_wan_billing.py::test_normalize_billing_seconds_ceils_and_floors`
  - `tests/pricing/test_wan30_reference_billing.py::test_bug_repro_urls_only_undercharges_without_resolved_seconds`
  - `tests/pricing/test_wan30_reference_billing.py::test_resolve_writes_reference_video_seconds_from_urls`
  - `tests/agent/test_badcase_0921_fixes.py::TestAffordableSnapshotEconomyT2V::test_snapshot_includes_wan_t2v_when_balance_is_5`

### 注意

- `blocked_email_domains.txt` 是后端全局配置，所有复用 kinkora 的站点都会生效；这是有意的，实验域名在任何送额度的站点都不应放行。
- 阈值是模块常量，后续可按误伤情况调整；没有引入新的环境变量。
- 截止目前只改了工作区：未 commit、未 push、未部署。生产 `genjutsu-backend` 仍是 0/0。

## 剩余处置建议（未执行）

第 3、4 项已在上节落地；第 1、2 项按指示暂缓。以下是其余未执行项。

### 立即

1. **关掉 WaveSpeed 自动充值**，改成余额告警 + 手动充值（暂缓）。
2. **把 `DEFAULT_USER_CREDITS` 降到 0 或低于最便宜一单**；如果还要保留试用，改成“绑定支付方式后发放”（暂缓）。
3. 在规则部署前，**保持后端停用或只对白名单开放**，不要直接拉回 1/1。

### 短期

4. 注册强制要求设备指纹；无指纹一律 0 赠送（现在只做了 0 积分，仍会创建账号）。
5. 试用额度改成 **低于单次成本**（例如 3 秒 480p，或只给图片模型），确保“一个账号一单”不再划算。
6. 对 `video-edit` / `reference-to-video` 这类高成本模型，**要求有效订阅或最低充值**才可调用。

### 结构性

7. 新账号赠送改为**延迟发放**（注册 24h 后、且完成邮箱验证/支付验证再发），提高批量注册的时间成本。
8. 注册突增告警：secmon 已有全站小时爆发和 /24 聚集，可再加域名 / UA 维度与更灵敏阈值。
9. 复盘 `site_credit_grants` 和赠送逻辑，确认没有其他入口能凭空加金币；对这 51 个 qwiklabs 账号的未用余额做冻结/清零评估。
10. 如果 /24 仍被跨网段代理绕过，再引入 MaxMind GeoLite2-ASN，按真实 ASN 聚合。

## 复现用只读查询

```sql
-- 任务总量与模型分布
SELECT model_id, count(*), sum(credits_deducted)
FROM site_generations
WHERE created_at >= '2026-11-17'
GROUP BY model_id ORDER BY 2 DESC;

-- 注册域名分布
SELECT split_part(u.email, '@', 2) AS domain, count(*)
FROM user_profiles u
GROUP BY 1 ORDER BY 2 DESC;

-- 付费订阅
SELECT user_id, status, stripe_status, created_at
FROM site_subscriptions ORDER BY created_at DESC;
```

（执行方式：`ssh root@31.97.211.111` 后 `docker exec genjutsu-db-lyefif... psql -U genjutsu -d genjutsu`；本次全部为只读查询。）
