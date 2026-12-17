---
lang: shell
docs: Helm documentation | https://helm.sh/docs/
docs: Chart template guide | https://helm.sh/docs/chart_template_guide/
---
Helm 3. Commands are for copying.

## Repositories and charts

### Add and search repositories
```
helm repo add bitnami https://charts.bitnami.com/bitnami
helm repo update
helm repo list
helm search repo postgres
helm search hub ingress-nginx          # Artifact Hub
```

### Inspect a chart before installing
```
helm show chart bitnami/postgresql
helm show values bitnami/postgresql > values.yaml
helm pull bitnami/postgresql --version 16.0.0 --untar
```

### OCI registries
```
helm install cache oci://registry-1.docker.io/bitnamicharts/redis --version 20.0.0
helm registry login ghcr.io
helm push mychart-1.2.0.tgz oci://ghcr.io/org/charts
```

## Releases

### Install and upgrade
```
helm install db bitnami/postgresql -n data --create-namespace -f values.yaml
helm upgrade --install web ./chart -n shop -f values.yaml -f values.prod.yaml
helm upgrade web ./chart --set image.tag=1.4.2 --set replicaCount=3
helm upgrade web ./chart --reuse-values --set image.tag=1.4.3
helm upgrade --install web ./chart --wait --timeout 5m --atomic   # roll back on failure
```

### List, status and history
```
helm list -n shop
helm list -A
helm status web -n shop
helm history web -n shop
helm get values web -n shop            # the values you set
helm get manifest web -n shop          # what was applied
```

### Roll back and uninstall
```
helm rollback web 3 -n shop
helm uninstall web -n shop
helm uninstall web -n shop --keep-history
```

## Develop charts

### Create, lint and render
```
helm create mychart
helm lint ./mychart
helm template web ./mychart -f values.yaml          # render locally
helm template web ./mychart --show-only templates/deployment.yaml
helm install web ./mychart --dry-run=server --debug
helm dependency update ./mychart
helm package ./mychart
```

### Chart.yaml
```yaml
apiVersion: v2
name: mychart
version: 1.2.0          # chart version
appVersion: "1.4.2"     # the app it deploys
dependencies:
  - name: postgresql
    version: 16.x.x
    repository: https://charts.bitnami.com/bitnami
    condition: postgresql.enabled
```

### Template syntax
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "mychart.fullname" . }}
  labels: {{- include "mychart.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount | default 1 }}
  template:
    spec:
      containers:
        - name: app
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
          {{- with .Values.resources }}
          resources: {{- toYaml . | nindent 12 }}
          {{- end }}
          {{- if .Values.env }}
          env:
            {{- range $k, $v := .Values.env }}
            - name: {{ $k }}
              value: {{ $v | quote }}
            {{- end }}
          {{- end }}
```

### Useful template functions
```
{{ .Values.name | upper | quote }}
{{ required "image.tag is required" .Values.image.tag }}
{{ toYaml .Values.podAnnotations | nindent 8 }}
{{ include "mychart.name" . | trunc 63 | trimSuffix "-" }}
{{ ternary "on" "off" .Values.enabled }}
{{ .Release.Name }} {{ .Release.Namespace }} {{ .Chart.Version }}
{{ tpl .Values.configTemplate . }}
{{- /* a comment; - trims whitespace */ -}}
```

### Plugins
```
helm plugin install https://github.com/databus23/helm-diff
helm diff upgrade web ./chart -f values.yaml    # preview an upgrade
```

## Values in depth

### Where values come from
Later sources win: chart values.yaml, then each -f file in order, then --set flags.
```
helm get values web -n shop                 # what you supplied
helm get values web -n shop --all           # merged with chart defaults
helm get values web -n shop --revision 3
helm upgrade web ./chart -f values.yaml -f values.prod.yaml --set image.tag=1.5.0
```

### --set syntax
```
--set image.tag=1.5.0
--set-string build.id=0123                    # keep it a string
--set 'ingress.hosts[0].host=shop.example.com'
--set 'tolerations[0].key=dedicated,tolerations[0].operator=Exists'
--set 'nodeSelector.kubernetes\.io/arch=amd64'  # escape dots in keys
--set-file config=./app.yaml                  # value from a file
--set-json 'resources={"limits":{"memory":"1Gi"}}'
```

### Values schema
values.schema.json in the chart rejects bad values at install, lint and template time.
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["image"],
  "properties": {
    "replicaCount": { "type": "integer", "minimum": 1 },
    "image": {
      "type": "object",
      "required": ["repository"],
      "properties": { "repository": { "type": "string" }, "tag": { "type": "string" } }
    }
  }
}
```

## Debug releases

### See what is deployed
```
helm get manifest web -n shop                 # rendered YAML in the cluster
helm get notes web -n shop
helm get all web -n shop --revision 4
helm status web -n shop --show-resources
helm history web -n shop --max 10
```

### Failed or stuck releases
"another operation is in progress" means a release is stuck in pending-install, pending-upgrade or pending-rollback.
```
helm history web -n shop                      # find the last deployed revision
helm rollback web 7 -n shop --wait
kubectl get secrets -n shop -l owner=helm,name=web   # release records (one per revision)
helm upgrade web ./chart --wait --timeout 10m --debug
helm uninstall web -n shop --keep-history     # keep records for a later rollback
```

### Render and diff before you apply
```
helm template web ./chart -f values.prod.yaml | kubectl diff -f -
helm diff upgrade web ./chart -f values.prod.yaml --context 3
helm template web ./chart --set image.tag=x | kubeconform -strict -summary
helm lint ./chart --strict -f values.prod.yaml
```

## Charts in depth

### Hooks and tests
```yaml
metadata:
  annotations:
    "helm.sh/hook": pre-upgrade,pre-install       # run a DB migration Job first
    "helm.sh/hook-weight": "-5"
    "helm.sh/hook-delete-policy": before-hook-creation,hook-succeeded
```

### Run chart tests
```
helm test web -n shop --logs
```

### Helpers in _helpers.tpl
```
{{- define "mychart.image" -}}
{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}
{{- end }}
{{- define "mychart.checksum" -}}
checksum/config: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}
{{- end }}
```
Putting the checksum in pod annotations restarts pods whenever the ConfigMap changes.

### Lookup, fail and keep resources
```
{{- $s := lookup "v1" "Secret" .Release.Namespace "db" }}   # empty with helm template
{{- if not .Values.image.repository }}{{ fail "image.repository is required" }}{{ end }}
metadata:
  annotations:
    "helm.sh/resource-policy": keep          # uninstall leaves it (PVCs, secrets)
```

### Dependencies and subchart values
```
helm dependency build ./chart                 # from Chart.lock
helm dependency list ./chart
# parent values.yaml: subchart values go under its name
postgresql:
  auth: { database: shop }
global:
  imageRegistry: registry.example.com
```

## Versions

### Helm 3 and Helm 4
Helm 4 (released late 2025) keeps the everyday commands and chart format; it renames a few flags, for example --atomic became --rollback-on-failure. Check which one CI uses.
```
helm version --short
helm env | grep -E 'HELM_(CACHE|CONFIG|DATA)_HOME'
```
