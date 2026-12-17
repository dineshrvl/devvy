---
lang: java
docs: Spring Boot reference | https://docs.spring.io/spring-boot/index.html
docs: Common application properties | https://docs.spring.io/spring-boot/appendix/application-properties/index.html
docs: Spring Data JPA | https://docs.spring.io/spring-data/jpa/reference/
docs: Spring Initializr | https://start.spring.io/
---
Spring Boot 3.5 and 4.0 (Java 17+, Jakarta EE namespaces: jakarta.*, not javax.*). Examples are fragments to copy into a project; generate a new one at start.spring.io. Configuration examples use application.yml; the .properties form is the same keys with dots.

## Project and running

### Create and run
```shell
curl https://start.spring.io/starter.zip -d dependencies=web,actuator,data-jpa,postgresql,validation \
  -d javaVersion=21 -d type=maven-project -d name=api -o api.zip
./mvnw spring-boot:run                                   # Maven
./gradlew bootRun                                        # Gradle
./mvnw spring-boot:run -Dspring-boot.run.profiles=dev
./mvnw clean package && java -jar target/api-0.0.1-SNAPSHOT.jar --server.port=9090
./mvnw spring-boot:build-image                           # OCI image with buildpacks, no Dockerfile
```

### Main class
@SpringBootApplication = @Configuration + @EnableAutoConfiguration + @ComponentScan of this package and below, so keep it in the root package.
```
@SpringBootApplication
public class ApiApplication {
    public static void main(String[] args) {
        SpringApplication.run(ApiApplication.class, args);
    }
}
```

### Dockerfile for a Boot jar
The simplest image. For faster rebuilds, extract the jar into layers (java -Djarmode=tools -jar app.jar extract --layers) and copy each layer separately.
```dockerfile
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY target/*.jar app.jar
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75"
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
```

## Beans and dependency injection

### Stereotypes
```
@Component      // a general bean
@Service        // business logic
@Repository     // data access (translates DB exceptions)
@RestController // @Controller + @ResponseBody: returns JSON
@Configuration  // a class of @Bean methods
```

### Constructor injection
Prefer constructor injection with final fields; with one constructor no @Autowired is needed.
```
@Service
public class FlightService {
    private final FlightRepository repo;
    private final Clock clock;

    public FlightService(FlightRepository repo, Clock clock) {
        this.repo = repo;
        this.clock = clock;
    }
}
```

### @Bean, @Primary, @Qualifier, conditions
```
@Configuration
public class AppConfig {
    @Bean
    Clock clock() { return Clock.systemUTC(); }

    @Bean @Primary
    RestClient defaultClient(RestClient.Builder b) { return b.baseUrl("https://api.example.com").build(); }

    @Bean("billingClient")
    RestClient billingClient(RestClient.Builder b) { return b.baseUrl("https://billing.example.com").build(); }

    @Bean
    @ConditionalOnProperty(name = "feature.cache", havingValue = "true")
    CacheWarmer cacheWarmer() { return new CacheWarmer(); }
}
// elsewhere: public Billing(@Qualifier("billingClient") RestClient client) { ... }
```

### Run code at startup and on a schedule
```
@Component
class Startup implements ApplicationRunner {
    public void run(ApplicationArguments args) { /* once, after the context starts */ }
}

@EnableScheduling   // on a @Configuration class
@Component
class Jobs {
    @Scheduled(fixedDelayString = "PT30S")
    void poll() { }
    @Scheduled(cron = "0 0 2 * * *", zone = "UTC")   // sec min hour day month weekday
    void nightly() { }
}
```

## Web layer

### REST controller
```
@RestController
@RequestMapping("/api/flights")
public class FlightController {
    private final FlightService service;
    FlightController(FlightService service) { this.service = service; }

    @GetMapping
    List<FlightDto> list(@RequestParam(defaultValue = "0") int page,
                         @RequestParam(required = false) String tail) { return service.find(tail, page); }

    @GetMapping("/{id}")
    FlightDto get(@PathVariable long id) { return service.get(id); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    FlightDto create(@Valid @RequestBody CreateFlight body) { return service.create(body); }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> delete(@PathVariable long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }
}
```

### Validation
Needs spring-boot-starter-validation. @Valid on the parameter turns failures into 400 responses.
```
public record CreateFlight(
    @NotBlank @Size(max = 10) String tail,
    @NotNull @FutureOrPresent Instant departure,
    @Min(0) @Max(500) int passengers,
    @Email String contact
) {}
```

