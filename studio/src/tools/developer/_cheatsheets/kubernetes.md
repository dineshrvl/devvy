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
