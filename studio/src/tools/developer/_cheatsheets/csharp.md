---
lang: csharp
docs: C# documentation | https://learn.microsoft.com/dotnet/csharp/
docs: .NET API browser | https://learn.microsoft.com/dotnet/api/
---
C# 13 / .NET 9 and later. Examples are for copying; to run a complete program, paste it into the Code Executor or use dotnet run.

## Basics

### A complete program
```
using System;
using System.Linq;

class Program
{
    static void Main()
    {
        var names = new[] { "Ada", "Linus", "Grace" };
        foreach (var n in names.OrderBy(n => n.Length))
            Console.WriteLine($"{n,-6} {n.Length}");
        Console.WriteLine(string.Join(", ", names));
    }
}
```

### Variables, strings and interpolation
```
int count = 0;
var price = 9.99m;                  // decimal for money
string? maybe = null;               // nullable reference type
const double Pi = 3.14159;
var msg = $"Total: {price * 3:C2} at {DateTime.Now:HH:mm}";
var raw = """
    {"name": "Ada"}
    """;                            // raw string literal
var n = int.Parse("42");
if (int.TryParse("x", out var v)) Console.WriteLine(v);
```

### Null handling
```
string? name = GetName();
int len = name?.Length ?? 0;
name ??= "default";
ArgumentNullException.ThrowIfNull(name);
```

### Control flow and switch expressions
```
string size = n switch
{
    0 => "none",
    < 0 => "negative",
    >= 1 and <= 3 => "few",
    _ => "many",
};
foreach (var (i, item) in items.Index()) { }   // .NET 9
for (var i = 0; i < 10; i++) { }
```

## Types

### Records and classes
```
public record Point(int X, int Y)
{
    public double Dist => Math.Sqrt(X * X + Y * Y);
}
var p = new Point(3, 4);
var q = p with { Y = 0 };           // copy with a change

public class Account(string owner)  // primary constructor (C# 12)
{
    public string Owner { get; } = owner;
    public decimal Balance { get; private set; }
    public required string Currency { get; init; }
    public void Deposit(decimal x) => Balance += x;
}
```

### Interfaces, inheritance and generics
```
public interface IShape { double Area(); string Label => "shape"; }
public abstract class Base(string id) : IShape { public abstract double Area(); }
public sealed class Circle(double r) : Base("c") { public override double Area() => Math.PI * r * r; }

public static T Max<T>(IEnumerable<T> xs) where T : IComparable<T> => xs.Aggregate((a, b) => a.CompareTo(b) >= 0 ? a : b);
```

### Pattern matching
```
object o = new Point(1, 2);
var text = o switch
{
    Point { X: 0, Y: 0 } => "origin",
    Point(var x, var y) when x == y => "diagonal",
    Point p => $"point {p.X},{p.Y}",
    string s => s,
    null => "null",
    _ => "other",
};
if (o is Point { X: > 0 } pt) Console.WriteLine(pt.Y);
```

### Enums
```
[Flags] enum Perm { None = 0, Read = 1, Write = 2, All = Read | Write }
var p = Perm.Read | Perm.Write;
bool canWrite = p.HasFlag(Perm.Write);
var parsed = Enum.Parse<Perm>("Read");
```

## Collections and LINQ

### List, Dictionary, HashSet
```
var nums = new List<int> { 3, 1, 2 };
nums.Add(4); nums.Sort(); nums.RemoveAll(x => x > 3);
int[] arr = [1, 2, 3];              // collection expression (C# 12)
var ages = new Dictionary<string, int> { ["ada"] = 36 };
ages.TryGetValue("bob", out var age);
ages.TryAdd("lin", 29);
var set = new HashSet<string>(["a", "b"]);
```

### LINQ
```
using System;
using System.Linq;

record Order(string Customer, decimal Total);

class Program
{
    static void Main()
    {
        Order[] orders = [new("ada", 30), new("bo", 12), new("ada", 50)];
        var big = orders.Where(o => o.Total > 20).Sum(o => o.Total);
        var byCustomer = orders.GroupBy(o => o.Customer)
            .Select(g => new { Customer = g.Key, Total = g.Sum(o => o.Total), Count = g.Count() })
            .OrderByDescending(x => x.Total);
        foreach (var c in byCustomer) Console.WriteLine($"{c.Customer}: {c.Total} ({c.Count})");
        Console.WriteLine($"{big} {orders.Any(o => o.Total > 40)} {orders.Max(o => o.Total)}");
        Console.WriteLine(string.Join(",", Enumerable.Range(1, 9).Chunk(3).Select(c => c.Sum())));
    }
}
```

