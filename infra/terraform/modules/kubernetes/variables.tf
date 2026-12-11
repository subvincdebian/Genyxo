variable "cluster_name" {
  type        = string
  description = "Name of the managed Kubernetes (EKS) cluster."
}

variable "kubernetes_version" {
  type        = string
  description = "Kubernetes control plane version."
  default     = "1.31"
}

variable "vpc_id" {
  type        = string
  description = "VPC ID where the cluster is deployed."
}

variable "vpc_cidr" {
  type        = string
  description = "VPC CIDR block for least-privilege egress rules."
}

variable "private_subnet_ids" {
  type        = list(string)
  description = "List of private subnet IDs spanning >= 3 AZs."
}

variable "kms_key_arn" {
  type        = string
  description = "KMS key ARN for envelope encryption of Kubernetes Secrets, EBS, and CloudWatch logs."
}

variable "node_instance_types" {
  type        = list(string)
  description = "EC2 instance types for the managed node group."
  default     = ["m7i.xlarge"]
}

variable "desired_nodes" {
  type        = number
  description = "Desired number of worker nodes."
  default     = 3
}

variable "min_nodes" {
  type        = number
  description = "Minimum number of worker nodes."
  default     = 3
}

variable "max_nodes" {
  type        = number
  description = "Maximum number of worker nodes."
  default     = 12
}

variable "tags" {
  type        = map(string)
  description = "Common tags applied to Kubernetes resources."
  default     = {}
}
