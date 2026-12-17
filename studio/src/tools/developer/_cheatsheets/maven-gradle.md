---
lang: shell
docs: Maven guides | https://maven.apache.org/guides/
docs: Maven lifecycle reference | https://maven.apache.org/guides/introduction/introduction-to-the-lifecycle.html
docs: Gradle user manual | https://docs.gradle.org/current/userguide/userguide.html
docs: Gradle command-line interface | https://docs.gradle.org/current/userguide/command_line_interface.html
---
The two Java build tools side by side: Maven 3.9 (pom.xml) and Gradle 8 and 9 (build.gradle.kts or build.gradle). Use the wrapper the project ships (./mvnw, ./gradlew, mvnw.cmd and gradlew.bat on Windows) so everyone builds with the same version.

## Everyday builds

### Build, test, package
```
./mvnw clean package              # compile, test, jar in target/
./mvnw clean verify               # also integration tests (failsafe) and checks
./mvnw clean install              # and copy to ~/.m2/repository for other local projects

./gradlew build                   # compile, test, jar in build/libs/
./gradlew clean build
./gradlew assemble                # jar without running tests
./gradlew publishToMavenLocal     # like mvn install
```

### Skip tests (use sparingly)
```
./mvnw package -DskipTests        # compile tests, do not run them
./mvnw package -Dmaven.test.skip=true   # do not even compile tests
./gradlew build -x test           # exclude the test task
```

### Run one test
```
./mvnw test -Dtest=FlightServiceTest
./mvnw test -Dtest='FlightServiceTest#savesFlight'
./mvnw test -Dtest='*IT' -Dsurefire.failIfNoSpecifiedTests=false
./mvnw verify -Dit.test=FlightRepositoryIT          # failsafe integration test

./gradlew test --tests FlightServiceTest
./gradlew test --tests 'com.example.FlightServiceTest.savesFlight'
./gradlew test --tests '*IT'
./gradlew test --rerun            # run even if up to date
```

### Multi-module builds
```
./mvnw -pl api -am package        # module api and the modules it needs
./mvnw -pl api,worker clean install
./mvnw -rf :worker install        # resume from a module after a failure
./mvnw -T 1C install              # parallel, one thread per core

./gradlew :api:build              # one subproject
./gradlew :api:test --tests '*Flight*'
./gradlew build --parallel
./gradlew projects                # list subprojects
```

### Offline, quiet, debug
```
./mvnw -o package                 # offline: only the local repository
./mvnw -q package                 # quiet
./mvnw -X package                 # debug output
./mvnw -U package                 # force a check for updated snapshots

./gradlew build --offline
./gradlew build -q
./gradlew build --info            # or --debug, --stacktrace
./gradlew build --refresh-dependencies
./gradlew build --scan            # upload a build scan (shares build details with Gradle's servers)
```

## Dependencies

### Show the dependency tree
```
./mvnw dependency:tree
./mvnw dependency:tree -Dincludes=com.fasterxml.jackson.core   # who pulls in Jackson
./mvnw dependency:tree -Dverbose                             # also conflicts that lost
./mvnw dependency:analyze          # declared but unused, used but undeclared

./gradlew dependencies --configuration runtimeClasspath
./gradlew :api:dependencies --configuration compileClasspath
./gradlew dependencyInsight --dependency jackson-databind --configuration runtimeClasspath
```

### Updates and resolution
```
./mvnw versions:display-dependency-updates
./mvnw versions:display-plugin-updates
./mvnw versions:set -DnewVersion=1.4.0          # set the project version (all modules)
./mvnw dependency:resolve
./mvnw dependency:copy-dependencies -DoutputDirectory=lib

./gradlew dependencyUpdates                     # needs the com.github.ben-manes.versions plugin
./gradlew dependencies --write-locks            # lock files (with dependency locking on)
```

### Add a dependency
Maven scopes: compile (default), provided, runtime, test. Gradle configurations: implementation, compileOnly, runtimeOnly, testImplementation.
```xml
<dependency>
  <groupId>org.postgresql</groupId>
  <artifactId>postgresql</artifactId>
  <version>42.7.4</version>
  <scope>runtime</scope>
</dependency>
```

### The same in Gradle (Kotlin DSL)
```kotlin
dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web")
    runtimeOnly("org.postgresql:postgresql:42.7.4")
    compileOnly("org.projectlombok:lombok:1.18.36")
    annotationProcessor("org.projectlombok:lombok:1.18.36")
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    implementation(platform("software.amazon.awssdk:bom:2.29.0"))   // a BOM: versions for the SDK
    implementation("software.amazon.awssdk:s3")
}
```

### Exclusions and forced versions
```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
  <exclusions>
    <exclusion>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-tomcat</artifactId>
    </exclusion>
  </exclusions>
</dependency>
<!-- pin a transitive version for the whole build -->
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>com.fasterxml.jackson.core</groupId>
      <artifactId>jackson-databind</artifactId>
      <version>2.18.2</version>
    </dependency>
  </dependencies>
</dependencyManagement>
```

