output "eks_cluster_endpoint" {
  value       = module.eks.cluster_endpoint
  description = "Staging EKS private API endpoint."
}

output "postgresql_primary_endpoint" {
  value       = module.postgresql.primary_endpoint
  description = "Staging PostgreSQL primary endpoint."
}
