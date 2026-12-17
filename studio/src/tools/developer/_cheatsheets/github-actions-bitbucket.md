---
lang: yaml
run: yaml
docs: GitHub Actions workflow syntax | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
docs: GitHub Actions contexts and expressions | https://docs.github.com/en/actions/reference/workflows-and-actions/contexts
docs: Bitbucket Pipelines configuration | https://support.atlassian.com/bitbucket-cloud/docs/bitbucket-pipelines-configuration-reference/
docs: Bitbucket Pipelines variables | https://support.atlassian.com/bitbucket-cloud/docs/variables-and-secrets/
---
GitHub Actions (.github/workflows/*.yml) and Bitbucket Pipelines (bitbucket-pipelines.yml at the repository root) for the same jobs. Parse checks each example is valid YAML and shows what it means; it does not check the CI schema. Never put secrets in the file: use repository or deployment variables.

## Shape of a pipeline

### GitHub Actions: a basic workflow
Workflows have jobs; jobs run in parallel unless one needs another; steps run in order on one runner.
```
name: CI
on:
  push:
    branches: [main]
  pull_request:
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "21"
          cache: maven
      - run: ./mvnw -B verify
```

### Bitbucket Pipelines: the same build
A pipeline is a list of steps; each step runs in a fresh Docker container from image.
```
image: maven:3.9-eclipse-temurin-21
pipelines:
  default:
    - step:
        name: Build and test
        caches:
          - maven
        script:
          - mvn -B verify
  pull-requests:
    "**":
      - step:
          name: PR build
          caches:
            - maven
          script:
            - mvn -B verify
```

### Triggers in GitHub
```
on:
  push:
    branches: [main, "release/**"]
    tags: ["v*"]
    paths: ["src/**", "pom.xml"]
  pull_request:
    branches: [main]
  schedule:
    - cron: "0 2 * * 1-5"
  workflow_dispatch:
    inputs:
      environment:
        type: choice
        options: [staging, production]
        default: staging
```

### Triggers in Bitbucket
default runs for every push with no more specific match; custom pipelines run by hand or on a schedule set in Repository settings.
```
pipelines:
  branches:
    main:
      - step:
          script:
            - ./build.sh
    "release/*":
      - step:
          script:
            - ./build.sh release
  tags:
    "v*":
      - step:
          script:
            - ./publish.sh
  custom:
    nightly-report:
      - variables:
          - name: ENVIRONMENT
            default: staging
            allowed-values:
              - staging
              - production
      - step:
          script:
            - ./report.sh "$ENVIRONMENT"
```

## Jobs, steps and parallelism

### GitHub: dependent jobs and a matrix
```
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        java: ["17", "21"]
        os: [ubuntu-latest, windows-latest]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: ${{ matrix.java }}
      - run: ./mvnw -B test
  deploy:
    needs: test
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - run: echo deploying
```

### Bitbucket: parallel steps and stages
```
pipelines:
  default:
    - parallel:
        steps:
          - step:
              name: Unit tests
              script:
                - mvn -B test
          - step:
              name: Lint
              script:
                - mvn -B checkstyle:check
    - step:
        name: Package
        script:
          - mvn -B package -DskipTests
```

### Reuse steps with YAML anchors (Bitbucket)
Define a step once under definitions and refer to it with *name; override fields with <<.
```
definitions:
  steps:
    - step: &build
        name: Build
        image: maven:3.9-eclipse-temurin-21
        caches:
          - maven
        script:
          - mvn -B verify
        artifacts:
          - target/*.jar
pipelines:
  branches:
    main:
      - step: *build
      - step:
          <<: *build
          name: Build again with a different name
```

### Reuse in GitHub: composite actions and reusable workflows
A job can call a workflow in another file (or repository) with uses.
```
jobs:
  call-build:
    uses: my-org/ci-templates/.github/workflows/java-build.yml@v2
    with:
      java-version: "21"
    secrets: inherit
```

### Conditions
```
steps:
  - name: Only on main
    if: github.ref == 'refs/heads/main'
    run: ./deploy.sh
  - name: Only when a previous step failed
    if: failure()
    run: ./notify.sh
  - name: Always, even when cancelled
    if: always()
    run: ./cleanup.sh
  - name: Only for PRs from this repository
    if: github.event_name == 'pull_request' && !github.event.pull_request.head.repo.fork
    run: ./integration.sh
```

### Bitbucket: run a step only when files change
```
- step:
    name: Frontend
    condition:
      changesets:
        includePaths:
          - "web/**"
    script:
      - cd web && npm ci && npm test
```

## Variables and secrets

### GitHub: env, secrets and outputs
Set secrets in Settings > Secrets and variables > Actions. Pass values between steps through $GITHUB_OUTPUT and $GITHUB_ENV files.
```
env:
  REGISTRY: ghcr.io
jobs:
  build:
    runs-on: ubuntu-latest
    outputs:
      version: ${{ steps.ver.outputs.version }}
    steps:
      - id: ver
        run: echo "version=$(date +%Y.%m.%d)-${GITHUB_SHA::7}" >> "$GITHUB_OUTPUT"
      - run: echo "Building ${{ steps.ver.outputs.version }}"
        env:
          API_TOKEN: ${{ secrets.API_TOKEN }}
          STAGE: ${{ vars.STAGE }}
```

### Bitbucket: variables
Set in Repository settings > Repository variables (tick Secured for secrets), or per deployment environment. Use them as shell variables. A script line containing a colon and a space must be quoted, or YAML reads it as a key.
```
pipelines:
  default:
    - step:
        script:
          - echo "Commit $BITBUCKET_COMMIT on $BITBUCKET_BRANCH, build $BITBUCKET_BUILD_NUMBER"
          - echo "Repo $BITBUCKET_REPO_FULL_NAME, tag $BITBUCKET_TAG, PR $BITBUCKET_PR_ID"
          - 'curl -H "Authorization: Bearer $API_TOKEN" https://api.example.com/hook'
```

### Useful built-in values
```
github:
  - ${{ github.sha }}
  - ${{ github.ref_name }}
  - ${{ github.repository }}
  - ${{ github.actor }}
  - ${{ github.run_number }}
  - ${{ github.event_name }}
  - ${{ runner.os }}
bitbucket:
  - $BITBUCKET_COMMIT
  - $BITBUCKET_BRANCH
  - $BITBUCKET_BUILD_NUMBER
  - $BITBUCKET_CLONE_DIR
  - $BITBUCKET_DEPLOYMENT_ENVIRONMENT
  - $BITBUCKET_WORKSPACE
```

## Caches, artifacts and services

### GitHub: cache and upload artifacts
setup-java, setup-node and setup-python have cache: built in; actions/cache is for anything else.
```
steps:
  - uses: actions/cache@v4
    with:
      path: ~/.gradle/caches
      key: gradle-${{ runner.os }}-${{ hashFiles('**/*.gradle*', '**/gradle-wrapper.properties') }}
      restore-keys: gradle-${{ runner.os }}-
  - run: ./gradlew build
  - uses: actions/upload-artifact@v4
    with:
      name: app-jar
      path: build/libs/*.jar
      retention-days: 7
```

### Bitbucket: caches, artifacts and custom caches
Artifacts pass files to later steps in the same pipeline (kept 14 days).
```
definitions:
  caches:
    gradle-wrapper: ~/.gradle/wrapper
pipelines:
  default:
    - step:
        caches:
          - gradle
          - gradle-wrapper
          - node
          - docker
        script:
          - ./gradlew build
        artifacts:
          - build/libs/**
    - step:
        script:
          - ls build/libs
```

### Service containers (databases for tests)
```
github:
  jobs:
    it:
      runs-on: ubuntu-latest
      services:
        postgres:
          image: postgres:17
          env:
            POSTGRES_PASSWORD: test
          ports: ["5432:5432"]
          options: >-
            --health-cmd pg_isready --health-interval 5s --health-retries 10
      steps:
        - uses: actions/checkout@v4
        - run: ./mvnw -B verify
bitbucket:
  definitions:
    services:
      postgres:
        image: postgres:17
        variables:
          POSTGRES_PASSWORD: test
  pipelines:
    default:
      - step:
          services:
            - postgres
          script:
            - mvn -B verify
```

## Docker images and deployments

### GitHub: build and push an image
```
jobs:
  image:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          push: true
          tags: ghcr.io/${{ github.repository }}:${{ github.sha }}
```

### Bitbucket: Docker and AWS ECR
Enable the docker service; pipes are ready-made steps.
```
pipelines:
  branches:
    main:
      - step:
          name: Build image
          services:
            - docker
          caches:
            - docker
          script:
            - docker build -t myapp:$BITBUCKET_COMMIT .
            - pipe: atlassian/aws-ecr-push-image:2.4.2
              variables:
                AWS_ACCESS_KEY_ID: $AWS_ACCESS_KEY_ID
                AWS_SECRET_ACCESS_KEY: $AWS_SECRET_ACCESS_KEY
                AWS_DEFAULT_REGION: eu-west-1
                IMAGE_NAME: myapp
                TAGS: $BITBUCKET_COMMIT
```

### Deployment environments and manual approval
GitHub: protection rules (required reviewers) are set on the environment in Settings. Bitbucket: trigger manual pauses until someone presses Run.
```
github:
  jobs:
    production:
      runs-on: ubuntu-latest
      environment:
        name: production
        url: https://app.example.com
      steps:
        - run: ./deploy.sh production
bitbucket:
  pipelines:
    branches:
      main:
        - step:
            name: Deploy to staging
            deployment: staging
            script:
              - ./deploy.sh staging
        - step:
            name: Deploy to production
            deployment: production
            trigger: manual
            script:
              - ./deploy.sh production
```

### Concurrency, timeouts and runner size
```
github:
  concurrency:
    group: deploy-${{ github.ref }}
    cancel-in-progress: true
  jobs:
    build:
      runs-on: ubuntu-latest
      timeout-minutes: 30
bitbucket:
  options:
    max-time: 30
    size: 2x
  pipelines:
    default:
      - step:
          size: 4x
          max-time: 60
          script:
            - ./heavy-build.sh
```

## Debugging and tips

### Run and inspect from the command line
```shell norun
gh workflow list
gh workflow run deploy.yml -f environment=staging
gh run list --limit 5
gh run watch
gh run view --log-failed
gh run rerun <run-id> --failed
actionlint .github/workflows/*.yml          # lint workflow files
act -j build                                 # run a GitHub job locally in Docker
```

### Debug logs and validation
GitHub: re-run with debug logging, or set the repository variable ACTIONS_STEP_DEBUG to true. Bitbucket: validate the file in the online validator, and run the step's image locally to reproduce.
```shell norun
docker run -it --rm -v "$PWD":/build -w /build maven:3.9-eclipse-temurin-21 bash
# then paste the step's script lines one by one
```

### Security habits
Give the token only the permissions a job needs, pin third-party actions to a full commit SHA, and pass untrusted values (PR titles, branch names) through env rather than straight into run.
```
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - name: Avoid script injection
        env:
          TITLE: ${{ github.event.pull_request.title }}
        run: echo "$TITLE"
```
