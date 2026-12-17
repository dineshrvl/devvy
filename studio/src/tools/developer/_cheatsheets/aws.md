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

## Credentials in depth

### SSO profile in ~/.aws/config
One sso-session serves many accounts and roles.
```
[sso-session my-sso]
sso_start_url = https://example.awsapps.com/start
sso_region = us-east-1
sso_registration_scopes = sso:account:access

[profile shop-dev]
sso_session = my-sso
sso_account_id = 111122223333
sso_role_name = Developer
region = us-east-1

[profile shop-prod-ro]
sso_session = my-sso
sso_account_id = 444455556666
sso_role_name = ReadOnly
region = us-east-1
```

### Assume a role from a profile
The CLI assumes the role and refreshes it for you.
```
[profile deploy-prod]
source_profile = shop-dev
role_arn = arn:aws:iam::444455556666:role/Deploy
role_session_name = ada
duration_seconds = 3600
# mfa_serial = arn:aws:iam::111122223333:mfa/ada   # when the role needs MFA
```

### Export assumed-role credentials to the shell
```
eval "$(aws configure export-credentials --profile deploy-prod --format env)"
creds=$(aws sts assume-role --role-arn arn:aws:iam::444455556666:role/Deploy \
  --role-session-name "$USER" --query Credentials --output json)
export AWS_ACCESS_KEY_ID=$(jq -r .AccessKeyId <<<"$creds")
export AWS_SECRET_ACCESS_KEY=$(jq -r .SecretAccessKey <<<"$creds")
export AWS_SESSION_TOKEN=$(jq -r .SessionToken <<<"$creds")
aws sts get-caller-identity --query Arn -o text
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN   # back to your profile
```

### Decode an access-denied message
```
aws sts decode-authorization-message --encoded-message "$MSG" --query DecodedMessage -o text | jq
aws iam get-role --role-name Deploy --query Role.AssumeRolePolicyDocument   # who may assume it
aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=AssumeRole --max-results 5
```

## --query (JMESPath) recipes

### Filter, project and sort
--query runs on the client after the response; --filters (where a command has one) filters on the server and is faster.
```
--query 'Reservations[].Instances[].InstanceId'                     # flatten
--query 'Reservations[].Instances[?State.Name==`running`].InstanceId'
--query 'Reservations[].Instances[].[InstanceId, Tags[?Key==`Name`]|[0].Value]' -o text
--query 'sort_by(Images, &CreationDate)[-1].ImageId'                # newest AMI
--query 'length(Buckets)'
--query 'Functions[?Runtime==`java21`].FunctionName'
--query 'LogGroups[?storedBytes > `1000000000`].logGroupName'
```

### Paging and waiting
```
aws s3api list-objects-v2 --bucket b --max-items 100 --starting-token "$NEXT"
aws ec2 describe-instances --page-size 50            # smaller calls, same result
aws ec2 wait instance-running --instance-ids i-0abc123
aws cloudformation wait stack-update-complete --stack-name shop
aws ecs wait services-stable --cluster prod --services web
export AWS_PAGER=""                                  # no less for output
```

## EC2 and networking

### Find instances
```
aws ec2 describe-instances --filters "Name=tag:Name,Values=shop-*" "Name=instance-state-name,Values=running" \
  --query 'Reservations[].Instances[].[Tags[?Key==`Name`]|[0].Value,InstanceId,PrivateIpAddress,InstanceType]' -o table
aws ec2 describe-instances --instance-ids i-0abc123 --query 'Reservations[0].Instances[0].State.Name' -o text
aws ec2 get-console-output --instance-id i-0abc123 --latest --output text   # boot log
```

### Launch and tag
```
aws ec2 run-instances --image-id ami-0abc --instance-type t3.medium --subnet-id subnet-0abc \
  --security-group-ids sg-0abc --iam-instance-profile Name=ssm-role \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=iperf-test}]'
aws ec2 create-tags --resources i-0abc123 --tags Key=Owner,Value=ada
aws ec2 terminate-instances --instance-ids i-0abc123   # deletes the instance and its root volume
aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query Parameter.Value -o text
```

### Security groups and VPC
```
aws ec2 authorize-security-group-ingress --group-id sg-0abc --protocol tcp --port 443 --cidr 203.0.113.0/24
aws ec2 revoke-security-group-ingress --group-id sg-0abc --protocol tcp --port 22 --cidr 0.0.0.0/0
aws ec2 describe-vpcs --query 'Vpcs[].[VpcId,CidrBlock,Tags[?Key==`Name`]|[0].Value]' -o table
aws ec2 describe-subnets --filters Name=vpc-id,Values=vpc-0abc --query 'Subnets[].[SubnetId,AvailabilityZone,CidrBlock]' -o table
aws ec2 describe-network-interfaces --filters Name=addresses.private-ip-address,Values=10.0.1.25   # who owns an IP
```

## SSM Session Manager

