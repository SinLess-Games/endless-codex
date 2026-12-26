# The zone has one rate-limit entrypoint; production owns it for both hostnames.
# Existing rules must be imported and preserved. Thresholds and plan quotas are not assumed.
resource "cloudflare_ruleset" "edge_rate" {
  count   = var.environment == "prod" && var.settings.edge_rate_limit ? 1 : 0
  zone_id = var.settings.zone_id
  name    = "Endless Codex zone rate limits"
  kind    = "zone"
  phase   = "http_ratelimit"
  rules   = var.settings.edge_rate_rules
  lifecycle { prevent_destroy = true }
}
