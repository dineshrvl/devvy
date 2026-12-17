---
lang: java
docs: Java SE API | https://docs.oracle.com/en/java/javase/25/docs/api/
docs: dev.java tutorials | https://dev.java/learn/
---
Java 21 and 25 (LTS). Complete programs (marked Run) run on the Devvy engine with a JDK installed on this computer (java Main.java); snippets are for copying.

## Basics

### A complete program
```run=java
import java.util.*;

public class Main {
    public static void main(String[] args) {
        var names = List.of("Ada", "Linus", "Grace");
        for (var n : names) {
            System.out.printf("%-6s %d%n", n, n.length());
        }
        System.out.println(String.join(", ", names));
    }
}
```

### Variables and types
```
int count = 0;
long big = 10_000_000_000L;
double price = 9.99;
boolean ok = true;
char c = 'A';
var list = new ArrayList<String>();   // local type inference
final String NAME = "fixed";
int n = Integer.parseInt("42");
String s = String.valueOf(n);
```

### Strings and text blocks
```
String s = "Hello, World";
s.toLowerCase(); s.contains("World"); s.split(", "); s.substring(0, 5);
s.strip(); s.isBlank(); "ab".repeat(3); s.chars().filter(Character::isUpperCase).count();
String json = """
    {"name": "%s", "age": %d}
    """.formatted("Ada", 36);
var sb = new StringBuilder().append("a").append(1);
```

### Control flow and switch expressions
```
String size = switch (n) {
    case 0 -> "none";
    case 1, 2, 3 -> "few";
    default -> {
        if (n < 0) throw new IllegalArgumentException("negative");
        yield "many";
    }
};
for (int i = 0; i < 10; i++) { }
for (String item : list) { }
while (it.hasNext()) { }
```

## Classes

### Records
Immutable data carriers with equals, hashCode and toString.
```
record Point(int x, int y) {
    Point {                                   // compact constructor
        if (x < 0) throw new IllegalArgumentException("x < 0");
    }
    double dist() { return Math.hypot(x, y); }
}
var p = new Point(3, 4);
System.out.println(p.x() + " " + p.dist() + " " + p);
```

### Classes, interfaces and inheritance
```
public interface Shape { double area(); default String label() { return "shape"; } }
public abstract class Base implements Shape { protected final String id; Base(String id) { this.id = id; } }
public class Circle extends Base {
    private final double r;
    public Circle(String id, double r) { super(id); this.r = r; }
    @Override public double area() { return Math.PI * r * r; }
}
```

### Sealed types and pattern matching
```run=java
public class Main {
    sealed interface Shape permits Circle, Rect {}
    record Circle(double r) implements Shape {}
    record Rect(double w, double h) implements Shape {}

    static double area(Shape s) {
        return switch (s) {
            case Circle c -> Math.PI * c.r() * c.r();
            case Rect(double w, double h) when w == h -> w * w;
            case Rect(double w, double h) -> w * h;
        };
    }

    public static void main(String[] args) {
        Object o = "text";
        if (o instanceof String str && !str.isEmpty()) System.out.println(str.length());
        System.out.printf("%.2f %.2f%n", area(new Circle(1)), area(new Rect(2, 3)));
    }
}
```

### Enums
```
enum Level {
    LOW(1), HIGH(3);
    private final int weight;
    Level(int w) { weight = w; }
    int weight() { return weight; }
}
Level l = Level.valueOf("HIGH");
for (Level x : Level.values()) System.out.println(x + " " + x.ordinal());
```

## Collections

### List, Map, Set
```
List<Integer> nums = new ArrayList<>(List.of(3, 1, 2));
nums.add(4); nums.sort(Comparator.naturalOrder()); nums.removeIf(x -> x > 3);
Map<String, Integer> ages = new HashMap<>();
ages.put("ada", 36); ages.getOrDefault("bob", 0); ages.merge("ada", 1, Integer::sum);
ages.computeIfAbsent("lin", k -> 29);
for (var e : ages.entrySet()) System.out.println(e.getKey() + "=" + e.getValue());
Set<String> set = new TreeSet<>(Set.of("b", "a"));   // sorted
List<Integer> fixed = List.of(1, 2);                  // immutable
nums.getFirst(); nums.getLast(); nums.reversed();      // Java 21 sequenced collections
```

