locals {
  prefix   = var.environment == "dev" ? "endless-codex-dev" : "endless-codex"
  hostname = var.environment == "dev" ? "dev.endless-codex.com" : "endless-codex.com"
}
resource "cloudflare_queue" "jobs" {
  count      = var.settings.jobs ? 1 : 0
  account_id = var.account_id
  queue_name = "${local.prefix}-jobs"
  settings = {
    delivery_delay           = 0
    message_retention_period = 86400
  }
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_queue" "jobs_dlq" {
  count      = var.settings.jobs ? 1 : 0
  account_id = var.account_id
  queue_name = "${local.prefix}-jobs-dlq"
  settings = {
    delivery_delay           = 0
    message_retention_period = 86400
  }
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_r2_bucket" "backup" {
  count        = var.settings.backup ? 1 : 0
  account_id   = var.account_id
  name         = "endless-codex-backup-${var.environment}"
  jurisdiction = "default"
  lifecycle { prevent_destroy = true }
}
# Apply only after the backup producer, independent copy, deletion handling and recovery tests are approved.
resource "cloudflare_r2_bucket_lifecycle" "backup" {
  count        = var.settings.backup_retention ? 1 : 0
  account_id   = var.account_id
  bucket_name  = cloudflare_r2_bucket.backup[0].name
  jurisdiction = "default"
  rules = [
    {
      id                        = "daily-30-days"
      enabled                   = true
      conditions                = { prefix = "daily/" }
      delete_objects_transition = { condition = { type = "Age", max_age = 2592000 } }
    },
    {
      id                        = "snapshot-7-days"
      enabled                   = true
      conditions                = { prefix = "snapshots/" }
      delete_objects_transition = { condition = { type = "Age", max_age = 604800 } }
    }
  ]
}
# Only dev gets an Access app. No everyone/bypass rule. Existing group and service-token IDs only.
resource "cloudflare_zero_trust_access_application" "dev" {
  count                      = var.environment == "dev" && var.settings.access ? 1 : 0
  account_id                 = var.account_id
  name                       = "Endless Codex development"
  domain                     = local.hostname
  type                       = "self_hosted"
  session_duration           = "24h"
  app_launcher_visible       = false
  http_only_cookie_attribute = true
  policies = concat(
    [{
      name       = "Authorized developers and testers"
      decision   = "allow"
      precedence = 1
      include    = [for id in var.settings.access_group_ids : { group = { id = id } }]
    }],
    length(var.settings.access_service_token_ids) > 0 ? [{
      name       = "Authorized automation"
      decision   = "non_identity"
      precedence = 2
      include    = [for id in var.settings.access_service_token_ids : { service_token = { token_id = id } }]
    }] : []
  )
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_ai_gateway" "app" {
  count                      = var.settings.ai_gateway ? 1 : 0
  account_id                 = var.account_id
  id                         = "endless-codex-${var.environment}"
  authentication             = true
  collect_logs               = false
  cache_ttl                  = 0
  cache_invalidate_on_update = true
  rate_limiting_interval     = 0
  rate_limiting_limit        = 0
  lifecycle { prevent_destroy = true }
}
# Single zone owner: production root only. Import existing records before applying.
resource "cloudflare_dns_record" "integration" {
  for_each = var.environment == "prod" ? var.settings.dns : {}
  zone_id  = var.settings.zone_id
  name     = each.value.name
  type     = each.value.type
  content  = each.value.content
  ttl      = each.value.ttl
  priority = each.value.priority
  proxied  = false
  lifecycle { prevent_destroy = true }
}
# This is the entire zone custom-rules entrypoint, not an append-only rule.
resource "cloudflare_ruleset" "custom" {
  count   = var.environment == "prod" && var.settings.waf ? 1 : 0
  zone_id = var.settings.zone_id
  name    = "Endless Codex zone custom rules"
  kind    = "zone"
  phase   = "http_request_firewall_custom"
  rules   = var.settings.waf_rules
  lifecycle { prevent_destroy = true }
}