### Shell, port forwarding and commands without SSH
Needs the Session Manager plugin installed locally and the SSM agent plus an instance role on the target.
```
aws ssm start-session --target i-0abc123
aws ssm start-session --target i-0abc123 --document-name AWS-StartPortForwardingSession \
  --parameters 'portNumber=8123,localPortNumber=8123'                     # ClickHouse on the instance
aws ssm start-session --target i-0abc123 --document-name AWS-StartPortForwardingSessionToRemoteHost \
  --parameters 'host=mydb.cluster-xyz.us-east-1.rds.amazonaws.com,portNumber=5432,localPortNumber=5432'
aws ssm send-command --instance-ids i-0abc123 --document-name AWS-RunShellScript \
  --parameters 'commands=["df -h","uptime"]' --query Command.CommandId -o text
aws ssm get-command-invocation --command-id "$ID" --instance-id i-0abc123 --query StandardOutputContent -o text
aws ssm describe-instance-information --query 'InstanceInformationList[].[InstanceId,PingStatus,PlatformName]' -o table
```

### SSH through SSM (~/.ssh/config)
```
Host i-* mi-*
  ProxyCommand sh -c "aws ssm start-session --target %h --document-name AWS-StartSSHSession --parameters 'portNumber=%p'"
```

## S3 in depth

### Large copies and listing
```
aws s3 cp big.tar s3://b/ --storage-class STANDARD_IA
aws s3 cp s3://b/logs/ ./logs --recursive --exclude "*" --include "2025-06-*"
aws s3 sync ./dist s3://b/site --delete --dryrun            # preview deletions
aws s3 ls s3://b/prefix/ --recursive | sort | tail -5        # newest keys
aws s3api list-object-versions --bucket b --prefix config.yml
aws configure set default.s3.max_concurrent_requests 32
```
--delete removes destination files that are not in the source; always try --dryrun first.

### Bucket settings
```
aws s3api get-bucket-policy --bucket b --query Policy -o text | jq
aws s3api get-public-access-block --bucket b
aws s3api get-bucket-encryption --bucket b
aws s3api get-bucket-lifecycle-configuration --bucket b
aws s3api put-bucket-versioning --bucket b --versioning-configuration Status=Enabled
aws s3 rb s3://b --force                                     # deletes every object, then the bucket
```

## Containers

### ECR
```
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin 111122223333.dkr.ecr.us-east-1.amazonaws.com
aws ecr create-repository --repository-name shop/api --image-scanning-configuration scanOnPush=true
aws ecr describe-images --repository-name shop/api --query 'sort_by(imageDetails,&imagePushedAt)[-5:].[imageTags[0],imagePushedAt]' -o table
aws ecr describe-image-scan-findings --repository-name shop/api --image-id imageTag=1.4.2 --query 'imageScanFindings.findingSeverityCounts'
aws ecr batch-delete-image --repository-name shop/api --image-ids imageTag=old   # deletes the image
```

### EKS
```
aws eks update-kubeconfig --name prod --region us-east-1 --alias prod
aws eks update-kubeconfig --name prod --role-arn arn:aws:iam::444455556666:role/EksAdmin
aws eks describe-cluster --name prod --query 'cluster.[version,status,endpoint]'
aws eks list-nodegroups --cluster-name prod
aws eks describe-nodegroup --cluster-name prod --nodegroup-name ng-1 --query 'nodegroup.scalingConfig'
aws eks list-access-entries --cluster-name prod                 # who can use the cluster
aws eks get-token --cluster-name prod | jq -r .status.token | cut -c1-20
```

### ECS tasks
```
aws ecs list-tasks --cluster prod --service-name web --desired-status STOPPED
aws ecs describe-tasks --cluster prod --tasks "$TASK" --query 'tasks[0].[lastStatus,stoppedReason,containers[0].exitCode]'
aws ecs describe-services --cluster prod --services web --query 'services[0].deployments[].[status,rolloutState,runningCount]'
```

## CloudWatch

### Logs Insights from the command line
```
id=$(aws logs start-query --log-group-name /ecs/shop-api \
  --start-time $(date -d '-1 hour' +%s) --end-time $(date +%s) \
  --query-string 'fields @timestamp, @message | filter @message like /ERROR/ | sort @timestamp desc | limit 50' \
  --query queryId -o text)
aws logs get-query-results --query-id "$id"
aws logs tail /ecs/shop-api --since 30m --format short --filter-pattern '"Exception"'
aws logs put-retention-policy --log-group-name /ecs/shop-api --retention-in-days 30
```

### Metrics and alarms
```
aws cloudwatch get-metric-statistics --namespace AWS/EC2 --metric-name CPUUtilization \
  --dimensions Name=InstanceId,Value=i-0abc123 --start-time 2025-06-01T00:00:00Z --end-time 2025-06-01T06:00:00Z \
  --period 300 --statistics Average Maximum -o table
aws cloudwatch describe-alarms --state-value ALARM --query 'MetricAlarms[].AlarmName'
aws cloudwatch set-alarm-state --alarm-name test --state-value OK --state-reason "manual reset"
```

## Handy

### Environment variables the CLI reads
```
AWS_PROFILE  AWS_REGION  AWS_DEFAULT_OUTPUT=json
AWS_PAGER=""                       # disable the pager
AWS_CA_BUNDLE=/path/corp-ca.pem    # behind a TLS-inspecting proxy
AWS_MAX_ATTEMPTS=10 AWS_RETRY_MODE=adaptive
AWS_ENDPOINT_URL=http://localhost:4566   # LocalStack or another endpoint
```

### Debug a CLI call
```
aws s3 ls --debug 2>&1 | grep -E 'Making request|HTTP/1.1|Response headers' | head
aws ec2 describe-instances --dry-run          # checks permissions only
aws --version
aws configure list                            # where each value comes from
```
