---
lang: hcl
docs: Terraform CLI | https://developer.hashicorp.com/terraform/cli/commands
docs: Terraform language | https://developer.hashicorp.com/terraform/language
docs: OpenTofu | https://opentofu.org/docs/
---
Terraform 1.9+ (the same commands work with OpenTofu: replace terraform with tofu). Commands are for copying.

## Workflow

### The core loop
```shell
terraform init                     # download providers and modules
terraform fmt -recursive
terraform validate
terraform plan -out=tfplan
terraform apply tfplan
terraform destroy                  # removes everything in the state
```

### Plan and apply options
```shell
terraform plan -var="region=eu-west-1" -var-file=prod.tfvars
terraform apply -target=aws_instance.web          # only this (use sparingly)
terraform apply -replace=aws_instance.web         # force recreate
terraform plan -refresh-only                      # see drift
terraform apply -auto-approve                     # CI only
terraform init -upgrade                           # newer provider versions
```

### Workspaces and output
```shell
terraform workspace new staging
terraform workspace select prod
terraform output
terraform output -raw db_endpoint
terraform console                  # try expressions
terraform graph | dot -Tsvg > graph.svg
```

## State

### Inspect and change state
```shell
terraform state list
terraform state show aws_s3_bucket.assets
terraform state mv aws_instance.web module.web.aws_instance.this
terraform state rm aws_instance.legacy           # forget, do not destroy
terraform force-unlock <lock-id>
```

### Remote state backend
```
terraform {
  required_version = ">= 1.9"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
  backend "s3" {
    bucket       = "acme-tf-state"
    key          = "shop/prod.tfstate"
    region       = "eu-west-1"
    use_lockfile = true      # S3 native locking (1.10+)
    encrypt      = true
  }
}
```

### Import existing resources and move code
```
import {
  to = aws_s3_bucket.assets
  id = "acme-assets"
}
moved {
  from = aws_instance.web
  to   = module.web.aws_instance.this
}
removed {
  from = aws_instance.legacy
  lifecycle { destroy = false }
}
```

## Language

### Provider, variables and outputs
```
provider "aws" {
  region = var.region
  default_tags { tags = { project = "shop", env = var.env } }
}

variable "region" {
  type    = string
  default = "eu-west-1"
}
variable "env" {
  type = string
  validation {
    condition     = contains(["dev", "prod"], var.env)
    error_message = "env must be dev or prod."
  }
}
variable "db_password" {
  type      = string
  sensitive = true
}

output "bucket_arn" { value = aws_s3_bucket.assets.arn }
```

### Resources, data sources and locals
```
data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"]
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }
}

locals {
  name = "shop-${var.env}"
}

resource "aws_instance" "web" {
  ami           = data.aws_ami.ubuntu.id
  instance_type = var.env == "prod" ? "t3.medium" : "t3.micro"
  tags          = { Name = local.name }
  lifecycle {
    create_before_destroy = true
    ignore_changes        = [tags["LastDeployed"]]
  }
}
```

### count and for_each
```
resource "aws_s3_bucket" "logs" {
  count  = var.env == "prod" ? 1 : 0          # optional resource
  bucket = "${local.name}-logs"
}

resource "aws_iam_user" "team" {
  for_each = toset(["ada", "lin", "grace"])
  name     = each.key
}

resource "aws_security_group_rule" "in" {
  for_each          = { http = 80, https = 443 }
  type              = "ingress"
  from_port         = each.value
  to_port           = each.value
  protocol          = "tcp"
  cidr_blocks       = ["0.0.0.0/0"]
  security_group_id = aws_security_group.web.id
}
```

### Expressions and functions
```
names    = [for u in var.users : upper(u.name) if u.active]
by_name  = { for u in var.users : u.name => u.email }
all_ids  = aws_instance.web[*].id
merged   = merge(local.common_tags, { Role = "web" })
joined   = join(",", var.cidrs)
cidr     = cidrsubnet("10.0.0.0/16", 8, 2)       # 10.0.2.0/24
json     = jsonencode({ a = 1 })
file_txt = templatefile("${path.module}/init.sh.tftpl", { port = 8080 })
safe     = try(var.config.optional_key, "default")
```

### Dynamic blocks
```
resource "aws_security_group" "web" {
  name = "web"
  dynamic "ingress" {
    for_each = var.ports
    content {
      from_port   = ingress.value
      to_port     = ingress.value
      protocol    = "tcp"
      cidr_blocks = ["0.0.0.0/0"]
    }
  }
}
```

