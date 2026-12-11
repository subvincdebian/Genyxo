output "configuration_endpoint" {
  value       = aws_elasticache_replication_group.this.configuration_endpoint_address
  description = "Cluster-mode configuration endpoint for Redis."
}

output "port" {
  value       = aws_elasticache_replication_group.this.port
  description = "TLS port for Redis Cluster."
}