### Exclusions and constraints in Gradle
```kotlin
dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web") {
        exclude(group = "org.springframework.boot", module = "spring-boot-starter-tomcat")
    }
    constraints {
        implementation("com.fasterxml.jackson.core:jackson-databind:2.18.2") {
            because("CVE fix")
        }
    }
}
configurations.all {
    exclude(group = "commons-logging", module = "commons-logging")
}
```

### Version catalog (Gradle)
gradle/libs.versions.toml keeps versions in one place; refer to them as libs.xxx.
```toml
[versions]
spring-boot = "3.5.0"
jackson = "2.18.2"

[libraries]
jackson-databind = { module = "com.fasterxml.jackson.core:jackson-databind", version.ref = "jackson" }
postgres = "org.postgresql:postgresql:42.7.4"

[plugins]
spring-boot = { id = "org.springframework.boot", version.ref = "spring-boot" }
```

## Build files

### Minimal pom.xml
```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.0</version>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>api</artifactId>
  <version>1.0.0-SNAPSHOT</version>
  <properties>
    <java.version>21</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
  </dependencies>
  <build>
    <plugins>
      <plugin>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
      </plugin>
    </plugins>
  </build>
</project>
```

### Minimal build.gradle.kts
```kotlin
plugins {
    java
    id("org.springframework.boot") version "3.5.0"
    id("io.spring.dependency-management") version "1.1.7"
}
group = "com.example"
version = "1.0.0-SNAPSHOT"
java {
    toolchain { languageVersion = JavaLanguageVersion.of(21) }
}
repositories { mavenCentral() }
dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web")
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}
tasks.test { useJUnitPlatform() }
```

### Lifecycle and tasks compared
```
Maven phase          Gradle task           What happens
validate             -                     check the project is correct
compile              compileJava           compile main code
test                 test                  unit tests
package              jar / bootJar         build the jar
verify               check                 integration tests and checks
install              publishToMavenLocal   copy to the local repository
deploy               publish               upload to a remote repository
clean                clean                 delete target/ or build/
```

## Profiles, properties and settings

### Maven profiles
```xml
<profiles>
  <profile>
    <id>ci</id>
    <properties>
      <skipITs>false</skipITs>
    </properties>
  </profile>
</profiles>
```

### Use profiles and properties
```
./mvnw package -Pci                   # activate a profile
./mvnw package -Pci,!local            # and deactivate another
./mvnw help:active-profiles
./mvnw help:effective-pom             # the full pom after parents and profiles
./mvnw package -Drevision=1.4.0       # set a property

./gradlew build -Penv=prod            # project property: findProperty("env")
./gradlew build -Dorg.gradle.jvmargs=-Xmx2g
./gradlew properties
```

### Private repositories and credentials
Keep credentials in ~/.m2/settings.xml or ~/.gradle/gradle.properties, never in the project.
```xml
<!-- ~/.m2/settings.xml -->
<settings>
  <servers>
    <server>
      <id>company-nexus</id>
      <username>${env.NEXUS_USER}</username>
      <password>${env.NEXUS_TOKEN}</password>
    </server>
  </servers>
  <mirrors>
    <mirror>
      <id>company-nexus</id>
      <mirrorOf>*</mirrorOf>
      <url>https://nexus.example.com/repository/maven-public/</url>
    </mirror>
  </mirrors>
</settings>
```

### Gradle repository with credentials
```kotlin
repositories {
    mavenCentral()
    maven {
        name = "companyNexus"
        url = uri("https://nexus.example.com/repository/maven-public/")
        credentials(PasswordCredentials::class)   // reads companyNexusUsername / companyNexusPassword
    }
}
```

## Wrappers, caches and speed

### Wrappers
Commit the wrapper scripts and the wrapper properties file; set the version once.
```
mvn wrapper:wrapper -Dmaven=3.9.9            # creates mvnw, mvnw.cmd, .mvn/wrapper/
./gradlew wrapper --gradle-version 9.1.0     # upgrade Gradle (run twice to update the scripts too)
./gradlew --version
./mvnw --version
chmod +x mvnw gradlew                        # "permission denied" after a checkout on Windows
```

### Gradle speed settings
gradle.properties in the project (or ~/.gradle for your machine).
```ini
org.gradle.parallel=true
org.gradle.caching=true
org.gradle.configuration-cache=true
org.gradle.jvmargs=-Xmx3g -XX:+UseParallelGC
```

### Daemon and caches
Deleting caches forces everything to download again.
```
./gradlew --stop                    # stop Gradle daemons
./gradlew --status
rm -rf ~/.gradle/caches/            # clear the Gradle cache (slow next build)
rm -rf ~/.m2/repository/com/example # clear one group from the Maven cache
./mvnw dependency:purge-local-repository
```

### Common fixes
```
"Could not resolve dependencies"   check proxy/mirror in settings.xml, run with -U, then -X for detail
"Unsupported class file major version 65"   tool runs on an older JDK than the code: check JAVA_HOME (65 = Java 21)
"invalid target release: 21"       Maven runs on an older JDK: java -version, mvn -v
Tests pass in IDE, fail in build   different JDK, or test order: run ./mvnw test -X
Gradle "configuration cache problems"   see the HTML report path printed; fix or turn the cache off
```