## Async and errors

### async and await
```
public async Task<string> LoadAsync(string url, CancellationToken ct = default)
{
    using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
    var text = await http.GetStringAsync(url, ct);
    return text;
}
var results = await Task.WhenAll(urls.Select(u => LoadAsync(u)));
await foreach (var item in StreamAsync()) { }
```

### Exceptions
```
try
{
    var text = File.ReadAllText("config.json");
}
catch (FileNotFoundException ex) when (ex.FileName is not null)
{
    Console.Error.WriteLine($"missing {ex.FileName}");
}
catch (Exception ex)
{
    throw new InvalidOperationException("Config failed", ex);
}
finally { Console.WriteLine("done"); }
```

### JSON with System.Text.Json
```
using System.Text.Json;
var opts = new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true };
string json = JsonSerializer.Serialize(new Point(1, 2), opts);
var p = JsonSerializer.Deserialize<Point>("""{"x":3,"y":4}""", opts);
```

### Files
```
File.WriteAllText("notes.txt", "hello\n");
string all = File.ReadAllText("notes.txt");
foreach (var line in File.ReadLines("big.log")) { }   // streams lines
Directory.CreateDirectory("out");
var files = Directory.EnumerateFiles(".", "*.cs", SearchOption.AllDirectories);
```

## Web and tooling

### Minimal API (ASP.NET Core)
```
var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
app.MapGet("/users/{id:int}", (int id) => Results.Ok(new { id }));
app.MapPost("/users", (User u) => Results.Created($"/users/{u.Id}", u));
app.Run();
```

### dotnet CLI
```shell
dotnet new console -n App      # also: webapi, classlib, xunit
dotnet add package Serilog
dotnet run
dotnet build -c Release
dotnet test
dotnet publish -c Release -r linux-x64 --self-contained
dotnet format
dotnet run app.cs              # .NET 10: run a single file
```

### xUnit test
```
public class CalcTests
{
    [Fact] public void Adds() => Assert.Equal(4, 2 + 2);
    [Theory, InlineData(1, 2, 3), InlineData(0, 0, 0)]
    public void AddsMany(int a, int b, int sum) => Assert.Equal(sum, a + b);
}
```

## Modern syntax

### Collection expressions, spread and list patterns (C# 12)
```
int[] a = [1, 2, 3];
List<int> b = [.. a, 4, 5];                 // spread
Span<char> buf = ['x', 'y'];
string Describe(int[] xs) => xs switch
{
    [] => "empty",
    [var only] => $"one: {only}",
    [var first, .., var last] => $"{first}..{last}",
};
if (args is ["--port", var p, ..]) Console.WriteLine(p);
```

### Properties, init, required and extension methods
```
public class Options
{
    public required string Url { get; init; }          // must be set in the initializer, then read-only
    public int Retries { get; set; } = 3;
    public string Name { get => _name; set => _name = value.Trim(); }
    private string _name = "";
    public string Display => $"{Name} ({Url})";          // computed
}
var o = new Options { Url = "https://x", Retries = 5 };

public static class StringExtensions
{
    public static string Truncate(this string s, int max) => s.Length <= max ? s : s[..max] + "…";
}
"a long sentence".Truncate(6);
```

### Strings, ranges and formatting
```
var s = "Hello, World";
s[..5]; s[^5..]; s[7..^0];                              // ranges and from-end indexes
s.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
s.Contains("world", StringComparison.OrdinalIgnoreCase);
string.IsNullOrWhiteSpace(s); s.PadLeft(15, '.'); s.Replace("World", "C#");
$"{1234.5:N2} {0.256:P1} {42:D5} {255:X} {DateTime.UtcNow:yyyy-MM-ddTHH:mm:ssZ} |{"left",-8}|{"right",8}|";
var sb = new StringBuilder(); sb.Append("a").AppendLine("b").AppendJoin(",", [1, 2]);
```

## Collections in depth

