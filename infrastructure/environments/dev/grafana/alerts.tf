# Use an existing Discord destination; never replace the shared notification policy.
resource "grafana_rule_group" "operations" {
  count            = var.alerts_enabled ? 1 : 0
  name             = "endless-codex-${local.metric_env}-operations"
  folder_uid       = var.folder_uid
  interval_seconds = 60
  dynamic "rule" {
    for_each = var.alert_rules
    content {
      name           = rule.key
      condition      = "B"
      for            = rule.value.duration
      no_data_state  = "NoData"
      exec_err_state = "Error"
      annotations    = { summary = rule.value.summary }
      labels         = { service = "endless-codex", environment = local.metric_env, severity = rule.value.severity }
      data {
        ref_id         = "A"
        datasource_uid = var.prometheus_uid
        relative_time_range {
          from = 300
          to   = 0
        }
        model = jsonencode({ refId = "A", expr = rule.value.expr, instant = true, range = false, datasource = { type = "prometheus", uid = var.prometheus_uid } })
      }
      data {
        ref_id         = "B"
        datasource_uid = "__expr__"
        relative_time_range {
          from = 0
          to   = 0
        }
        model = jsonencode({ refId = "B", type = "threshold", expression = "A", datasource = { type = "__expr__", uid = "__expr__" }, conditions = [{ evaluator = { type = "gt", params = [0.5] }, operator = { type = "and" }, query = { params = ["B"] }, reducer = { type = "last", params = [] }, type = "query" }] })
      }
      notification_settings {
        contact_point = var.discord_contact_point
      }
      is_paused = true
    }
  }
  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = length(var.alert_rules) > 0 && length(var.folder_uid) > 0 && length(var.prometheus_uid) > 0 && length(var.discord_contact_point) > 0
      error_message = "Provide reviewed queries, thresholds, folder, datasource and existing Discord destination. Initial alerts are paused."
    }
  }
}
