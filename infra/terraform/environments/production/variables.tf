variable "primary_region" {
  type        = string
  description = "Primary AWS region."
  default     = "eu-central-1"
}

variable "dr_region" {
  type        = string
  description = "Disaster recovery AWS region."
  default     = "us-east-1"
}

variable "primary_vpc_id" {
  type        = string
  description = "Primary region VPC ID."
}

variable "primary_vpc_cidr" {
  type        = string
  description = "Primary region VPC CIDR."
  default     = "10.10.0.0/16"
}

variable "primary_private_subnet_ids" {
  type        = list(string)
  description = "Primary region private subnet IDs across >= 3 AZs."
}

variable "eks_node_security_group_ids" {
  type        = list(string)
  description = "Security group IDs of EKS worker nodes allowed to access DB/Redis."
}

variable "rds_monitoring_role_arn" {
  type        = string
  description = "IAM role ARN for RDS Enhanced Monitoring."
}

variable "redis_auth_token" {
  type        = string
  sensitive   = true
  description = "Redis AUTH token injected via TF_VAR_redis_auth_token from Vault/Secrets Manager."
}

variable "clickhouse_allowed_cidrs" {
  type = list(object({
    cidr        = string
    description = string
  }))
  description = "Allowed CIDRs for ClickHouse Cloud ingress."
}

variable "cloudflare_zone_id" {
  type        = string
  description = "Cloudflare Zone ID for genyxo.com."
}

variable "admin_allowed_cidrs" {
  type        = list(string)
  description = "Corporate VPN/bastion CIDRs permitted to reach /admin."
  default     = ["10.10.0.0/16"]
}

variable "eks_oidc_provider_arn" {
  type        = string
  description = "EKS OIDC IAM provider ARN for External Secrets Operator IRSA."
}