### Errors as Problem Details (RFC 9457)
Set spring.mvc.problemdetails.enabled=true for the built-in errors; map your own exceptions here.
```
@RestControllerAdvice
class ApiErrors {
    @ExceptionHandler(NotFoundException.class)
    ProblemDetail notFound(NotFoundException e) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage());
        pd.setTitle("Not found");
        return pd;
    }
}
```

### Call other services with RestClient
RestClient (Boot 3.2+) is the synchronous replacement for RestTemplate; WebClient is the reactive one.
```
@Service
class WeatherClient {
    private final RestClient http;
    WeatherClient(RestClient.Builder builder) {
        this.http = builder.baseUrl("https://api.weather.example").build();
    }
    Forecast forecast(String icao) {
        return http.get().uri("/forecast/{icao}", icao)
                   .header("Authorization", "Bearer " + token())
                   .retrieve()
                   .onStatus(HttpStatusCode::is4xxClientError, (req, res) -> { throw new NotFoundException(icao); })
                   .body(Forecast.class);
    }
}
```

## Configuration

### application.yml basics
```yaml
server:
  port: 8080
  servlet:
    context-path: /api
  shutdown: graceful
spring:
  application:
    name: flight-api
  datasource:
    url: jdbc:postgresql://localhost:5432/flights
    username: app
    password: ${DB_PASSWORD}
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
logging:
  level:
    root: INFO
    com.example.flights: DEBUG
    org.hibernate.SQL: DEBUG
```

### Profiles
Activate with SPRING_PROFILES_ACTIVE=prod, --spring.profiles.active=prod, or -Dspring.profiles.active=prod. application-prod.yml overrides application.yml.
```yaml
spring:
  config:
    activate:
      on-profile: prod
  datasource:
    url: jdbc:postgresql://db.prod.internal:5432/flights
---
spring:
  config:
    activate:
      on-profile: dev
logging:
  level:
    root: DEBUG
```

### Where properties come from (later wins)
```
application.yml in the jar
application-{profile}.yml in the jar
application.yml / application-{profile}.yml next to the jar or in ./config/
OS environment variables       SPRING_DATASOURCE_URL  ->  spring.datasource.url
Java system properties         -Dserver.port=9090
Command-line arguments         --server.port=9090
spring.config.import=optional:file:/etc/app/extra.yml   # pull in more files
```

### Typed configuration
```
@ConfigurationProperties(prefix = "shop")
public record NmsProperties(URI baseUrl, Duration timeout, List<String> regions) {}

@SpringBootApplication
@ConfigurationPropertiesScan
public class ApiApplication { }

// application.yml:  shop.base-url, shop.timeout: 5s, shop.regions: [eu, us]
// or for one value: @Value("${shop.timeout:5s}") Duration timeout
```

## Data (JPA)

### Entity and repository
```
@Entity
@Table(name = "flights")
public class Flight {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 10)
    private String tail;
    private Instant departure;
    @ManyToOne(fetch = FetchType.LAZY)
    private Airline airline;
    @Version
    private long version;       // optimistic locking
}

public interface FlightRepository extends JpaRepository<Flight, Long> {
    List<Flight> findByTailOrderByDepartureDesc(String tail);
    Optional<Flight> findFirstByTail(String tail);
    long countByDepartureAfter(Instant t);
    Page<Flight> findByAirlineCode(String code, Pageable page);
}
```

### Custom queries
```
@Query("select f from Flight f join fetch f.airline where f.departure > :since")
List<Flight> recentWithAirline(@Param("since") Instant since);       // join fetch avoids N+1

@Query(value = "select * from flights where tail = ?1", nativeQuery = true)
List<Flight> nativeByTail(String tail);

@Modifying
@Query("update Flight f set f.tail = :to where f.tail = :from")
int renameTail(String from, String to);     // needs @Transactional on the caller

record FlightSummary(String tail, Instant departure) {}
List<FlightSummary> findByAirlineCode(String code);   // projection: only those columns
```

### Transactions
@Transactional works only on public methods called from another bean (not this.method()). Runtime exceptions roll back; checked ones do not unless rollbackFor says so.
```
@Service
public class TransferService {
    @Transactional
    public void move(long from, long to) { /* both writes commit or neither */ }

    @Transactional(readOnly = true)
    public List<Flight> report() { return repo.findAll(); }

    @Transactional(propagation = Propagation.REQUIRES_NEW, rollbackFor = Exception.class)
    public void audit(String msg) { }
}
```