### Streams
```run=java
import java.util.*;
import java.util.stream.*;

public class Main {
    record Order(String customer, double total) {}

    public static void main(String[] args) {
        var orders = List.of(new Order("ada", 30), new Order("bo", 12), new Order("ada", 50));
        double big = orders.stream().filter(o -> o.total() > 20).mapToDouble(Order::total).sum();
        Map<String, Double> byCustomer = orders.stream()
            .collect(Collectors.groupingBy(Order::customer, TreeMap::new, Collectors.summingDouble(Order::total)));
        List<String> names = orders.stream().map(Order::customer).distinct().sorted().toList();
        String csv = IntStream.rangeClosed(1, 5).mapToObj(Integer::toString).collect(Collectors.joining(","));
        System.out.println(big + " " + byCustomer + " " + names + " " + csv);
    }
}
```

### Optional
```
Optional<String> email = findEmail(id);
String e = email.map(String::toLowerCase).orElse("none");
email.ifPresent(System.out::println);
String must = email.orElseThrow(() -> new NoSuchElementException("no email"));
```

## Errors and I/O

### Exceptions and try-with-resources
```
try (var reader = Files.newBufferedReader(Path.of("data.txt"))) {
    String line;
    while ((line = reader.readLine()) != null) System.out.println(line);
} catch (NoSuchFileException e) {
    System.err.println("missing: " + e.getFile());
} catch (IOException e) {
    throw new UncheckedIOException(e);
} finally {
    System.out.println("done");
}
```

### Files
```
Path p = Path.of("out", "notes.txt");
Files.createDirectories(p.getParent());
Files.writeString(p, "hello\n");
String text = Files.readString(p);
List<String> lines = Files.readAllLines(p);
try (var files = Files.list(Path.of("."))) { files.forEach(System.out::println); }
```

### Dates and times
```
var today = LocalDate.now();
var due = today.plusDays(30);
var meeting = ZonedDateTime.of(2026, 3, 14, 9, 30, 0, 0, ZoneId.of("Europe/London"));
String iso = Instant.now().toString();
long days = ChronoUnit.DAYS.between(today, due);
String f = DateTimeFormatter.ofPattern("dd MMM yyyy").format(today);
```

## Concurrency

### Virtual threads (Java 21)
```
try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
    List<Future<String>> results = urls.stream().map(u -> executor.submit(() -> fetch(u))).toList();
    for (var r : results) System.out.println(r.get());
}
Thread.ofVirtual().start(() -> System.out.println("hi"));
```

### CompletableFuture
```
CompletableFuture<String> f = CompletableFuture.supplyAsync(() -> load(1))
    .thenApply(String::toUpperCase)
    .exceptionally(ex -> "fallback")
    .orTimeout(2, TimeUnit.SECONDS);
String result = f.join();
```

## Tooling

### Build tools
```shell
java Main.java                 # run a single file without compiling first
javac -d out src/*.java && java -cp out Main
mvn clean package              # Maven
mvn -q dependency:tree
./gradlew build                # Gradle
./gradlew test --tests 'UserTest'
jshell                         # interactive shell
```

### JUnit 5 test
```
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class CalcTest {
    @Test void adds() { assertEquals(4, 2 + 2); }
    @Test void throwsOnNegative() { assertThrows(IllegalArgumentException.class, () -> new Point(-1, 0)); }
}
```

## Streams and collectors

