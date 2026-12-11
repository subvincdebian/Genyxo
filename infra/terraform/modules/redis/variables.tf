variable "name_prefix" {
  type        = string
  description = "Resource naming prefix."
}

variable "vpc_id" {
  type        = string
  description = "VPC ID for Redis Cluster."
}

variable "private_subnet_ids" {
  type        = list(string)
  description = "Private subnet IDs for ElastiCache subnet group."
}

variable "allowed_security_group_ids" {
  type        = list(string)
  description = "Security group IDs allowed to reach Redis on port 6379."
}

variable "kms_key_arn" {
  type        = string
  description = "KMS key ARN for at-rest encryption."
}

variable "auth_token" {
  type        = string
  sensitive   = true
  description = "Redis AUTH token sourced from Secrets Manager / External Secrets."
}

variable "engine_version" {
  type        = string
  description = "Redis engine version."
  default     = "7.1"
}

variable "node_type" {
  type        = string
  description = "ElastiCache node type."
  default     = "cache.r7g.large"
}

variable "num_shards" {
  type        = number
  description = "Number of Redis cluster shards."
  default     = 3
}

variable "replicas_per_shard" {
  type        = number
  description = "Number of read replicas per shard."
  default     = 1
}

variable "tags" {
  type        = map(string)
  description = "Common tags applied to Redis resources."
  default     = {}
}
