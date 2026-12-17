---
lang: shell
docs: kubectl reference | https://kubernetes.io/docs/reference/kubectl/
docs: kubectl quick reference | https://kubernetes.io/docs/reference/kubectl/quick-reference/
---
kubectl for Kubernetes 1.30+. Commands are for copying. Many teams alias k=kubectl.

## Contexts and namespaces

### Clusters and contexts
```
kubectl config get-contexts
kubectl config current-context
kubectl config use-context prod-eu
kubectl config set-context --current --namespace=shop
kubectl cluster-info
kubectl version
```

### Namespaces
```
kubectl get namespaces
kubectl create namespace shop
kubectl get pods -n shop
kubectl get pods -A                     # all namespaces
```

## Read

### get
```
kubectl get pods
kubectl get pods -o wide                # node and IP
kubectl get pods -l app=web             # by label
kubectl get pods --field-selector=status.phase!=Running
kubectl get deploy,svc,ingress
kubectl get all
kubectl get pods -w                     # watch
kubectl get events --sort-by=.lastTimestamp
```

### Output formats
```
kubectl get pod web-7d9f -o yaml
kubectl get pods -o jsonpath='{.items[*].metadata.name}'
kubectl get pods -o custom-columns=NAME:.metadata.name,NODE:.spec.nodeName,STATUS:.status.phase
kubectl get pods -o json | jq '.items[] | {name: .metadata.name, restarts: .status.containerStatuses[0].restartCount}'
kubectl get secret db -o jsonpath='{.data.password}' | base64 -d
```

### describe and explain
```
kubectl describe pod web-7d9f          # events at the bottom explain most failures
kubectl describe node worker-1
kubectl explain deployment.spec.strategy
kubectl api-resources
```

## Debug

### Logs
```
kubectl logs web-7d9f
kubectl logs -f deploy/web             # follow, picks a pod
kubectl logs web-7d9f -c sidecar       # one container
kubectl logs web-7d9f --previous       # the crashed container before restart
kubectl logs -l app=web --since=1h --tail=200 --prefix
```

### Exec, port-forward and copy
```
kubectl exec -it web-7d9f -- sh
kubectl exec deploy/web -- env
kubectl port-forward svc/web 8080:80
kubectl port-forward pod/db-0 5432:5432
kubectl cp web-7d9f:/app/log.txt ./log.txt
```

### Debug containers and nodes
```
kubectl debug -it web-7d9f --image=busybox:1.36 --target=web   # ephemeral container
kubectl run tmp --rm -it --image=nicolaka/netshoot -- bash       # network toolbox
kubectl debug node/worker-1 -it --image=ubuntu
kubectl top pods --sort-by=memory
kubectl top nodes
```

### Common pod states
```
Pending            not scheduled: resources, node selectors, PVC not bound
ImagePullBackOff   wrong image name or tag, or registry credentials
CrashLoopBackOff   the container keeps exiting: logs --previous
OOMKilled          memory limit too low (describe shows the last state)
CreateContainerConfigError   missing ConfigMap or Secret key
```

## Change

### Apply and delete
```
kubectl apply -f deploy.yaml
kubectl apply -f k8s/                  # a folder
kubectl apply -k overlays/prod         # kustomize
kubectl diff -f deploy.yaml            # what apply would change
kubectl delete -f deploy.yaml
kubectl delete pod web-7d9f            # a deployment replaces it
```

### Create quickly
```
kubectl create deployment web --image=nginx:1.27 --replicas=2
kubectl expose deployment web --port=80 --target-port=80 --type=ClusterIP
kubectl create configmap app-config --from-file=config.yaml --from-literal=MODE=prod
kubectl create secret generic db --from-literal=password='s3cret'
kubectl create job once --image=busybox -- echo hi
kubectl create deployment web --image=nginx --dry-run=client -o yaml > web.yaml   # generate YAML
```

### Scale, restart and roll back
```
kubectl scale deploy/web --replicas=5
kubectl autoscale deploy/web --min=2 --max=10 --cpu-percent=70
kubectl set image deploy/web web=myapp:1.4.2
kubectl rollout status deploy/web
kubectl rollout restart deploy/web
kubectl rollout history deploy/web
kubectl rollout undo deploy/web --to-revision=3
```

### Edit, label and patch
```
kubectl edit deploy/web
kubectl label pod web-7d9f tier=frontend
kubectl annotate deploy/web team=payments
kubectl patch deploy/web -p '{"spec":{"replicas":3}}'
kubectl set env deploy/web LOG_LEVEL=debug
```

### Nodes
```
kubectl cordon worker-1                 # no new pods
kubectl drain worker-1 --ignore-daemonsets --delete-emptydir-data
kubectl uncordon worker-1
kubectl taint nodes worker-1 gpu=true:NoSchedule
```

## Manifests

