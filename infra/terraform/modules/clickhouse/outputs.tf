output "service_id" {
  value       = clickhouse_service.analytics.id
  description = "ClickHouse Cloud service ID."
}

output "endpoints" {
  value       = clickhouse_service.analytics.endpoints
  description = "TLS-enabled ClickHouse native and HTTPS endpoints."
}
