variable "dashboard_enabled" {
  type    = bool
  default = false
}
variable "dashboard_uid" {
  type    = string
  default = ""
}
variable "folder_uid" {
  type    = string
  default = ""
}
variable "prometheus_uid" {
  type    = string
  default = ""
}
variable "extra_panels" {
  description = "Reviewed PromQL queries for cost, backups, queues, AI and other metrics actually available in this environment."
  type = map(object({
    title = string
    expr  = string
    unit  = optional(string, "short")
  }))
  default = {}
}
variable "alerts_enabled" {
  type    = bool
  default = false
}
variable "alert_rules" {
  description = "Reviewed instant PromQL expressions that return 1 for firing and 0 for healthy, with a real threshold and environment selector."
  type = map(object({
    expr     = string
    summary  = string
    severity = string
    duration = optional(string, "5m")
  }))
  default = {}
}
variable "discord_contact_point" {
  description = "Existing, verified Discord contact point name; never put a webhook URL here."
  type        = string
  default     = ""
}