### Deployment and Service
```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: web, labels: { app: web } }
spec:
  replicas: 2
  selector: { matchLabels: { app: web } }
  template:
    metadata: { labels: { app: web } }
    spec:
      containers:
        - name: web
          image: myapp:1.4.2
          ports: [{ containerPort: 8080 }]
          envFrom: [{ configMapRef: { name: app-config } }]
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { memory: 256Mi }
          readinessProbe: { httpGet: { path: /ready, port: 8080 } }
          livenessProbe: { httpGet: { path: /health, port: 8080 }, initialDelaySeconds: 10 }
---
apiVersion: v1
kind: Service
metadata: { name: web }
spec:
  selector: { app: web }
  ports: [{ port: 80, targetPort: 8080 }]
```

### Ingress
```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: { name: web }
spec:
  ingressClassName: nginx
  tls: [{ hosts: [shop.example.com], secretName: shop-tls }]
  rules:
    - host: shop.example.com
      http:
        paths: [{ path: /, pathType: Prefix, backend: { service: { name: web, port: { number: 80 } } } }]
```

### Access checks
```
kubectl auth can-i create deployments -n shop
kubectl auth can-i '*' '*' --as=system:serviceaccount:shop:ci
kubectl auth whoami
```

## Troubleshoot

### A pod will not start: the checklist
```
kubectl get pod web-7d9f -o wide                      # status, restarts, node
kubectl describe pod web-7d9f | sed -n '/Events/,$p'  # scheduler and kubelet messages
kubectl get events -n shop --field-selector involvedObject.name=web-7d9f
kubectl logs web-7d9f --previous --tail=50            # why the last run died
kubectl get pod web-7d9f -o jsonpath='{.status.containerStatuses[0].lastState}'
kubectl get events -A --field-selector type=Warning --sort-by=.lastTimestamp | tail -20
```

### Ephemeral debug containers in depth
--target shares the process namespace with that container, so you can see its processes and /proc/1/root files.
```
kubectl debug -it web-7d9f --image=nicolaka/netshoot --target=web -- bash
kubectl debug web-7d9f -it --copy-to=web-debug --container=web -- sh   # a copy you can change
kubectl debug web-7d9f --copy-to=web-debug --set-image=web=myapp:debug
kubectl debug -it web-7d9f --image=busybox --profile=sysadmin           # extra privileges
kubectl delete pod web-debug                                            # clean up copies
```

### Network checks from inside the cluster
```
kubectl run net --rm -it --image=nicolaka/netshoot -- bash
nslookup web.shop.svc.cluster.local
curl -sv http://web.shop.svc.cluster.local/actuator/health
nc -zv clickhouse.data 9000
kubectl get endpointslices -l kubernetes.io/service-name=web   # does the Service find pods?
kubectl get networkpolicy -A
```

### Resource usage and evictions
```
kubectl top pods -A --sort-by=cpu | head
kubectl top pod web-7d9f --containers
kubectl describe node worker-1 | sed -n '/Allocated resources/,/Events/p'
kubectl get pods -A --field-selector=status.phase=Failed      # evicted pods
kubectl delete pods -A --field-selector=status.phase=Failed   # clear them
```

### Stuck terminating
Removing finalizers skips cleanup a controller was waiting to do; use as a last resort.
```
kubectl delete pod web-7d9f --grace-period=0 --force
kubectl patch pvc data-0 -p '{"metadata":{"finalizers":null}}' --type=merge
kubectl get ns shop -o json | jq '.status.conditions'          # why a namespace hangs
```

## Rollouts

### Watch and control a rollout
```
kubectl rollout status deploy/web --timeout=5m
kubectl rollout pause deploy/web          # batch several changes
kubectl set image deploy/web web=myapp:1.5.0
kubectl set resources deploy/web -c web --requests=cpu=200m,memory=256Mi --limits=memory=512Mi
kubectl rollout resume deploy/web
kubectl rollout history deploy/web --revision=4
kubectl annotate deploy/web kubernetes.io/change-cause="release 1.5.0"
```

### Rolling update strategy
```yaml
spec:
  strategy:
    type: RollingUpdate
    rollingUpdate: { maxSurge: 25%, maxUnavailable: 0 }   # never drop below desired count
  minReadySeconds: 10
  progressDeadlineSeconds: 600
  revisionHistoryLimit: 5
```

### PodDisruptionBudget
Keeps enough replicas up during node drains and cluster upgrades.
```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata: { name: web }
spec:
  minAvailable: 1
  selector: { matchLabels: { app: web } }
```

### HorizontalPodAutoscaler
```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: web }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: web }
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource: { name: cpu, target: { type: Utilization, averageUtilization: 70 } }
```

## Workload settings

### Requests, limits and QoS
Requests decide scheduling; a memory limit is enforced by OOM kill; a CPU limit only throttles. Requests equal to limits give Guaranteed QoS.
```yaml
resources:
  requests: { cpu: 250m, memory: 512Mi }
  limits:   { memory: 1Gi }               # many teams leave CPU unlimited
env:
  - name: JAVA_TOOL_OPTIONS
    value: "-XX:MaxRAMPercentage=75"      # JVM heap follows the memory limit
```

