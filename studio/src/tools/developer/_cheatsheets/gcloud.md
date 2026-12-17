---
lang: shell
docs: gcloud reference | https://cloud.google.com/sdk/gcloud/reference
docs: gcloud cheat sheet | https://cloud.google.com/sdk/docs/cheatsheet
---
Google Cloud CLI, common commands only. Commands are for copying. --format and --filter shape the output.

## Setup

### Sign in and projects
```
gcloud auth login
gcloud auth application-default login     # credentials for SDKs and Terraform
gcloud config set project acme-prod
gcloud config set compute/region europe-west1
gcloud projects list
gcloud config list
```

### Configurations (switch between accounts)
```
gcloud config configurations create staging
gcloud config configurations activate staging
gcloud config configurations list
```

### Output formats and filters
```
gcloud compute instances list --format="table(name,zone.basename(),status)" --filter="status=RUNNING"
gcloud projects list --format="value(projectId)"
gcloud run services list --format=json | jq '.[].metadata.name'
```

### Enable APIs
```
gcloud services enable run.googleapis.com artifactregistry.googleapis.com
gcloud services list --enabled
```

## Compute

### Compute Engine
```
gcloud compute instances list
gcloud compute instances create web-1 --zone=europe-west1-b --machine-type=e2-small --image-family=debian-12 --image-project=debian-cloud
gcloud compute ssh web-1 --zone=europe-west1-b
gcloud compute instances stop web-1 --zone=europe-west1-b
gcloud compute scp ./app.tar.gz web-1:~ --zone=europe-west1-b
```

### Cloud Run
```
gcloud run deploy web --source . --region europe-west1 --allow-unauthenticated
gcloud run deploy web --image europe-west1-docker.pkg.dev/acme-prod/apps/web:1.4.2 --set-env-vars LOG_LEVEL=info
gcloud run services describe web --region europe-west1 --format="value(status.url)"
gcloud run services logs read web --region europe-west1 --limit 50
gcloud run jobs execute nightly-export --region europe-west1
```

### GKE
```
gcloud container clusters list
gcloud container clusters get-credentials prod --region europe-west1
gcloud container clusters create-auto dev --region europe-west1
```

### Artifact Registry
```
gcloud artifacts repositories create apps --repository-format=docker --location=europe-west1
gcloud auth configure-docker europe-west1-docker.pkg.dev
docker push europe-west1-docker.pkg.dev/acme-prod/apps/web:1.4.2
```

## Storage and data

### Cloud Storage
gcloud storage replaces gsutil.
```
gcloud storage ls gs://acme-assets/
gcloud storage cp report.pdf gs://acme-assets/reports/
gcloud storage cp -r gs://acme-assets/reports ./reports
gcloud storage rsync ./dist gs://acme-site --recursive --delete-unmatched-destination-objects
gcloud storage sign-url gs://acme-assets/reports/report.pdf --duration=1h
```

### BigQuery
```
bq ls
bq query --use_legacy_sql=false 'SELECT COUNT(*) FROM `acme-prod.shop.orders`'
bq show --schema --format=prettyjson acme-prod:shop.orders
bq load --source_format=CSV --autodetect shop.orders ./orders.csv
```

### Cloud SQL
```
gcloud sql instances list
gcloud sql connect shop-db --user=postgres
gcloud sql backups list --instance=shop-db
```

## IAM, secrets and logs

### IAM
```
gcloud projects get-iam-policy acme-prod --format=json
gcloud projects add-iam-policy-binding acme-prod --member=user:ada@example.com --role=roles/viewer
gcloud iam service-accounts create deployer --display-name="CI deployer"
gcloud iam service-accounts list
```

### Secret Manager
```
printf 's3cret' | gcloud secrets create db-password --data-file=-
gcloud secrets versions access latest --secret=db-password
gcloud secrets versions add db-password --data-file=./new.txt
```

### Logging
```
gcloud logging read 'resource.type="cloud_run_revision" AND severity>=ERROR' --limit=20 --freshness=1h
gcloud logging read 'jsonPayload.orderId="42"' --format=json
```

## Networking

### VPCs, firewall rules and IPs
```
gcloud compute networks list
gcloud compute networks subnets list --filter="region:us-central1"
gcloud compute firewall-rules list --format="table(name,network,direction,sourceRanges.list(),allowed[].map().firewall_rule().list())"
gcloud compute firewall-rules create allow-iperf --network=default --allow=tcp:5201,udp:5201 --source-ranges=203.0.113.0/24
gcloud compute addresses list
gcloud compute routes list --filter="network:default"
```

