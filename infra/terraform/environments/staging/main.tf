terraform {
  required_version = ">= 1.9.0"

  backend "s3" {
    bucket         = "genyxo-terraform-state-staging"
    key            = "staging/terraform.tfstate"
    region         = "eu-central-1"
    dynamodb_table = "genyxo-terraform-locks-staging"
    encrypt        = true
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}

provider "aws" {
  region = var.region
}

locals {
  name_prefix = "genyxo-staging"
  common_tags = {
    Project     = "Genyxo"
    Environment = "staging"
    ManagedBy   = "Terraform"
  }
}

module "kms" {
  source       = "../../modules/kms"
  name_prefix  = local.name_prefix
  region       = var.region
  multi_region = false
  tags         = local.common_tags
}

module "eks" {
  source             = "../../modules/kubernetes"
  cluster_name       = "${local.name_prefix}-eks"
  vpc_id             = var.vpc_id
  vpc_cidr           = var.vpc_cidr
  private_subnet_ids = var.private_subnet_ids
  kms_key_arn        = module.kms.key_arn
  desired_nodes      = 2
  min_nodes          = 2
  max_nodes          = 6
  tags               = local.common_tags
}

module "postgresql" {
  source                     = "../../modules/postgresql"
  name_prefix                = local.name_prefix
  vpc_id                     = var.vpc_id
  private_subnet_ids         = var.private_subnet_ids
  allowed_security_group_ids = var.eks_node_security_group_ids
  kms_key_arn                = module.kms.key_arn
  monitoring_role_arn        = var.rds_monitoring_role_arn
  instance_class             = "db.r7g.large"
  read_replica_count         = 1
  backup_retention_days      = 14
  tags                       = local.common_tags
}

module "redis" {
  source                     = "../../modules/redis"
  name_prefix                = local.name_prefix
  vpc_id                     = var.vpc_id
  private_subnet_ids         = var.private_subnet_ids
  allowed_security_group_ids = var.eks_node_security_group_ids
  kms_key_arn                = module.kms.key_arn
  auth_token                 = var.redis_auth_token
  node_type                  = "cache.t4g.medium"
  num_shards                 = 1
  replicas_per_shard         = 1
  tags                       = local.common_tags
}
