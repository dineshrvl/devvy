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
