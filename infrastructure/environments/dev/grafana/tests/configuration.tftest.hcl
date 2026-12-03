mock_provider "grafana" {}
run "defaults_disabled" {
  command = plan
  assert {
    condition     = length(grafana_dashboard.operations) == 0 && length(grafana_rule_group.operations) == 0
    error_message = "Grafana must default to no changes."
  }
}
run "reviewed_dashboard_and_paused_alert" {
  command = plan
  variables {
    dashboard_enabled     = true
    dashboard_uid         = "synthetic-dashboard"
    folder_uid            = "synthetic-folder"
    prometheus_uid        = "synthetic-prometheus"
    alerts_enabled        = true
    discord_contact_point = "synthetic-discord"
    alert_rules           = { synthetic = { expr = "vector(0)", summary = "Synthetic test only", severity = "warning" } }
  }
  assert {
    condition     = length(grafana_dashboard.operations) == 1 && length(grafana_rule_group.operations) == 1
    error_message = "Reviewed inputs should produce one dashboard and one rule group."
  }
}