### Collectors you reach for
```run=java
import java.util.*;
import java.util.function.Function;
import java.util.stream.*;

public class Main {
    record Emp(String name, String dept, double salary, List<String> skills) {}

    public static void main(String[] args) {
        var emps = List.of(
            new Emp("Ada", "eng", 120, List.of("java", "sql")),
            new Emp("Bo", "eng", 95, List.of("go")),
            new Emp("Cy", "ops", 80, List.of("k8s", "java")));

        Map<String, List<String>> namesByDept = emps.stream()
            .collect(Collectors.groupingBy(Emp::dept, Collectors.mapping(Emp::name, Collectors.toList())));
        Map<String, Long> countByDept = emps.stream().collect(Collectors.groupingBy(Emp::dept, Collectors.counting()));
        Map<Boolean, List<String>> rich = emps.stream()
            .collect(Collectors.partitioningBy(e -> e.salary() >= 100, Collectors.mapping(Emp::name, Collectors.toList())));
        Map<String, Emp> byName = emps.stream().collect(Collectors.toMap(Emp::name, Function.identity()));
        Map<String, Double> maxByDept = emps.stream()
            .collect(Collectors.toMap(Emp::dept, Emp::salary, Math::max, TreeMap::new));   // merge on duplicate keys
        DoubleSummaryStatistics stats = emps.stream().mapToDouble(Emp::salary).summaryStatistics();
        Set<String> skills = emps.stream().flatMap(e -> e.skills().stream()).collect(Collectors.toCollection(TreeSet::new));
        Optional<Emp> top = emps.stream().max(Comparator.comparingDouble(Emp::salary));
        String joined = emps.stream().map(Emp::name).collect(Collectors.joining(", ", "[", "]"));

        System.out.println(namesByDept + "\n" + countByDept + "\n" + rich + "\n" + byName.keySet());
        System.out.println(maxByDept + " " + stats.getAverage() + " " + skills + " " + top.map(Emp::name).orElse("-") + " " + joined);
    }
}
```

### Sorting with Comparator
```
list.sort(Comparator.comparing(Emp::dept)
    .thenComparing(Emp::salary, Comparator.reverseOrder())
    .thenComparing(Emp::name, String.CASE_INSENSITIVE_ORDER));
list.sort(Comparator.comparing(Emp::manager, Comparator.nullsLast(Comparator.naturalOrder())));
var top3 = list.stream().sorted(Comparator.comparingDouble(Emp::salary).reversed()).limit(3).toList();
```

### Stream building blocks
```
Stream.of("a", "b"); Arrays.stream(array); list.stream(); map.entrySet().stream();
IntStream.range(0, 10); IntStream.rangeClosed(1, 5).boxed().toList();
Stream.iterate(1, x -> x < 1000, x -> x * 2);           // 1, 2, 4 ... 512
Stream.generate(UUID::randomUUID).limit(3);
stream.takeWhile(x -> x < 10).dropWhile(x -> x < 3);
stream.peek(x -> log.debug("saw {}", x));               // debugging only
stream.mapMulti((x, sink) -> { if (x > 0) sink.accept(x * 2); });
stream.reduce(0, Integer::sum); stream.anyMatch(...); stream.noneMatch(...);
list.parallelStream()   // only for large CPU-bound work, never for I/O
```

### Functional interfaces
```
Function<String, Integer> len = String::length;
BiFunction<Integer, Integer, Integer> add = Integer::sum;
Supplier<List<String>> fresh = ArrayList::new;
Consumer<String> print = System.out::println;
Predicate<String> blank = String::isBlank;
UnaryOperator<String> upper = String::toUpperCase;
Function<String, String> trimUpper = ((Function<String, String>) String::strip).andThen(String::toUpperCase);
Predicate<String> present = blank.negate().and(s -> s.length() < 50);
```

## Optional and null safety

### Optional patterns
Return Optional from lookups; do not use it for fields or parameters.
```
Optional<User> u = repo.findById(id);
String city = u.map(User::address).map(Address::city).orElse("unknown");
User user = u.orElseThrow(() -> new NotFoundException("user " + id));
u.filter(User::active).ifPresentOrElse(this::notify, () -> log.warn("no active user {}", id));
Optional<User> any = u.or(() -> repo.findByEmail(email));         // fallback lookup
List<User> found = ids.stream().map(repo::findById).flatMap(Optional::stream).toList();
Optional.ofNullable(map.get(key)).orElseGet(this::expensiveDefault);   // orElseGet is lazy
Objects.requireNonNull(arg, "arg"); Objects.requireNonNullElse(name, "anon");
```

## Collections in depth

