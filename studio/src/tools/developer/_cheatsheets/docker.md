---
lang: shell
docs: Docker CLI reference | https://docs.docker.com/reference/cli/docker/
docs: Dockerfile reference | https://docs.docker.com/reference/dockerfile/
docs: Compose file reference | https://docs.docker.com/reference/compose-file/
---
Docker Engine 27+ and Compose v2 (docker compose, not docker-compose). Commands are for copying; the Docker UI tool manages containers on this machine.

## Containers

### Run a container
```
docker run --rm -it ubuntu:24.04 bash                  # interactive, removed on exit
docker run -d --name web -p 8080:80 nginx:alpine        # background, port 8080 -> 80
docker run -d --name db -e POSTGRES_PASSWORD=secret -v pgdata:/var/lib/postgresql/data postgres:17
docker run --rm -v "$PWD":/app -w /app node:22 npm test # run a command in this folder
docker run --restart unless-stopped --memory 512m --cpus 1 myapp
```

### List, stop and remove
```
docker ps                       # running
docker ps -a                    # all, including stopped
docker stop web && docker rm web
docker rm -f web                # stop and remove at once
docker container prune          # remove all stopped containers
```

### Inspect and debug
```
docker logs -f --tail 100 web
docker exec -it web sh          # shell inside a running container
docker inspect web --format '{{.NetworkSettings.IPAddress}}'
docker stats                    # live CPU and memory
docker top web
docker cp web:/etc/nginx/nginx.conf ./nginx.conf
docker port web
```

## Images

### Build, tag and push
```
docker build -t myapp:1.0 .
docker build -f Dockerfile.prod -t myapp:prod --build-arg VERSION=1.0 .
docker buildx build --platform linux/amd64,linux/arm64 -t registry.example.com/myapp:1.0 --push .
docker tag myapp:1.0 registry.example.com/team/myapp:1.0
docker login registry.example.com
docker push registry.example.com/team/myapp:1.0
```

### List and clean up
```
docker images
docker image history myapp:1.0          # layer sizes
docker rmi myapp:1.0
docker image prune -a                   # remove unused images
docker system df                        # disk usage
docker system prune -a --volumes        # remove everything unused (careful)
```

## Dockerfile

### Multi-stage Node build
```dockerfile
# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
USER node
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "dist/server.js"]
```

### Python image with uv
```dockerfile
FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY . .
CMD ["uv", "run", "python", "-m", "app"]
```

### Instructions
```dockerfile
FROM image:tag AS name     # base image (pin a version)
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
COPY src/ /app/src/        # prefer COPY to ADD
ARG VERSION=dev            # build-time only
ENV PORT=8080              # runtime too
WORKDIR /app
USER 1000:1000
ENTRYPOINT ["/entrypoint.sh"]   # fixed program
CMD ["--help"]                  # default arguments
```

### Cache mounts and secrets (BuildKit)
```dockerfile
RUN --mount=type=cache,target=/root/.npm npm ci
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
# docker build --secret id=npmrc,src=$HOME/.npmrc .
```

### .dockerignore
```
node_modules
.git
dist
*.log
.env
```

## Volumes and networks

### Volumes and bind mounts
```
docker volume create data
docker volume ls
docker run -v data:/data alpine ls /data            # named volume
docker run -v "$PWD/config":/etc/app:ro myapp        # read-only bind mount
docker volume rm data
docker run --rm -v data:/data -v "$PWD":/backup alpine tar czf /backup/data.tgz -C /data .
```

### Networks
Containers on the same user-defined network reach each other by name.
```
docker network create appnet
docker run -d --network appnet --name db postgres:17
docker run -d --network appnet -e DB_HOST=db myapp
docker network ls
docker network inspect appnet
```

## Compose

### compose.yaml
```yaml
services:
  web:
    build: .
    ports: ["8080:3000"]
    env_file: .env
    depends_on:
      db: { condition: service_healthy }
    develop:
      watch:
        - { action: sync, path: ./src, target: /app/src }
  db:
    image: postgres:17
    environment: { POSTGRES_PASSWORD: secret }
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "postgres"]
      interval: 5s
volumes:
  pgdata:
```