### Paging and sorting
```
Page<Flight> page = repo.findAll(PageRequest.of(0, 50, Sort.by("departure").descending()));
page.getContent(); page.getTotalElements(); page.hasNext();
// in a controller: list(Pageable pageable)  ->  ?page=0&size=50&sort=departure,desc
```

### Database migrations
Add flyway-core (and flyway-database-postgresql); scripts go in src/main/resources/db/migration as V1__init.sql, V2__add_index.sql. Never edit a script that already ran.
```yaml
spring:
  flyway:
    enabled: true
    baseline-on-migrate: true
  jpa:
    hibernate:
      ddl-auto: validate
```

## Actuator and operations

### Expose endpoints
Only health is exposed over HTTP by default. Do not expose env, heapdump or loggers publicly.
```yaml
management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics,prometheus,loggers
  endpoint:
    health:
      show-details: when-authorized
      probes:
        enabled: true
  server:
    port: 8081
```

### Useful endpoints
```shell
curl localhost:8081/actuator/health
curl localhost:8081/actuator/health/liveness            # Kubernetes livenessProbe
curl localhost:8081/actuator/health/readiness           # Kubernetes readinessProbe
curl localhost:8081/actuator/metrics/http.server.requests
curl localhost:8081/actuator/prometheus                 # needs micrometer-registry-prometheus
curl -X POST localhost:8081/actuator/loggers/com.example -H 'Content-Type: application/json' -d '{"configuredLevel":"DEBUG"}'
curl localhost:8081/actuator/threaddump
```

### Custom health check and metric
```
@Component
class KafkaHealth implements HealthIndicator {
    public Health health() {
        return brokerUp() ? Health.up().withDetail("brokers", 3).build() : Health.down().build();
    }
}

@Service
class Ingest {
    private final Counter received;
    Ingest(MeterRegistry registry) { this.received = registry.counter("ingest.records", "source", "kafka"); }
    void on(Record r) { received.increment(); }
}
```

## Testing

### Test slices
Slices start only part of the app, so they are faster than @SpringBootTest.
```
@SpringBootTest                       // whole app; add webEnvironment = RANDOM_PORT for real HTTP
@WebMvcTest(FlightController.class)   // controllers only; mock the services
@DataJpaTest                          // repositories with an embedded or Testcontainers DB
@JsonTest                             // Jackson mapping
@RestClientTest(WeatherClient.class)  // RestClient with a mock server
```

### Controller test with MockMvc
@MockitoBean replaces the deprecated @MockBean (Boot 3.4+).
```
@WebMvcTest(FlightController.class)
class FlightControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean FlightService service;

    @Test
    void getsAFlight() throws Exception {
        when(service.get(1L)).thenReturn(new FlightDto(1L, "N123"));
        mvc.perform(get("/api/flights/1"))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.tail").value("N123"));
    }
}
```

### Real databases with Testcontainers
@ServiceConnection (Boot 3.1+) wires the container's URL and credentials in for you.
```
@SpringBootTest
@Testcontainers
class FlightRepositoryIT {
    @Container @ServiceConnection
    static PostgreSQLContainer<?> db = new PostgreSQLContainer<>("postgres:17");

    @Autowired FlightRepository repo;

    @Test
    void savesAndFinds() {
        repo.save(new Flight("N123"));
        assertThat(repo.findFirstByTail("N123")).isPresent();
    }
}
```

## Common properties

### Server, JSON and logging
```ini
server.port=8080
server.compression.enabled=true
server.forward-headers-strategy=framework
spring.servlet.multipart.max-file-size=50MB
spring.jackson.default-property-inclusion=non_null
spring.jackson.serialization.write-dates-as-timestamps=false
spring.threads.virtual.enabled=true
logging.file.name=/var/log/app/app.log
logging.structured.format.console=ecs
spring.lifecycle.timeout-per-shutdown-phase=30s
```

### Data sources and pools
```ini
spring.datasource.hikari.maximum-pool-size=20
spring.datasource.hikari.connection-timeout=5000
spring.jpa.properties.hibernate.jdbc.batch_size=500
spring.jpa.show-sql=false
spring.data.redis.host=localhost
spring.kafka.bootstrap-servers=localhost:9092
```