### Choosing a collection
```plaintext
List:  ArrayList (default), LinkedList (rarely better), CopyOnWriteArrayList (many readers)
Set:   HashSet, LinkedHashSet (insertion order), TreeSet (sorted), EnumSet
Map:   HashMap, LinkedHashMap (insertion or access order: LRU), TreeMap (sorted), EnumMap, ConcurrentHashMap
Queue: ArrayDeque (stack or queue), PriorityQueue (heap), LinkedBlockingQueue (producer/consumer)
Immutable: List.of / Set.of / Map.of (no nulls), List.copyOf(x), Collections.unmodifiableList(x) (a view)
```

### Deque, PriorityQueue, TreeMap and LRU cache
```run=java
import java.util.*;

public class Main {
    static class Lru<K, V> extends LinkedHashMap<K, V> {
        private final int max;
        Lru(int max) { super(16, 0.75f, true); this.max = max; }      // access order
        @Override protected boolean removeEldestEntry(Map.Entry<K, V> e) { return size() > max; }
    }

    public static void main(String[] args) {
        Deque<Integer> stack = new ArrayDeque<>();
        stack.push(1); stack.push(2);
        Deque<Integer> queue = new ArrayDeque<>();
        queue.offer(1); queue.offer(2);
        System.out.println(stack.pop() + " " + queue.poll());

        PriorityQueue<int[]> pq = new PriorityQueue<>(Comparator.comparingInt(a -> a[1]));
        pq.add(new int[]{1, 30}); pq.add(new int[]{2, 10}); pq.add(new int[]{3, 20});
        System.out.println(pq.poll()[0]);                                     // smallest first: 2

        TreeMap<Integer, String> grades = new TreeMap<>(Map.of(90, "A", 80, "B", 70, "C"));
        System.out.println(grades.floorEntry(85).getValue() + " " + grades.headMap(80, true) + " " + grades.firstKey());

        var cache = new Lru<String, Integer>(2);
        cache.put("a", 1); cache.put("b", 2); cache.get("a"); cache.put("c", 3);
        System.out.println(cache.keySet());                                   // [a, c]

        Map<String, List<String>> multi = new HashMap<>();
        multi.computeIfAbsent("k", k -> new ArrayList<>()).add("v1");
        multi.computeIfAbsent("k", k -> new ArrayList<>()).add("v2");
        Map<String, Integer> counts = new TreeMap<>();
        for (var w : "a b a c a".split(" ")) counts.merge(w, 1, Integer::sum);
        System.out.println(multi + " " + counts);
    }
}
```

### Arrays and Collections helpers
```
int[] a = {3, 1, 2};
Arrays.sort(a); Arrays.toString(a); Arrays.fill(a, 0); Arrays.copyOfRange(a, 0, 2);
Arrays.asList(1, 2, 3);                  // fixed-size view of the array
int idx = Arrays.binarySearch(a, 2);
Collections.sort(list); Collections.reverse(list); Collections.shuffle(list);
Collections.max(list); Collections.frequency(list, x); Collections.nCopies(3, "x");
list.removeIf(x -> x == null);           // remove while iterating safely
list.replaceAll(String::trim);
String[] arr = list.toArray(String[]::new);
```

## Generics

### Generic classes, methods and wildcards
PECS: producer extends, consumer super.
```
class Box<T extends Comparable<T>> {
    private final T value;
    Box(T value) { this.value = value; }
    boolean bigger(Box<T> other) { return value.compareTo(other.value) > 0; }
}
static <T> T firstOr(List<T> list, T fallback) { return list.isEmpty() ? fallback : list.get(0); }
static double sum(Collection<? extends Number> nums) { return nums.stream().mapToDouble(Number::doubleValue).sum(); }
static void fill(List<? super Integer> out) { out.add(1); out.add(2); }
Map<String, List<Integer>> m = new HashMap<>();   // diamond infers the type arguments
```

## Pattern matching and modern syntax

### switch on types, records and null (Java 21)
```run=java
public class Main {
    sealed interface Event permits Login, Logout, Purchase {}
    record Login(String user) implements Event {}
    record Logout(String user) implements Event {}
    record Purchase(String user, double amount) implements Event {}

    static String describe(Object o) {
        return switch (o) {
            case null -> "null!";
            case Integer i when i > 100 -> "big int " + i;
            case Integer i -> "int " + i;
            case String s -> "string of " + s.length();
            case Purchase(String u, double amt) when amt > 1000 -> u + " made a large purchase";
            case Purchase(var u, var amt) -> u + " spent " + amt;
            case Event e -> e.getClass().getSimpleName();
            default -> "other " + o;
        };
    }

    public static void main(String[] args) {
        for (Object o : new Object[]{null, 7, 500, "hey", new Purchase("ada", 20), new Purchase("bo", 5000), new Login("cy"), 1.5}) {
            System.out.println(describe(o));
        }
    }
}
```

