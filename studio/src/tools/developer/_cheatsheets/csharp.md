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
