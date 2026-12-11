terraform {
  required_version = ">= 1.9.0"

  required_providers {
    clickhouse = {
      source  = "ClickHouse/clickhouse"
      version = "~> 1.0"
    }
  }
}

resource "clickhouse_service" "analytics" {
  name           = "${var.name_prefix}-analytics"
  cloud_provider = var.cloud_provider
  region         = var.region
  tier           = var.tier
  idle_scaling   = false

  min_total_memory_gb = var.min_total_memory_gb
  max_total_memory_gb = var.max_total_memory_gb
  password_hash       = var.password_hash

  ip_access = [
    for entry in var.allowed_cidrs : {
      source      = entry.cidr
      description = entry.description
    }
  ]
}