### Text blocks, formatting and String API
```
String sql = """
    SELECT id, name
    FROM users
    WHERE status = 'active'
    """;                                         // indentation is stripped; ends with a newline
String one = """
    a long line that \
    continues here""";                           // \ joins lines, no trailing newline
String.format("%-10s|%8.2f|%05d|%,d", "name", 3.14159, 42, 1234567);
"a,b,,c".split(",", -1);                         // keep trailing empty strings
String.join("/", List.of("a", "b")); "x".isEmpty(); " ".isBlank();
"line1\nline2".lines().count(); "abc".chars(); "Hello".indent(2); "  x ".strip();
```

### var, enhanced instanceof and sequenced collections
```
var map = new HashMap<String, List<Integer>>();
if (obj instanceof String s && s.length() > 3) use(s);
if (!(obj instanceof Number n)) return;
use(n.intValue());                               // n is in scope here
List<Integer> list = new ArrayList<>(List.of(1, 2, 3));
list.addFirst(0); list.getLast(); list.reversed();   // Java 21 SequencedCollection
LinkedHashMap<String, Integer> lhm = new LinkedHashMap<>(); lhm.firstEntry(); lhm.pollLastEntry();
```

## Concurrency in depth

### ExecutorService
```
ExecutorService pool = Executors.newFixedThreadPool(8);
try {
    Future<Integer> f = pool.submit(() -> compute(42));
    Integer r = f.get(5, TimeUnit.SECONDS);                     // TimeoutException if slow
    List<Future<String>> all = pool.invokeAll(List.of(() -> "a", () -> "b"));
} finally {
    pool.shutdown();
    if (!pool.awaitTermination(30, TimeUnit.SECONDS)) pool.shutdownNow();
}
ScheduledExecutorService sched = Executors.newScheduledThreadPool(1);
sched.scheduleAtFixedRate(this::poll, 0, 10, TimeUnit.SECONDS);
// Java 19+: ExecutorService is AutoCloseable, so try (var ex = ...) { } waits for tasks
```

### CompletableFuture: combine, fan out, time out
```run=java
import java.util.*;
import java.util.concurrent.*;

public class Main {
    static String slow(String name, long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        return name;
    }

    public static void main(String[] args) {
        try (ExecutorService io = Executors.newVirtualThreadPerTaskExecutor()) {
            var user = CompletableFuture.supplyAsync(() -> slow("user", 50), io);
            var orders = CompletableFuture.supplyAsync(() -> slow("orders", 80), io);
            String both = user.thenCombine(orders, (u, o) -> u + "+" + o).join();

            List<CompletableFuture<String>> many = List.of("a", "b", "c").stream()
                .map(n -> CompletableFuture.supplyAsync(() -> slow(n, 20), io)).toList();
            CompletableFuture.allOf(many.toArray(CompletableFuture[]::new)).join();
            List<String> results = many.stream().map(CompletableFuture::join).toList();

            String withTimeout = CompletableFuture.supplyAsync(() -> slow("late", 500), io)
                .completeOnTimeout("default", 100, TimeUnit.MILLISECONDS).join();
            String recovered = CompletableFuture.<String>supplyAsync(() -> { throw new IllegalStateException("boom"); }, io)
                .exceptionally(ex -> "recovered from " + ex.getCause().getMessage()).join();
            var chained = user.thenCompose(u -> CompletableFuture.supplyAsync(() -> u + "-profile", io)).join();

            System.out.println(both + " " + results + " " + withTimeout + " " + recovered + " " + chained);
        }
    }
}
```

