resource "grafana_dashboard" "production_observability" {
  folder      = "endless-codex"
  overwrite   = false
  config_json = file("${path.module}/production-observability.json")
  lifecycle { prevent_destroy = true }
}
