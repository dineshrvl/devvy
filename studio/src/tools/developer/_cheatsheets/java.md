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
