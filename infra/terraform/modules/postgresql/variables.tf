variable "name_prefix" {
  type        = string
  description = "Resource naming prefix."
}

variable "vpc_id" {
  type        = string
  description = "VPC ID for PostgreSQL deployment."
}

variable "private_subnet_ids" {
  type        = list(string)
  description = "Private subnet IDs for DB subnet group."
}

variable "allowed_security_group_ids" {
  type        = list(string)
  description = "Security group IDs allowed to connect to PostgreSQL on port 5432."
}

variable "kms_key_arn" {
  type        = string
  description = "KMS key ARN for storage, secrets, and Performance Insights encryption."
}

variable "monitoring_role_arn" {
  type        = string
  description = "IAM role ARN for RDS Enhanced Monitoring."
}

variable "engine_version" {
  type        = string
  description = "PostgreSQL engine version."
  default     = "16.4"
}

variable "instance_class" {
  type        = string
  description = "Instance class for the primary Multi-AZ PostgreSQL instance."
  default     = "db.r7g.xlarge"
}

variable "replica_instance_class" {
  type        = string
  description = "Instance class for PostgreSQL read replicas."
  default     = "db.r7g.large"
}

variable "allocated_storage_gb" {
  type        = number
  description = "Initial allocated storage in GB."
  default     = 200
}

variable "max_allocated_storage_gb" {
  type        = number
  description = "Maximum autoscaled storage in GB."
  default     = 2000
}

variable "db_name" {
  type        = string
  description = "Initial database name."
  default     = "genyxo"
}

variable "master_username" {
  type        = string
  description = "Master database username."
  default     = "genyxo_admin"
}

variable "backup_retention_days" {
  type        = number
  description = "Automated PITR backup retention period in days (supports RPO < 5 min)."
  default     = 35
}

variable "read_replica_count" {
  type        = number
  description = "Number of PostgreSQL read replicas."
  default     = 2
}

variable "tags" {
  type        = map(string)
  description = "Common tags applied to PostgreSQL resources."
  default     = {}
}