### More LINQ operators
```
var lookup = orders.ToDictionary(o => o.Id);                    // throws on duplicate keys
var byCustomer = orders.ToLookup(o => o.Customer);              // key -> many
var lines = orders.SelectMany(o => o.Lines);                    // flatten
var joined = orders.Join(customers, o => o.CustomerId, c => c.Id, (o, c) => new { o.Id, c.Name });
var left = from o in orders
           join c in customers on o.CustomerId equals c.Id into cs
           from c in cs.DefaultIfEmpty()
           select new { o.Id, Name = c?.Name ?? "unknown" };   // left join
var top = orders.OrderByDescending(o => o.Total).ThenBy(o => o.Id).Take(3);
var unique = orders.DistinctBy(o => o.Customer); var biggest = orders.MaxBy(o => o.Total);
var counts = orders.CountBy(o => o.Status);                     // .NET 9
var page = orders.Skip(20).Take(10);
var pairs = names.Zip(scores, (n, s) => $"{n}:{s}");
var total = orders.Aggregate(0m, (sum, o) => sum + o.Total);
var any = orders.Any(); var all = orders.All(o => o.Total > 0); var first = orders.FirstOrDefault(o => o.Total > 100);
```

### Queue, Stack, PriorityQueue, concurrent and frozen collections
```
var q = new Queue<string>(); q.Enqueue("a"); q.TryDequeue(out var head);
var st = new Stack<int>(); st.Push(1); st.Pop();
var pq = new PriorityQueue<string, int>(); pq.Enqueue("low", 5); pq.Enqueue("urgent", 1); pq.Dequeue();   // "urgent"
var cache = new ConcurrentDictionary<string, int>();
cache.AddOrUpdate("k", 1, (_, old) => old + 1); cache.GetOrAdd("x", _ => 0);
var frozen = new Dictionary<string, int> { ["a"] = 1 }.ToFrozenDictionary();   // fast read-only lookups
var sorted = new SortedDictionary<string, int>(); var set = new SortedSet<int> { 3, 1 };
if (dict.TryGetValue("k", out var value)) { }
ref var slot = ref CollectionsMarshal.GetValueRefOrAddDefault(counts, key, out _); slot++;   // no double lookup
```

## Dates and times

### DateTimeOffset, DateOnly and time zones
```
var now = DateTimeOffset.UtcNow;                         // prefer DateTimeOffset to DateTime for instants
var d = new DateOnly(2026, 3, 14); var t = new TimeOnly(9, 30);
var parsed = DateTimeOffset.Parse("2026-03-14T09:30:00Z", CultureInfo.InvariantCulture);
var exact = DateTime.ParseExact("14/03/2026", "dd/MM/yyyy", CultureInfo.InvariantCulture);
var tz = TimeZoneInfo.FindSystemTimeZoneById("Europe/London");   // IANA ids work on every OS in .NET 6+
var london = TimeZoneInfo.ConvertTime(now, tz);
var span = TimeSpan.FromMinutes(90); var later = now.Add(span); var days = (d.ToDateTime(TimeOnly.MinValue) - DateTime.Today).TotalDays;
now.ToUnixTimeSeconds(); DateTimeOffset.FromUnixTimeSeconds(1773480600);
now.ToString("O");                                       // round-trip ISO 8601
// inject TimeProvider (.NET 8) instead of calling UtcNow directly, so tests can control time
```

## Async in depth

### Cancellation, timeouts and WhenAll
```
using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
try
{
    var tasks = urls.Select(u => http.GetStringAsync(u, cts.Token));
    string[] pages = await Task.WhenAll(tasks);
    var first = await Task.WhenAny(tasks);              // first to finish
    await SlowAsync().WaitAsync(TimeSpan.FromSeconds(2));   // .NET 6+ timeout on any task
}
catch (OperationCanceledException) { Console.WriteLine("cancelled or timed out"); }

await Parallel.ForEachAsync(ids, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = ct },
    async (id, token) => await ProcessAsync(id, token));
```

### Channels: producer and consumer
```
var channel = Channel.CreateBounded<Job>(new BoundedChannelOptions(100) { FullMode = BoundedChannelFullMode.Wait });
_ = Task.Run(async () =>
{
    foreach (var job in jobs) await channel.Writer.WriteAsync(job);
    channel.Writer.Complete();
});
await foreach (var job in channel.Reader.ReadAllAsync(ct)) await HandleAsync(job);
```

### IAsyncEnumerable and async rules
```
async IAsyncEnumerable<Order> StreamOrdersAsync([EnumeratorCancellation] CancellationToken ct = default)
{
    for (var page = 1; ; page++)
    {
        var batch = await api.GetPageAsync(page, ct);
        if (batch.Count == 0) yield break;
        foreach (var o in batch) yield return o;
    }
}
// Do: async all the way, pass CancellationToken, return Task (not async void) except event handlers.
// Don't: .Result or .Wait() on a Task (deadlocks and thread starvation).
// Libraries: await x.ConfigureAwait(false). Hot paths returning cached results: ValueTask<T>.
```

