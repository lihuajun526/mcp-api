-- ---------------------------------------------------------------------
-- 新增产品时光机接口定价（PROVIDER=SIF）
-- 编码与工具公开名一致：product_time_machine
-- ---------------------------------------------------------------------
INSERT INTO sdx_api_endpoint_pricing (code, name, description, credits_per_call, status, updated_at) VALUES
  ('product_time_machine', '产品时光机', '按关键词回溯历史月份的商品销量、流量来源与上架信息', 1, 'online', NOW())
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  description = VALUES(description),
  credits_per_call = VALUES(credits_per_call),
  status = VALUES(status),
  updated_at = VALUES(updated_at);
