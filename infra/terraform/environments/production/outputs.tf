output "eks_cluster_endpoint" {
  value       = module.eks_primary.cluster_endpoint
  description = "Primary EKS private API endpoint."
}

output "postgresql_primary_endpoint" {
  value       = module.postgresql_primary.primary_endpoint
  description = "Primary Multi-AZ PostgreSQL writer endpoint."
}

output "postgresql_read_replica_endpoints" {
  value       = module.postgresql_primary.read_replica_endpoints
  description = "PostgreSQL read replica endpoints."
}

output "redis_endpoint" {
  value       = module.redis_primary.configuration_endpoint
  description = "Redis Cluster TLS configuration endpoint."
}

output "media_bucket_arn" {
  value       = module.storage_media.bucket_arn
  description = "KMS-encrypted S3 media bucket ARN."
}
