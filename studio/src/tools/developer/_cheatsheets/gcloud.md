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
