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

## Networking

### VNets, subnets and NSGs
```
az network vnet list -o table
az network vnet subnet list -g net-rg --vnet-name hub-vnet -o table
az network nsg rule list -g net-rg --nsg-name web-nsg -o table
az network nsg rule create -g net-rg --nsg-name web-nsg -n allow-https --priority 200 \
  --direction Inbound --access Allow --protocol Tcp --destination-port-ranges 443 --source-address-prefixes 203.0.113.0/24
az network nic show-effective-nsg -g shop-rg -n web1VMNic          # rules that actually apply
az network nic show-effective-route-table -g shop-rg -n web1VMNic -o table
```

### Connectivity checks
```
az network watcher test-connectivity -g shop-rg --source-resource web1 --dest-address 10.20.0.15 --dest-port 9092
az network watcher test-ip-flow -g shop-rg --vm web1 --direction Outbound --protocol TCP --local 10.0.1.4:60000 --remote 10.20.0.15:9092
az network public-ip list -o table
az network private-endpoint list -g shop-rg -o table
az network private-dns record-set a list -g net-rg -z privatelink.blob.core.windows.net -o table
```

### Reach a VM without a public IP
```
az network bastion ssh -n hub-bastion -g net-rg --target-resource-id "$(az vm show -g shop-rg -n web1 --query id -o tsv)" \
  --auth-type ssh-key --username azureuser --ssh-key ~/.ssh/id_ed25519
az network bastion tunnel -n hub-bastion -g net-rg --target-resource-id "$VM_ID" --resource-port 22 --port 2222
az vm run-command invoke -g shop-rg -n web1 --command-id RunShellScript --scripts "df -h; uptime"
```

## AKS in depth

### Clusters and node pools
```
az aks get-credentials -g shop-rg -n prod-aks --overwrite-existing
az aks get-credentials -g shop-rg -n prod-aks --admin          # break-glass admin (if local accounts are on)
az aks show -g shop-rg -n prod-aks --query "{k8s:kubernetesVersion, state:provisioningState, power:powerState.code}"
az aks nodepool list -g shop-rg --cluster-name prod-aks -o table
az aks nodepool scale -g shop-rg --cluster-name prod-aks -n user1 --node-count 5
az aks get-upgrades -g shop-rg -n prod-aks -o table
az aks stop -g shop-rg -n dev-aks                              # stop a dev cluster to save cost
```

### Let AKS pull from ACR
```
az aks update -g shop-rg -n prod-aks --attach-acr acmeregistry
az aks check-acr -g shop-rg -n prod-aks --acr acmeregistry.azurecr.io
az acr repository list -n acmeregistry -o table
az acr repository show-tags -n acmeregistry --repository web --orderby time_desc --top 5 -o table
```

## Identity in depth

### Managed identities
Prefer managed identities over service principal secrets for anything running in Azure.
```
az identity create -g shop-rg -n web-id
az vm identity assign -g shop-rg -n web1 --identities web-id
az role assignment create --assignee "$(az identity show -g shop-rg -n web-id --query principalId -o tsv)" \
  --role "Storage Blob Data Reader" --scope "$(az storage account show -n acmestore --query id -o tsv)"
az login --identity                       # from inside the VM
```

### Tokens and who am I
```
az account show --query user
az account get-access-token --resource https://management.azure.com --query expiresOn
az account get-access-token --resource-type ms-graph
az role assignment list --all --assignee "$(az ad signed-in-user show --query id -o tsv)" -o table
az logout
```

## Storage in depth

### SAS links and copying
```
az storage blob generate-sas --account-name acmestore -c reports -n 2026/report.pdf \
  --permissions r --expiry 2026-12-31T00:00Z --auth-mode login --as-user --full-uri -o tsv
azcopy login
azcopy copy ./dist 'https://acmestore.blob.core.windows.net/site' --recursive
azcopy sync ./dist 'https://acmestore.blob.core.windows.net/site' --delete-destination=true   # deletes extra blobs
```

## Monitoring in depth

### Log Analytics (KQL) queries
```
az monitor log-analytics query -w "$WS" --analytics-query \
  "ContainerLogV2 | where ContainerName == 'shop-api' and LogMessage has 'ERROR' | project TimeGenerated, PodName, LogMessage | take 50" -o table
az monitor log-analytics query -w "$WS" --analytics-query \
  "KubePodInventory | where PodStatus != 'Running' | summarize count() by PodStatus, Namespace" -o table
```

### Metrics and alerts
```
az monitor metrics list --resource "$VM_ID" --metric "Percentage CPU" --interval PT5M --aggregation Average -o table
az monitor metrics alert list -g shop-rg -o table
az monitor diagnostic-settings list --resource "$RESOURCE_ID"
```

## CLI habits

### Useful global options and extensions
```
az vm list --only-show-errors -o table
az vm show -g shop-rg -n web1 --debug 2>&1 | grep -i 'request url'
az extension list -o table
az extension add --name ssh
az upgrade
az find "az aks nodepool"                  # examples for a command
az interactive                             # shell with completion
```