### Reach a VM privately (IAP)
```
gcloud compute ssh vm-1 --zone us-central1-a --tunnel-through-iap
gcloud compute start-iap-tunnel vm-1 8123 --local-host-port=localhost:8123 --zone us-central1-a
gcloud compute ssh vm-1 --zone us-central1-a -- -L 9092:localhost:9092 -N
gcloud compute scp ./app.jar vm-1:~/ --zone us-central1-a --tunnel-through-iap
```

### Connectivity tests
```
gcloud network-management connectivity-tests create t1 --source-instance=projects/p/zones/us-central1-a/instances/vm-1 \
  --destination-ip-address=10.20.0.15 --destination-port=9092 --protocol=TCP
gcloud network-management connectivity-tests describe t1 --format="yaml(reachabilityDetails)"
```

## GKE in depth

### Credentials and node pools
```
gcloud container clusters get-credentials prod --region us-central1 --project my-project
gcloud container clusters get-credentials prod --region us-central1 --internal-ip    # private endpoint
gcloud container clusters describe prod --region us-central1 --format="value(currentMasterVersion,status)"
gcloud container node-pools list --cluster prod --region us-central1
gcloud container clusters resize prod --node-pool pool-1 --num-nodes 3 --region us-central1
gcloud container get-server-config --region us-central1 --format="yaml(channels)"
```
kubectl needs the gke-gcloud-auth-plugin: gcloud components install gke-gcloud-auth-plugin.

### Workload Identity: pods use a Google service account
```
gcloud iam service-accounts add-iam-policy-binding reporter@my-project.iam.gserviceaccount.com \
  --role roles/iam.workloadIdentityUser --member "serviceAccount:my-project.svc.id.goog[shop/reporter]"
kubectl annotate serviceaccount reporter -n shop iam.gke.io/gcp-service-account=reporter@my-project.iam.gserviceaccount.com
```

## IAM in depth

### Who has access
```
gcloud projects get-iam-policy my-project --flatten="bindings[].members" \
  --filter="bindings.members:ada@example.com" --format="table(bindings.role)"
gcloud projects get-iam-policy my-project --format=json | jq '.bindings[] | select(.role=="roles/owner")'
gcloud iam roles describe roles/storage.objectViewer
gcloud asset search-all-iam-policies --scope=projects/my-project --query="policy:ada@example.com"
```

### Service accounts without keys
Impersonation gives short-lived tokens; avoid downloading key files.
```
gcloud iam service-accounts list
gcloud config set auth/impersonate_service_account deployer@my-project.iam.gserviceaccount.com
gcloud storage ls --impersonate-service-account=deployer@my-project.iam.gserviceaccount.com
gcloud auth print-access-token --impersonate-service-account=deployer@my-project.iam.gserviceaccount.com
gcloud auth application-default login        # credentials for local SDKs and Terraform
gcloud config unset auth/impersonate_service_account
```

## Logging and monitoring in depth

### Log queries
```
gcloud logging read 'resource.type="k8s_container" AND resource.labels.container_name="shop-api" AND severity>=ERROR' \
  --freshness=1h --limit=50 --format="table(timestamp,textPayload)"
gcloud logging read 'resource.type="gce_instance" AND jsonPayload.message:"timeout"' --limit 20
gcloud logging read 'protoPayload.methodName="SetIamPolicy"' --freshness=7d --format json   # audit: IAM changes
gcloud beta logging tail 'resource.type="cloud_run_revision"'  # live (beta component)
```

### Cloud Run operations
```
gcloud run services describe web --region us-central1 --format="value(status.url,status.latestReadyRevisionName)"
gcloud run revisions list --service web --region us-central1
gcloud run services update-traffic web --region us-central1 --to-revisions web-00042-abc=100   # roll back
gcloud run services update web --region us-central1 --set-env-vars LOG_LEVEL=debug --min-instances 1
gcloud run jobs execute nightly --region us-central1 --wait
```

## CLI habits

### Formats, filters and scripting
```
gcloud compute instances list --format="value(name,networkInterfaces[0].networkIP)"
gcloud compute instances list --filter="labels.team=shop AND status=RUNNING" --format=json | jq length
gcloud compute instances list --sort-by=~creationTimestamp --limit=5
gcloud projects list --format="csv(projectId,name)"
gcloud compute instances describe vm-1 --zone us-central1-a --format="flattened(labels)"
gcloud components update
gcloud info --run-diagnostics
```