### Probes
startupProbe holds off liveness until a slow app (a Spring Boot service) is up. Liveness restarts the container; readiness only takes it out of the Service.
```yaml
startupProbe:
  httpGet: { path: /actuator/health/liveness, port: 8080 }
  periodSeconds: 5
  failureThreshold: 30            # up to 150 s to start
livenessProbe:
  httpGet: { path: /actuator/health/liveness, port: 8080 }
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /actuator/health/readiness, port: 8080 }
  periodSeconds: 5
lifecycle:
  preStop: { exec: { command: ["sleep", "10"] } }   # let the load balancer drain
```

### ConfigMaps and Secrets
Secrets are base64, not encrypted: restrict who can read them. Mounted files update in place; environment variables need a restart.
```
kubectl create configmap app-config --from-env-file=app.env --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret tls web-tls --cert=tls.crt --key=tls.key
kubectl create secret docker-registry regcred --docker-server=registry.example.com --docker-username=ci --docker-password="$TOKEN"
kubectl get secret db -o go-template='{{range $k,$v := .data}}{{$k}}={{$v | base64decode}}{{"\n"}}{{end}}'
kubectl rollout restart deploy/web      # pick up changed env values
```

### Mount config as files
```yaml
spec:
  containers:
    - name: web
      volumeMounts:
        - { name: config, mountPath: /config, readOnly: true }
        - { name: creds, mountPath: /etc/creds, readOnly: true }
  volumes:
    - name: config
      configMap: { name: app-config }
    - name: creds
      secret: { secretName: db, defaultMode: 0400 }
```

### Security context
```yaml
securityContext:
  runAsNonRoot: true
  runAsUser: 10001
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: { drop: [ALL] }
  seccompProfile: { type: RuntimeDefault }
```

## Access and RBAC

### Who can do what
```
kubectl auth can-i --list -n shop                         # everything I can do
kubectl auth can-i get secrets -n shop --as=jane@example.com
kubectl auth can-i delete pods --as=system:serviceaccount:shop:default -n shop
kubectl get rolebindings,clusterrolebindings -A -o wide | grep ci
kubectl describe clusterrole view
```

### Give a service account read access
```
kubectl create serviceaccount reporter -n shop
kubectl create role pod-reader --verb=get,list,watch --resource=pods,pods/log -n shop
kubectl create rolebinding reporter-reads --role=pod-reader --serviceaccount=shop:reporter -n shop
kubectl create token reporter -n shop --duration=1h        # short-lived token
```

## Query and output

### jsonpath recipes
```
kubectl get nodes -o jsonpath='{range .items[*]}{.metadata.name}{"\t"}{.status.nodeInfo.kubeletVersion}{"\n"}{end}'
kubectl get pods -o jsonpath='{.items[?(@.status.phase=="Running")].metadata.name}'
kubectl get pods -A -o jsonpath='{range .items[*]}{.spec.containers[*].image}{"\n"}{end}' | sort -u   # images in use
kubectl get deploy web -o jsonpath='{.spec.template.spec.containers[0].image}'
kubectl get svc web -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```

### Sorting, columns and labels
```
kubectl get pods --sort-by='.status.containerStatuses[0].restartCount'
kubectl get pods -L app,version                     # labels as columns
kubectl get pods --show-labels
kubectl get nodes -o custom-columns=NAME:.metadata.name,ZONE:.metadata.labels.topology\.kubernetes\.io/zone,TAINTS:.spec.taints[*].key
kubectl get pods -o name | xargs -n1 kubectl delete --dry-run=client
```

### Wait for things in scripts
```
kubectl wait --for=condition=Available deploy/web --timeout=120s
kubectl wait --for=condition=Ready pod -l app=web --timeout=60s
kubectl wait --for=condition=complete job/migrate --timeout=10m
kubectl wait --for=delete pod/web-7d9f
kubectl wait --for=jsonpath='{.status.phase}'=Running pod/web-7d9f
```

## Productivity

### kubectx, kubens and friends
```
kubectx                       # list and switch clusters
kubectx -                     # previous cluster
kubens shop                   # switch namespace
k9s -n shop                   # terminal UI
stern web -n shop --since 15m # tail logs of every matching pod
kubectl krew install ctx ns neat tree
```

### Shell setup
```
alias k=kubectl
source <(kubectl completion zsh)          # or bash
complete -o default -F __start_kubectl k  # completion for the alias (bash)
export KUBECONFIG=~/.kube/config:~/.kube/eks-prod.yaml
kubectl config view --flatten > ~/.kube/merged.yaml
export KUBE_EDITOR="code --wait"
```

### Jobs and CronJobs
```
kubectl create job manual-run --from=cronjob/nightly-report   # run a CronJob now
kubectl get cronjobs
kubectl patch cronjob nightly-report -p '{"spec":{"suspend":true}}'
kubectl logs job/manual-run
kubectl delete jobs --field-selector status.successful=1
```