### Thread-safe building blocks
```
var counts = new ConcurrentHashMap<String, LongAdder>();
counts.computeIfAbsent(key, k -> new LongAdder()).increment();
AtomicInteger seq = new AtomicInteger(); seq.incrementAndGet(); seq.updateAndGet(x -> x * 2);
AtomicReference<Config> cfg = new AtomicReference<>(initial); cfg.set(next);
private final ReentrantLock lock = new ReentrantLock();
lock.lock(); try { /* critical section */ } finally { lock.unlock(); }
var latch = new CountDownLatch(3); latch.countDown(); latch.await(5, TimeUnit.SECONDS);
var permits = new Semaphore(10); permits.acquire(); try { call(); } finally { permits.release(); }
BlockingQueue<Job> q = new LinkedBlockingQueue<>(1000); q.put(job); Job next = q.take();
private volatile boolean running = true;             // visibility, not atomicity
```

### Virtual thread notes
```
// Good for many blocking I/O tasks (HTTP calls, JDBC). Do not pool them; create one per task.
// Avoid long synchronized blocks around blocking I/O in Java 21 (they pin the carrier thread):
// use ReentrantLock instead. Java 24+ removes most pinning.
// Spring Boot 3.2+: spring.threads.virtual.enabled=true
Thread t = Thread.ofVirtual().name("worker-", 0).start(task);
t.join();
```

## java.time

### Dates, times, zones and formatting
```run=java
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.*;

public class Main {
    public static void main(String[] args) {
        LocalDate d = LocalDate.of(2026, 3, 14);
        System.out.println(d.plusMonths(1) + " " + d.getDayOfWeek() + " " + d.with(TemporalAdjusters.lastDayOfMonth())
            + " " + d.with(TemporalAdjusters.next(DayOfWeek.MONDAY)) + " " + d.isLeapYear());

        Instant ts = Instant.parse("2026-03-29T00:30:00Z");
        ZonedDateTime london = ts.atZone(ZoneId.of("Europe/London"));
        ZonedDateTime kolkata = london.withZoneSameInstant(ZoneId.of("Asia/Kolkata"));
        System.out.println(london + " | " + kolkata + " | " + ts.toEpochMilli());

        Duration dur = Duration.between(LocalTime.of(9, 0), LocalTime.of(17, 45));
        Period p = Period.between(LocalDate.of(1990, 5, 1), d);
        System.out.println(dur + " " + dur.toMinutes() + "min | " + p.getYears() + "y " + p.getMonths() + "m"
            + " | days " + ChronoUnit.DAYS.between(d, LocalDate.of(2026, 12, 25)));

        var fmt = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
        LocalDateTime parsed = LocalDateTime.parse("14/03/2026 09:30", fmt);
        System.out.println(parsed + " " + parsed.format(DateTimeFormatter.ISO_LOCAL_DATE_TIME)
            + " " + OffsetDateTime.of(parsed, ZoneOffset.UTC) + " " + parsed.truncatedTo(ChronoUnit.HOURS));
    }
}
```

## I/O, HTTP and JSON

### Files and directories (NIO)
```
try (Stream<String> lines = Files.lines(Path.of("big.log"))) {
    long errors = lines.filter(l -> l.contains("ERROR")).count();
}
try (Stream<Path> walk = Files.walk(Path.of("src"))) {
    List<Path> javaFiles = walk.filter(p -> p.toString().endsWith(".java")).toList();
}
Files.copy(src, dst, StandardCopyOption.REPLACE_EXISTING);
Files.move(src, dst, StandardCopyOption.ATOMIC_MOVE);
Files.deleteIfExists(p);
Path tmp = Files.createTempFile("report", ".csv");
Files.write(p, lines, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
```

### HttpClient (java.net.http)
```
HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
HttpRequest req = HttpRequest.newBuilder(URI.create("https://api.example.com/users"))
    .header("Content-Type", "application/json")
    .header("Authorization", "Bearer " + token)
    .timeout(Duration.ofSeconds(10))
    .POST(HttpRequest.BodyPublishers.ofString("{\"name\":\"Ada\"}"))
    .build();
HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
if (res.statusCode() >= 400) throw new IllegalStateException("HTTP " + res.statusCode());
CompletableFuture<HttpResponse<String>> async = client.sendAsync(req, HttpResponse.BodyHandlers.ofString());
```

