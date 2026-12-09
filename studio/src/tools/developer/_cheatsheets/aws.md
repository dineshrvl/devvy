---
lang: shell
docs: AWS CLI v2 reference | https://awscli.amazonaws.com/v2/documentation/api/latest/reference/index.html
docs: AWS CLI user guide | https://docs.aws.amazon.com/cli/latest/userguide/
---
AWS CLI v2, common commands only. Commands are for copying. --query uses JMESPath; -o table, json, text or yaml sets the output.

## Setup and identity

### Sign in and profiles
```
aws configure sso                        # IAM Identity Center (recommended)
aws sso login --profile dev
aws configure --profile legacy           # access keys
export AWS_PROFILE=dev AWS_REGION=eu-west-1
aws sts get-caller-identity              # who am I
aws configure list-profiles
```

### Assume a role
```
aws sts assume-role --role-arn arn:aws:iam::123456789012:role/Deploy --role-session-name ci \
  --query Credentials --output json
```

### Output and filtering
```
aws ec2 describe-instances --query 'Reservations[].Instances[].{id:InstanceId,state:State.Name,type:InstanceType}' -o table
aws ec2 describe-regions --query 'Regions[].RegionName' -o text
aws iam list-users --no-paginate --query 'Users[?starts_with(UserName, `ci-`)].UserName'
```

## S3

### Buckets and objects
```
aws s3 ls
aws s3 ls s3://acme-assets/images/ --recursive --human-readable --summarize
aws s3 mb s3://acme-new-bucket --region eu-west-1
aws s3 cp report.pdf s3://acme-assets/reports/
aws s3 cp s3://acme-assets/reports/report.pdf .
aws s3 rm s3://acme-assets/tmp/ --recursive
```

### Sync and share
```
aws s3 sync ./dist s3://acme-site --delete --cache-control "max-age=300"
aws s3 sync s3://acme-assets ./backup --exclude "*" --include "*.json"
aws s3 presign s3://acme-assets/reports/report.pdf --expires-in 3600
aws s3api head-object --bucket acme-assets --key reports/report.pdf
```

## Compute

### EC2
```
aws ec2 describe-instances --filters Name=instance-state-name,Values=running
aws ec2 start-instances --instance-ids i-0abc123
aws ec2 stop-instances --instance-ids i-0abc123
aws ec2 describe-security-groups --group-ids sg-0abc123
aws ssm start-session --target i-0abc123     # shell without SSH (Session Manager)
```

### Lambda
```
aws lambda list-functions --query 'Functions[].FunctionName'
aws lambda invoke --function-name resize --payload '{"key":"a.png"}' --cli-binary-format raw-in-base64-out out.json
aws lambda update-function-code --function-name resize --zip-file fileb://function.zip
aws lambda update-function-configuration --function-name resize --environment 'Variables={LOG_LEVEL=debug}'
```

### ECS and ECR
```
aws ecr get-login-password | docker login --username AWS --password-stdin 123456789012.dkr.ecr.eu-west-1.amazonaws.com
aws ecs list-services --cluster prod
aws ecs update-service --cluster prod --service web --force-new-deployment
aws ecs execute-command --cluster prod --task <task-id> --container web --interactive --command sh
```

### EKS
```
aws eks list-clusters
aws eks update-kubeconfig --name prod --region eu-west-1
```

## Logs, secrets and IAM

### CloudWatch Logs
```
aws logs tail /aws/lambda/resize --follow --since 1h
aws logs tail /ecs/web --filter-pattern ERROR
aws logs describe-log-groups --query 'logGroups[].logGroupName'
```

### Secrets and parameters
```
aws secretsmanager get-secret-value --secret-id prod/db --query SecretString -o text
aws ssm get-parameter --name /shop/prod/api-url --with-decryption --query Parameter.Value -o text
aws ssm put-parameter --name /shop/prod/flag --value on --type String --overwrite
```

### IAM
```
aws iam list-roles --query 'Roles[].RoleName'
aws iam list-attached-role-policies --role-name Deploy
aws iam get-policy-version --policy-arn arn:aws:iam::aws:policy/ReadOnlyAccess --version-id v1
aws iam simulate-principal-policy --policy-source-arn arn:aws:iam::123456789012:role/Deploy --action-names s3:PutObject
```

## Other services

### CloudFormation and CloudFront
```
aws cloudformation deploy --template-file stack.yaml --stack-name shop --capabilities CAPABILITY_IAM
aws cloudformation describe-stack-events --stack-name shop --max-items 10
aws cloudfront create-invalidation --distribution-id E1ABC --paths "/*"
```

### DynamoDB and SQS
```
aws dynamodb get-item --table-name users --key '{"id": {"S": "42"}}'
aws dynamodb scan --table-name users --max-items 5
aws sqs send-message --queue-url "$QUEUE_URL" --message-body '{"id":42}'
aws sqs receive-message --queue-url "$QUEUE_URL" --max-number-of-messages 10
```

### Costs
```
aws ce get-cost-and-usage --time-period Start=2026-03-01,End=2026-04-01 --granularity MONTHLY \
  --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE
```
