---
lang: shell
docs: Azure CLI reference | https://learn.microsoft.com/cli/azure/reference-index
docs: Azure CLI query (JMESPath) | https://learn.microsoft.com/cli/azure/query-azure-cli
---
Azure CLI 2.x, common commands only. Commands are for copying. --query uses JMESPath; -o table, tsv, json or yaml sets the output.

## Setup

### Sign in and subscriptions
```
az login
az login --use-device-code               # on a machine without a browser
az account list -o table
az account set --subscription "Acme Prod"
az account show --query "{name:name, id:id, tenant:tenantId}"
az config set defaults.location=westeurope defaults.group=shop-rg
```

### Resource groups
```
az group create --name shop-rg --location westeurope
az group list -o table
az resource list --resource-group shop-rg -o table
az group delete --name shop-rg --yes --no-wait        # deletes everything in it
```

### Output and queries
```
az vm list --query "[].{name:name, size:hardwareProfile.vmSize, rg:resourceGroup}" -o table
az vm list --query "[?location=='westeurope'].name" -o tsv
```

## Compute

### Virtual machines
```
az vm create -g shop-rg -n web1 --image Ubuntu2404 --size Standard_B2s --admin-username azureuser --generate-ssh-keys
az vm list -d -o table                    # with power state and IPs
az vm start -g shop-rg -n web1
az vm deallocate -g shop-rg -n web1       # stop billing for compute
az vm open-port -g shop-rg -n web1 --port 443
az ssh vm -g shop-rg -n web1
```

### App Service
```
az webapp up --name acme-web --runtime "NODE:22-lts" --sku B1
az webapp list -o table
az webapp config appsettings set -g shop-rg -n acme-web --settings LOG_LEVEL=info
az webapp log tail -g shop-rg -n acme-web
az webapp restart -g shop-rg -n acme-web
```

### Container Apps
```
az containerapp up --name web --resource-group shop-rg --source .
az containerapp update -n web -g shop-rg --image acmeregistry.azurecr.io/web:1.4.2
az containerapp logs show -n web -g shop-rg --follow
```

### Functions
```
az functionapp list -o table
func azure functionapp publish acme-func        # Azure Functions Core Tools
```

### AKS and ACR
```
az aks list -o table
az aks get-credentials -g shop-rg -n prod-aks
az acr login --name acmeregistry
az acr build --registry acmeregistry --image web:1.4.2 .
```

## Storage and data

### Storage accounts and blobs
```
az storage account create -n acmestore -g shop-rg --sku Standard_LRS
az storage container create --account-name acmestore -n reports --auth-mode login
az storage blob upload --account-name acmestore -c reports -f report.pdf -n 2026/report.pdf --auth-mode login
az storage blob list --account-name acmestore -c reports -o table --auth-mode login
az storage blob download-batch --account-name acmestore -s reports -d ./reports --auth-mode login
```

### Databases
```
az postgres flexible-server list -o table
az postgres flexible-server connect -n shop-db -u admin -d shop
az sql db list -g shop-rg -s shop-sql -o table
```

## Identity, secrets and monitoring

### Role assignments
```
az ad signed-in-user show --query userPrincipalName
az role assignment create --assignee ada@example.com --role Reader --scope /subscriptions/<id>/resourceGroups/shop-rg
az role assignment list --assignee ada@example.com -o table
az ad sp create-for-rbac --name ci-deployer --role Contributor --scopes /subscriptions/<id>/resourceGroups/shop-rg
```

### Key Vault
```
az keyvault create -n acme-kv -g shop-rg
az keyvault secret set --vault-name acme-kv -n db-password --value 's3cret'
az keyvault secret show --vault-name acme-kv -n db-password --query value -o tsv
```

### Monitoring and costs
```
az monitor activity-log list -g shop-rg --offset 1d -o table
az monitor log-analytics query -w <workspace-id> --analytics-query "AppRequests | where Success == false | take 20"
az consumption usage list --start-date 2026-03-01 --end-date 2026-03-31 -o table
```

### Deploy Bicep templates
```
az deployment group create -g shop-rg --template-file main.bicep --parameters env=prod
az deployment group what-if -g shop-rg --template-file main.bicep
az bicep build --file main.bicep
```