### Compose commands
```
docker compose up -d
docker compose up -d --build web       # rebuild one service
docker compose ps
docker compose logs -f web
docker compose exec db psql -U postgres
docker compose run --rm web npm test
docker compose down                    # stop and remove containers
docker compose down -v                 # and volumes (deletes data)
docker compose watch                   # sync files while you edit
docker compose config                  # the merged, resolved file
```

## Contexts and tips

### Remote engines and contexts
```
docker context create prod --docker "host=ssh://deploy@prod.example.com"
docker context use prod
docker context ls
DOCKER_HOST=ssh://user@host docker ps
```

### Save, load and scan
```
docker save myapp:1.0 | gzip > myapp.tar.gz
docker load < myapp.tar.gz
docker scout cves myapp:1.0          # known vulnerabilities
docker init                          # generate Dockerfile and compose for a project
```

## Compose in depth

### Profiles, overrides and several files
compose.override.yaml is merged automatically; later -f files win over earlier ones.
```
docker compose -f compose.yaml -f compose.prod.yaml up -d
docker compose --profile debug up -d          # also start services with profiles: [debug]
docker compose -p shop-dev up -d               # project name (prefix of containers, networks)
docker compose --env-file .env.staging config # check variables are filled in
COMPOSE_FILE=compose.yaml:compose.kafka.yaml docker compose up -d
```

### Variables in compose.yaml
Values come from the shell, then .env next to the file.
```yaml
services:
  api:
    image: registry.example.com/shop-api:${TAG:-latest}   # default when unset
    environment:
      SPRING_PROFILES_ACTIVE: ${PROFILE:?set PROFILE}      # fail when unset
      JAVA_TOOL_OPTIONS: "-XX:MaxRAMPercentage=75"
    ports: ["${API_PORT:-8080}:8080"]
```

### Healthchecks and start order
depends_on with service_healthy waits for the healthcheck, not just for the container to start.
```yaml
services:
  kafka:
    image: apache/kafka:3.9.0
    healthcheck:
      test: ["CMD-SHELL", "/opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list"]
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 20s
  clickhouse:
    image: clickhouse/clickhouse-server:24.8
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:8123/ping"]
      interval: 5s
  api:
    build: .
    depends_on:
      kafka: { condition: service_healthy }
      clickhouse: { condition: service_healthy, restart: true }
      migrate: { condition: service_completed_successfully }
```

### Resources, restart and logging
```yaml
services:
  api:
    restart: unless-stopped
    deploy:
      resources:
        limits: { cpus: "2", memory: 1g }
    logging:
      driver: json-file
      options: { max-size: "10m", max-file: "3" }   # stop logs filling the disk
    stop_grace_period: 30s
    init: true                                       # reap zombies, forward signals
```

### More compose commands
```
docker compose pull && docker compose up -d     # update to newer images
docker compose up -d --force-recreate --no-deps api
docker compose restart api
docker compose top
docker compose cp api:/app/logs ./logs
docker compose ls                               # all running projects
docker compose up --wait                        # return when healthy (CI)
docker compose down --rmi local --remove-orphans
```

## Build in depth

### Multi-stage Java (Spring Boot) image
```dockerfile
# syntax=docker/dockerfile:1
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY mvnw pom.xml ./
COPY .mvn .mvn
RUN --mount=type=cache,target=/root/.m2 ./mvnw -q dependency:go-offline
COPY src src
RUN --mount=type=cache,target=/root/.m2 ./mvnw -q package -DskipTests \
 && java -Djarmode=tools -jar target/*.jar extract --layers --launcher --destination /out

FROM eclipse-temurin:21-jre
RUN useradd -r -u 10001 app
WORKDIR /app
COPY --from=build /out/dependencies/ ./
COPY --from=build /out/spring-boot-loader/ ./
COPY --from=build /out/snapshot-dependencies/ ./
COPY --from=build /out/application/ ./
USER app
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:8080/actuator/health || exit 1
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "org.springframework.boot.loader.launch.JarLauncher"]
```

