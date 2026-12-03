locals {
  base_panels = [
    {
      title = "Observed HTTP requests / second"
      expr  = "endless_codex:http_requests_per_second:rate5m{ec_env=\"${local.metric_env}\"}"
      unit  = "reqps"
    },
    {
      title = "Observed server errors / second"
      expr  = "endless_codex:http_server_errors_per_second:rate5m{ec_env=\"${local.metric_env}\"}"
      unit  = "reqps"
    },
    {
      title = "Observed HTTP p95 duration"
      expr  = "endless_codex:http_request_duration_ms:p95_5m{ec_env=\"${local.metric_env}\"}"
      unit  = "ms"
    },
    {
      title = "Observed cancellations / second"
      expr  = "endless_codex:http_cancellations_per_second:rate5m{ec_env=\"${local.metric_env}\"}"
      unit  = "reqps"
    }
  ]
  panels = concat(local.base_panels, [for k in sort(keys(var.extra_panels)) : var.extra_panels[k]])
}
resource "grafana_dashboard" "operations" {
  count     = var.dashboard_enabled ? 1 : 0
  folder    = var.folder_uid
  overwrite = false
  config_json = jsonencode({
    uid           = var.dashboard_uid
    title         = "Endless Codex - ${local.metric_env} operations"
    tags          = ["endless-codex", local.metric_env]
    schemaVersion = 39
    timezone      = "utc"
    refresh       = "1m"
    time          = { from = "now-6h", to = "now" }
    panels = [for i, p in local.panels : {
      id          = i + 1
      title       = p.title
      type        = "timeseries"
      gridPos     = { x = (i % 2) * 12, y = floor(i / 2) * 8, w = 12, h = 8 }
      datasource  = { type = "prometheus", uid = var.prometheus_uid }
      targets     = [{ refId = "A", expr = p.expr, datasource = { type = "prometheus", uid = var.prometheus_uid } }]
      fieldConfig = { defaults = { unit = p.unit }, overrides = [] }
    }]
  })
  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = length(var.dashboard_uid) > 0 && length(var.folder_uid) > 0 && length(var.prometheus_uid) > 0
      error_message = "Review the existing dashboard inventory, folder and datasource before enabling."
    }
  }
}