### Modules
```
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 5.0"
  name    = local.name
  cidr    = "10.0.0.0/16"
  azs     = ["eu-west-1a", "eu-west-1b"]
}

module "web" {
  source    = "./modules/web"
  subnet_id = module.vpc.private_subnets[0]
}
```

### Environment variables
```shell
export TF_VAR_db_password='s3cret'    # sets var.db_password
export TF_LOG=DEBUG                   # verbose logs
export TF_CLI_ARGS_plan="-parallelism=20"
```

## Validation and testing

### Variable validation, preconditions and checks
```
variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be dev, staging or prod."
  }
}

resource "aws_instance" "api" {
  instance_type = var.instance_type
  lifecycle {
    precondition {
      condition     = var.environment != "prod" || startswith(var.instance_type, "m")
      error_message = "prod needs an m-family instance."
    }
  }
}

check "health" {                 # warns, does not block the apply
  data "http" "api" { url = "https://${aws_lb.api.dns_name}/actuator/health" }
  assert {
    condition     = data.http.api.status_code == 200
    error_message = "API health check failed."
  }
}
```

### terraform test
Files ending .tftest.hcl in tests/; command = plan keeps the test from creating anything.
```
# tests/naming.tftest.hcl
variables { environment = "dev" }
run "bucket_name_has_env" {
  command = plan
  assert {
    condition     = startswith(aws_s3_bucket.logs.bucket, "dev-")
    error_message = "bucket name must start with the environment."
  }
}
# terraform test
# terraform test -filter=tests/naming.tftest.hcl
```

### Lint and scan
```
terraform fmt -recursive -check      # CI: fail on unformatted files
terraform validate
tflint --init && tflint --recursive
trivy config .                        # misconfigurations (replaces tfsec)
checkov -d .
```

## Lifecycle and dependencies

### lifecycle options
```
resource "aws_instance" "api" {
  lifecycle {
    create_before_destroy = true          # new one first (no gap)
    prevent_destroy       = true          # plan fails if this would be destroyed
    ignore_changes        = [tags["LastDeployed"], user_data]
    replace_triggered_by  = [terraform_data.release.output]
  }
}
resource "terraform_data" "release" { input = var.release_version }
```

### Explicit dependencies and sensitive values
```
resource "aws_ecs_service" "api" {
  depends_on = [aws_iam_role_policy.api]   # only when Terraform cannot infer it
}
variable "db_password" {
  type      = string
  sensitive = true                          # hidden in plan output (still in state)
  ephemeral = true                          # never stored in state or plan (1.10+)
}
output "db_endpoint" { value = aws_db_instance.main.endpoint }
```

## Troubleshooting

### Plan says it will replace something
Look for "forces replacement" in the plan; a renamed resource address needs a moved block, not a destroy.
```
terraform plan -out=tf.plan && terraform show -json tf.plan | jq '.resource_changes[] | select(.change.actions | index("delete")) | .address'
terraform plan -refresh-only           # show drift between state and reality
terraform apply -refresh-only          # accept the drift into state
terraform state show aws_instance.api
terraform providers lock -platform=linux_amd64 -platform=darwin_arm64   # lock file for every OS
```

### State lock and stuck runs
force-unlock is only safe when you are sure no other apply is running.
```
terraform plan -lock-timeout=5m
terraform force-unlock 3f1c2e4a-...
terraform state pull > backup.tfstate   # take a copy before any state surgery
terraform state rm module.old.aws_s3_bucket.logs   # forget, do not destroy
```

### Logs and the console
```
TF_LOG=DEBUG TF_LOG_PATH=tf.log terraform plan
TF_LOG_PROVIDER=TRACE terraform apply
terraform console                       # try expressions: cidrsubnet("10.0.0.0/16", 8, 2)
echo 'jsondecode(file("config.json")).region' | terraform console
terraform graph -type=plan | dot -Tsvg > graph.svg
```

## Providers and auth

### AWS provider settings
```
provider "aws" {
  region = "us-east-1"
  assume_role { role_arn = "arn:aws:iam::444455556666:role/Terraform" }
  default_tags { tags = { team = "shop", managed_by = "terraform" } }
}
provider "aws" {
  alias  = "eu"
  region = "eu-west-1"
}
resource "aws_s3_bucket" "replica" {
  provider = aws.eu
  bucket   = "shop-replica"
}
```

### Credentials from the environment
```
AWS_PROFILE=deploy-prod terraform plan
export TF_VAR_db_password="$(aws secretsmanager get-secret-value --secret-id prod/db --query SecretString -o text)"
export TF_CLI_ARGS_plan="-parallelism=20"
export TF_PLUGIN_CACHE_DIR="$HOME/.terraform.d/plugin-cache"   # share providers between projects
```