### buildx: builders, platforms and cache
```
docker buildx ls
docker buildx create --name multi --driver docker-container --use
docker buildx build --platform linux/amd64,linux/arm64 -t repo/app:1.0 --push .
docker buildx build --target build -t app:build .           # stop at one stage
docker buildx build --cache-from type=registry,ref=repo/app:cache \
  --cache-to type=registry,ref=repo/app:cache,mode=max --push -t repo/app:1.0 .
docker buildx build --load -t app:dev .                     # into the local image store
docker buildx imagetools inspect repo/app:1.0               # platforms in a manifest
docker build --progress=plain --no-cache .                  # full output, no cache
```

### Build secrets and SSH
Secrets mounted this way never land in a layer; ARG and ENV values do.
```
docker build --secret id=npmrc,src=$HOME/.npmrc .
# Dockerfile: RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
docker build --ssh default .
# Dockerfile: RUN --mount=type=ssh git clone git@bitbucket.org:org/private-lib.git
```

### Bake: several images from one file
```
docker buildx bake                      # reads docker-bake.hcl or compose.yaml
docker buildx bake --print api          # show the resolved build
docker buildx bake --set '*.platform=linux/amd64'
```

## Debug and troubleshoot

### Why did it exit?
```
docker ps -a --filter status=exited
docker inspect web --format '{{.State.ExitCode}} {{.State.OOMKilled}} {{.State.Error}}'
docker logs --since 10m --timestamps web
docker events --since 30m --filter container=web
```
Exit 137 means SIGKILL (often out of memory), 143 SIGTERM, 126 not executable, 127 command not found.

### Get inside
```
docker exec -it -u root web sh                    # as root
docker run --rm -it --entrypoint sh myapp:1.0     # override the entrypoint
docker debug web                                  # tools in a slim or distroless container (Docker Desktop)
docker run --rm -it --network container:web nicolaka/netshoot   # network tools in its namespace
docker run --rm -it --pid container:web busybox ps aux
```

### Inspect with Go templates
```
docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' web
docker inspect -f '{{json .Config.Env}}' web | jq
docker inspect -f '{{.State.Health.Status}}' web
docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}' web
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
```

### Disk is full
Prune commands delete data: volumes hold databases.
```
docker system df -v
docker builder prune --keep-storage 10GB    # build cache
docker image prune -a --filter "until=168h"
docker volume ls -f dangling=true
docker volume prune                         # unused volumes (data lost)
du -sh /var/lib/docker/containers/*/*-json.log | sort -h | tail   # big log files
```

## Networks and storage in depth

### Networks
Containers on the same user-defined network reach each other by name; the default bridge does not do DNS.
```
docker network create --driver bridge --subnet 172.30.0.0/24 shop-net
docker run -d --network shop-net --name api myapp
docker network connect shop-net web
docker network inspect shop-net
docker run --rm --network host myapp          # share the host network (Linux)
curl http://host.docker.internal:8080         # reach the host from a container (Desktop; on Linux add --add-host=host.docker.internal:host-gateway)
```

### Volumes: back up and restore
```
docker run --rm -v pgdata:/data -v "$PWD":/backup alpine tar czf /backup/pgdata.tgz -C /data .
docker run --rm -v pgdata:/data -v "$PWD":/backup alpine tar xzf /backup/pgdata.tgz -C /data
docker run --rm -v "$PWD/conf":/etc/app:ro myapp   # read-only bind mount
docker run --rm --tmpfs /tmp:size=64m myapp
```

## Security

### Run with less privilege
```
docker run --rm --user 10001:10001 --read-only --tmpfs /tmp \
  --cap-drop ALL --cap-add NET_BIND_SERVICE \
  --security-opt no-new-privileges myapp
docker run --rm --pids-limit 200 --memory 512m --cpus 1 myapp
```
Never mount /var/run/docker.sock or use --privileged unless you mean to give root on the host.

### Scan and verify images
```
docker scout quickview myapp:1.0
docker scout cves --only-severity critical,high myapp:1.0
trivy image myapp:1.0
docker buildx build --sbom=true --provenance=mode=max -t repo/app:1.0 --push .
docker pull nginx@sha256:<digest>            # pin an exact image
```

### Log in to registries
```
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <acct>.dkr.ecr.us-east-1.amazonaws.com
echo "$TOKEN" | docker login registry.example.com -u ci --password-stdin
docker logout registry.example.com
```
