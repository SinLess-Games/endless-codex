terraform {
  required_version = "= 1.16.4"
  required_providers {
    grafana = {
      source  = "grafana/grafana"
      version = "= 4.14.0"
    }
  }
}
provider "grafana" {}
locals {
  metric_env = "development"
}
