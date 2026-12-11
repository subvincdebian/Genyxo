output "primary_endpoint" {
  value       = aws_db_instance.primary.address
  description = "Writer endpoint of the Multi-AZ PostgreSQL primary instance."
}

output "read_replica_endpoints" {
  value       = [for r in aws_db_instance.read_replica : r.address]
  description = "List of PostgreSQL read replica endpoints."
}

output "master_user_secret_arn" {
  value       = aws_db_instance.primary.master_user_secret[0].secret_arn
  description = "AWS Secrets Manager ARN containing the managed master password."
}
