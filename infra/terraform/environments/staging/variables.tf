variable "region" {
  type        = string
  description = "AWS region for staging environment."
  default     = "eu-central-1"
}

variable "vpc_id" {
  type        = string
  description = "Staging VPC ID."
}

variable "vpc_cidr" {
  type        = string
  description = "Staging VPC CIDR."
  default     = "10.20.0.0/16"
}

variable "private_subnet_ids" {
  type        = list(string)
  description = "Private subnet IDs for staging EKS and data stores."
}

variable "eks_node_security_group_ids" {
  type        = list(string)
  description = "EKS worker node security groups."
}

variable "rds_monitoring_role_arn" {
  type        = string
  description = "IAM role ARN for RDS Enhanced Monitoring."
}

variable "redis_auth_token" {
  type        = string
  sensitive   = true
  description = "Staging Redis AUTH token."
}