### JSON with Jackson
```
ObjectMapper mapper = new ObjectMapper()
    .registerModule(new JavaTimeModule())
    .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
    .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
record User(String name, int age) {}
String json = mapper.writeValueAsString(new User("Ada", 36));
User u = mapper.readValue(json, User.class);
List<User> list = mapper.readValue(arrayJson, new TypeReference<List<User>>() {});
JsonNode tree = mapper.readTree(json); tree.path("name").asText();
@JsonProperty("user_name") String name;   @JsonIgnore String secret;
```

### Logging with SLF4J
```
private static final Logger log = LoggerFactory.getLogger(OrderService.class);
log.info("Created order {} for {}", order.id(), customer);    // {} placeholders, no string concat
log.warn("Retrying {} of {}", attempt, max);
log.error("Payment failed for {}", orderId, ex);              // exception last: stack trace logged
if (log.isDebugEnabled()) log.debug("payload {}", expensiveDump());
MDC.put("requestId", id);  // appears in every log line of this thread (pattern %X{requestId})
```

## Testing

### JUnit 5 in more depth
```
@DisplayName("Price calculator")
class PriceTest {
    private Calculator calc;
    @BeforeEach void setUp() { calc = new Calculator(); }

    @ParameterizedTest
    @CsvSource({"100, 0.1, 90", "50, 0, 50"})
    void discounts(double price, double rate, double expected) {
        assertEquals(expected, calc.discount(price, rate), 0.001);
    }

    @ParameterizedTest @ValueSource(strings = {"", "  "})
    void rejectsBlank(String s) { assertThrows(IllegalArgumentException.class, () -> calc.parse(s)); }

    @Test void groups() {
        var r = calc.quote("A1");
        assertAll(() -> assertEquals("A1", r.id()), () -> assertTrue(r.total() > 0));
        assertTimeout(Duration.ofMillis(200), () -> calc.slowPath());
    }
    @Test @Disabled("flaky, see JIRA-123") void later() {}
}
```

### Mockito
```
@ExtendWith(MockitoExtension.class)
class OrderServiceTest {
    @Mock OrderRepository repo;
    @Mock PaymentClient payments;
    @InjectMocks OrderService service;
    @Captor ArgumentCaptor<Order> saved;

    @Test void placesOrder() {
        when(repo.findById(1L)).thenReturn(Optional.of(new Order(1L, "NEW")));
        when(payments.charge(anyLong(), any())).thenReturn(true);
        doThrow(new IllegalStateException()).when(repo).delete(any());

        service.place(1L);

        verify(repo).save(saved.capture());
        assertEquals("PLACED", saved.getValue().status());
        verify(payments, times(1)).charge(eq(1L), any());
        verifyNoMoreInteractions(payments);
    }
}
```

### AssertJ (fluent assertions)
```
assertThat(users).hasSize(3).extracting(User::name).containsExactly("Ada", "Bo", "Cy");
assertThat(result).isNotNull().isEqualTo(expected);
assertThat(text).startsWith("Hello").contains("World");
assertThatThrownBy(() -> service.find(-1)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("id");
assertThat(map).containsEntry("a", 1).doesNotContainKey("z");
```

## Tooling in depth

### jshell
```shell
jshell
jshell> var xs = List.of(3, 1, 2)
jshell> xs.stream().sorted().toList()
jshell> /vars            # list variables
jshell> /imports
jshell> /open Script.jsh
jshell> /exit
```

### Maven and Gradle commands
```shell
mvn -q -DskipTests package              # build the jar without tests
mvn test -Dtest=OrderServiceTest#placesOrder
mvn versions:display-dependency-updates
mvn spring-boot:run                     # Spring Boot app
./gradlew dependencies --configuration runtimeClasspath
./gradlew bootRun                       # Spring Boot app
./gradlew build --scan                  # build report
```

### JVM diagnostics
```shell
java -Xms512m -Xmx2g -XX:+UseG1GC -jar app.jar
java -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/tmp -jar app.jar
jps -l                                  # running JVMs
jstack <pid> > threads.txt              # thread dump (deadlocks, stuck threads)
jcmd <pid> GC.heap_info
jcmd <pid> Thread.print
jcmd <pid> JFR.start duration=60s filename=rec.jfr   # Flight Recorder profile
jcmd <pid> VM.flags
```
