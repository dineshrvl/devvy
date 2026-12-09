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
