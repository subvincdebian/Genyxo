terraform {
  required_version = ">= 1.9.0"

  backend "s3" {
    bucket         = "genyxo-terraform-state-prod"
    key            = "production/terraform.tfstate"
    region         = "eu-central-1"
    dynamodb_table = "genyxo-terraform-locks-prod"
    encrypt        = true
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 4.45"
    }
    clickhouse = {
      source  = "ClickHouse/clickhouse"
      version = "~> 1.0"
    }
    helm = {
      source  = "hashicorp/helm"
      version = "~> 2.16"
    }
  }
}

provider "aws" {
  region = var.primary_region
}

provider "aws" {
  alias  = "dr"
  region = var.dr_region
}

locals {
  name_prefix = "genyxo-prod"
  common_tags = {
    Project     = "Genyxo"
    Environment = "production"
    ManagedBy   = "Terraform"
    Compliance  = "SOC2-Type-II"
  }
}

module "kms_primary" {
  source      = "../../modules/kms"
  name_prefix = "${local.name_prefix}-${var.primary_region}"
  region      = var.primary_region
  tags        = local.common_tags
}

module "eks_primary" {
  source             = "../../modules/kubernetes"
  cluster_name       = "${local.name_prefix}-eks-${var.primary_region}"
  vpc_id             = var.primary_vpc_id
  vpc_cidr           = var.primary_vpc_cidr
  private_subnet_ids = var.primary_private_subnet_ids
  kms_key_arn        = module.kms_primary.key_arn
  tags               = local.common_tags
}

module "postgresql_primary" {
  source                     = "../../modules/postgresql"
  name_prefix                = "${local.name_prefix}-${var.primary_region}"
  vpc_id                     = var.primary_vpc_id
  private_subnet_ids         = var.primary_private_subnet_ids
  allowed_security_group_ids = var.eks_node_security_group_ids
  kms_key_arn                = module.kms_primary.key_arn
  monitoring_role_arn        = var.rds_monitoring_role_arn
  read_replica_count         = 2
  tags                       = local.common_tags
}

module "redis_primary" {
  source                     = "../../modules/redis"
  name_prefix                = "${local.name_prefix}-${var.primary_region}"
  vpc_id                     = var.primary_vpc_id
  private_subnet_ids         = var.primary_private_subnet_ids
  allowed_security_group_ids = var.eks_node_security_group_ids
  kms_key_arn                = module.kms_primary.key_arn
  auth_token                 = var.redis_auth_token
  tags                       = local.common_tags
}

module "clickhouse_analytics" {
  source        = "../../modules/clickhouse"
  name_prefix   = local.name_prefix
  region        = var.primary_region
  allowed_cidrs = var.clickhouse_allowed_cidrs
}

module "storage_media" {
  source        = "../../modules/storage"
  name_prefix   = local.name_prefix
  bucket_suffix = "media-assets"
  kms_key_arn   = module.kms_primary.key_arn
  tags          = local.common_tags
}

module "storage_backups" {
  source        = "../../modules/storage"
  name_prefix   = local.name_prefix
  bucket_suffix = "dr-backups"
  kms_key_arn   = module.kms_primary.key_arn
  tags          = local.common_tags
}

module "cloudflare_waf" {
  source              = "../../modules/cloudflare-waf"
  name_prefix         = local.name_prefix
  zone_id             = var.cloudflare_zone_id
  admin_allowed_cidrs = var.admin_allowed_cidrs
}

module "external_secrets" {
  source              = "../../modules/external-secrets"
  name_prefix         = local.name_prefix
  oidc_provider_arn   = var.eks_oidc_provider_arn
  oidc_issuer_host    = replace(module.eks_primary.oidc_issuer_url, "https://", "")
  allowed_secret_arns = [module.postgresql_primary.master_user_secret_arn]
  kms_key_arn         = module.kms_primary.key_arn
  tags                = local.common_tags
}