## ASP.NET Core

### Dependency injection, configuration and options
```
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton<IClock, SystemClock>();          // one for the app
builder.Services.AddScoped<IOrderService, OrderService>();     // one per request
builder.Services.AddTransient<IEmailSender, SmtpSender>();     // new every time
builder.Services.Configure<PaymentOptions>(builder.Configuration.GetSection("Payment"));
builder.Services.AddHttpClient<PaymentClient>(c => c.BaseAddress = new Uri("https://pay.example.com"));
var app = builder.Build();

public class OrderService(IOptions<PaymentOptions> opts, ILogger<OrderService> log, PaymentClient pay) : IOrderService
{
    public async Task PlaceAsync(Order o)
    {
        log.LogInformation("Placing order {OrderId} for {Total}", o.Id, o.Total);   // structured, no $"" here
        await pay.ChargeAsync(o, opts.Value.Currency);
    }
}
// appsettings.json: { "Payment": { "Currency": "EUR" } }; env var override: Payment__Currency=GBP
```

### Controllers, validation and problem details
```
[ApiController]
[Route("api/orders")]
public class OrdersController(IOrderService svc) : ControllerBase
{
    [HttpGet("{id:int}")]
    public async Task<ActionResult<OrderDto>> Get(int id) =>
        await svc.FindAsync(id) is { } o ? Ok(o) : NotFound();

    [HttpPost]
    public async Task<ActionResult<OrderDto>> Create([FromBody] CreateOrder body)   // [Required], [Range] on the DTO
    {
        var o = await svc.CreateAsync(body);
        return CreatedAtAction(nameof(Get), new { id = o.Id }, o);
    }
}
builder.Services.AddProblemDetails();       // RFC 9457 errors
app.UseExceptionHandler();
```

### Entity Framework Core
```
public class ShopDb(DbContextOptions<ShopDb> options) : DbContext(options)
{
    public DbSet<Order> Orders => Set<Order>();
}
builder.Services.AddDbContext<ShopDb>(o => o.UseNpgsql(builder.Configuration.GetConnectionString("Shop")));

var recent = await db.Orders.AsNoTracking()
    .Where(o => o.Status == "paid" && o.CreatedAt > since)
    .Include(o => o.Customer)
    .OrderByDescending(o => o.CreatedAt).Take(20)
    .ToListAsync(ct);
db.Orders.Add(new Order { Total = 10 }); await db.SaveChangesAsync(ct);
await db.Orders.Where(o => o.Status == "draft").ExecuteDeleteAsync(ct);          // bulk, no loading
await db.Orders.Where(o => o.Id == id).ExecuteUpdateAsync(s => s.SetProperty(o => o.Status, "shipped"), ct);
// dotnet ef migrations add AddStatus && dotnet ef database update
```

## Testing

### xUnit theories and mocking
```
public class PriceTests
{
    [Theory]
    [InlineData(100, 0.1, 90)]
    [InlineData(50, 0, 50)]
    public void Discount(decimal price, decimal rate, decimal expected) =>
        Assert.Equal(expected, Pricing.Discount(price, rate));

    [Fact]
    public async Task Places_order_and_charges()
    {
        var pay = Substitute.For<IPaymentClient>();                // NSubstitute (Moq: new Mock<IPaymentClient>())
        pay.ChargeAsync(Arg.Any<Order>()).Returns(true);
        var svc = new OrderService(pay);
        await svc.PlaceAsync(new Order { Id = 1, Total = 10 });
        await pay.Received(1).ChargeAsync(Arg.Is<Order>(o => o.Id == 1));
        await Assert.ThrowsAsync<ArgumentException>(() => svc.PlaceAsync(new Order { Total = -1 }));
    }
}
```

### More dotnet commands
```shell
dotnet new list                              # templates
dotnet new webapi -n Orders.Api
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL
dotnet test --filter "FullyQualifiedName~PriceTests"
dotnet watch run                             # hot reload
dotnet publish -c Release -r linux-x64 --self-contained -p:PublishSingleFile=true
dotnet user-secrets set "Payment:ApiKey" "dev-key"   # local secrets outside the repo
dotnet format
dotnet-counters monitor -p <pid>             # live CPU, GC, thread pool (dotnet tool install -g dotnet-counters)
dotnet-dump collect -p <pid>
```
