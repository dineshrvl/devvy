/*
 * Devvy tool helper for Java: write one function, Devvy does the rest. One file, JDK only (17+).
 *
 *   public class Main {
 *     public static void main(String[] args) {
 *       DevvyTool.run((inputs, options) -> DevvyTool.str(inputs, "text", "").toUpperCase());
 *     }
 *   }
 *
 * What the function returns becomes the reply: a String is the output "result", a Map is the
 * outputs by id (or a full reply when it has "outputs", "files" or "error"). Throw for an error.
 * JSON values are Map<String, Object>, List<Object>, String, Long, Double, Boolean or null.
 * DevvyTool.outputDir() is the folder for output files; list them as {"files": [{"name", "path"}]}.
 *
 * It speaks both Devvy contracts. Started as a command (the default): one JSON request on stdin, one
 * JSON reply on stdout. Started as a service (DEVVY_PORT set, backend type "http"): GET /health and
 * POST /run on 127.0.0.1, refusing requests without the DEVVY_TOOL_TOKEN. Bulk requests
 * ({"items": [...]}) are answered item by item.
 *
 * Vendored by devvy-tool (tools/devvy-tool/sdk/java/DevvyTool.java); copy it next to your Main.java.
 */
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class DevvyTool {
  /** The tool's function: inputs and options by id, to a result. */
  @FunctionalInterface
  public interface Tool {
    Object apply(Map<String, Object> inputs, Map<String, Object> options) throws Exception;
  }

  private DevvyTool() {}

  private static final Set<String> REPLY_KEYS = Set.of("outputs", "files", "error", "logs");

  /** Answer Devvy with fn: as a service when DEVVY_PORT is set, else one request on stdin. */
  public static void run(Tool fn) {
    String port = System.getenv("DEVVY_PORT");
    try {
      if (port != null && !port.isEmpty()) serveHttp(fn, Integer.parseInt(port));
      else serveStdin(fn);
    } catch (IOException e) {
      throw new RuntimeException(e);
    }
  }

  /** The folder to write output files into (a fresh temporary folder for each run). */
  public static String outputDir() {
    String d = System.getenv("DEVVY_OUTPUT_DIR");
    return d != null && !d.isEmpty() ? d : System.getProperty("user.dir");
  }

  /** A value as text, or the default when it is missing. */
  public static String str(Map<String, Object> m, String key, String def) {
    Object v = m == null ? null : m.get(key);
    if (v == null) return def;
    if (v instanceof Double d && d == Math.rint(d) && !Double.isInfinite(d)) return Long.toString(d.longValue());
    return v instanceof String s ? s : toJson(v);
  }

  /** A value as a number, or the default when it is missing or not a number. */
  public static double num(Map<String, Object> m, String key, double def) {
    Object v = m == null ? null : m.get(key);
    if (v instanceof Number n) return n.doubleValue();
    try { return v == null ? def : Double.parseDouble(v.toString().trim()); } catch (NumberFormatException e) { return def; }
  }

  /** A value as true or false, or the default when it is missing. */
  public static boolean bool(Map<String, Object> m, String key, boolean def) {
    Object v = m == null ? null : m.get(key);
    return v instanceof Boolean b ? b : v == null ? def : "true".equalsIgnoreCase(v.toString());
  }

  /** A map from key, value pairs, in order: DevvyTool.map("a", 1, "b", "x"). */
  public static Map<String, Object> map(Object... kv) {
    Map<String, Object> m = new LinkedHashMap<>();
    for (int i = 0; i + 1 < kv.length; i += 2) m.put(String.valueOf(kv[i]), kv[i + 1]);
    return m;
  }

  @SuppressWarnings("unchecked")
  static Map<String, Object> toReply(Object value) {
    if (value instanceof Map<?, ?> m) {
      Map<String, Object> mm = (Map<String, Object>) m;
      if (!mm.isEmpty() && REPLY_KEYS.containsAll(mm.keySet()) && (mm.containsKey("outputs") || mm.containsKey("files") || mm.containsKey("error"))) return mm;
      return map("outputs", mm);
    }
    if (value == null) return map("outputs", map());
    if (value instanceof String s) return map("outputs", map("result", s));
    return map("outputs", map("result", toJson(value)));
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> asMap(Object v) {
    return v instanceof Map<?, ?> m ? (Map<String, Object>) m : new LinkedHashMap<>();
  }

  private static Map<String, Object> one(Tool fn, Object inputs, Object options) {
    try {
      return toReply(fn.apply(asMap(inputs), asMap(options)));
    } catch (Exception e) {
      String msg = e.getMessage();
      return map("error", msg == null || msg.isEmpty() ? e.getClass().getSimpleName() : msg);
    }
  }

  /** The reply for one request ({inputs, options} or {items: [...]}). */
  public static Map<String, Object> handle(Object request, Tool fn) {
    if (!(request instanceof Map<?, ?>)) return map("error", "The request is not a JSON object.");
    Map<String, Object> req = asMap(request);
    if (req.get("items") instanceof List<?> items) {
      List<Object> out = new ArrayList<>();
      for (Object it : items) out.add(one(fn, asMap(it).get("inputs"), asMap(it).get("options")));
      return map("items", out);
    }
    return one(fn, req.get("inputs"), req.get("options"));
  }

  private static String readAll(InputStream in) throws IOException {
    ByteArrayOutputStream b = new ByteArrayOutputStream();
    in.transferTo(b);
    return b.toString(StandardCharsets.UTF_8);
  }

  private static void serveStdin(Tool fn) throws IOException {
    String text = readAll(System.in);
    Map<String, Object> reply;
    try {
      reply = handle(text.isBlank() ? map() : parse(text), fn);
    } catch (IllegalArgumentException e) {
      reply = map("error", "The request is not JSON: " + e.getMessage());
    }
    PrintStream out = new PrintStream(System.out, true, StandardCharsets.UTF_8);
    out.println(toJson(reply));
  }

  private static void send(HttpExchange ex, int status, Object body) throws IOException {
    byte[] data = toJson(body).getBytes(StandardCharsets.UTF_8);
    ex.getResponseHeaders().set("Content-Type", "application/json");
    ex.sendResponseHeaders(status, data.length);
    try (OutputStream os = ex.getResponseBody()) { os.write(data); }
  }

  private static void serveHttp(Tool fn, int port) throws IOException {
    String token = System.getenv("DEVVY_TOOL_TOKEN");
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
    server.createContext("/health", ex -> send(ex, 200, map("ok", true)));
    server.createContext("/run", ex -> {
      if (!"POST".equals(ex.getRequestMethod())) { send(ex, 405, map("error", "POST only")); return; }
      if (token != null && !token.isEmpty() && !token.equals(ex.getRequestHeaders().getFirst("X-Devvy-Tool-Token"))) {
        send(ex, 401, map("error", "This service only answers Devvy."));
        return;
      }
      Object request;
      try { request = parse(readAll(ex.getRequestBody())); } catch (IllegalArgumentException e) { send(ex, 400, map("error", "The request is not JSON.")); return; }
      send(ex, 200, handle(request, fn));
    });
    server.start();
  }

  // ------------------------------------------------------------------ JSON

  /** JSON text to Map / List / String / Long / Double / Boolean / null. */
  public static Object parse(String text) {
    Parser p = new Parser(text);
    Object v = p.value();
    p.ws();
    if (p.i != text.length()) throw new IllegalArgumentException("unexpected text at " + p.i);
    return v;
  }

  private static final class Parser {
    final String s;
    int i;
    Parser(String s) { this.s = s; }
    void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }
    char peek() { if (i >= s.length()) throw new IllegalArgumentException("unexpected end"); return s.charAt(i); }
    void expect(char c) { if (peek() != c) throw new IllegalArgumentException("expected " + c + " at " + i); i++; }
    Object value() {
      ws();
      char c = peek();
      if (c == '{') {
        i++;
        Map<String, Object> m = new LinkedHashMap<>();
        ws();
        if (peek() == '}') { i++; return m; }
        while (true) {
          ws();
          String k = string();
          ws(); expect(':');
          m.put(k, value());
          ws();
          if (peek() == ',') { i++; continue; }
          expect('}');
          return m;
        }
      }
      if (c == '[') {
        i++;
        List<Object> l = new ArrayList<>();
        ws();
        if (peek() == ']') { i++; return l; }
        while (true) {
          l.add(value());
          ws();
          if (peek() == ',') { i++; continue; }
          expect(']');
          return l;
        }
      }
      if (c == '"') return string();
      if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
      if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
      if (s.startsWith("null", i)) { i += 4; return null; }
      int start = i;
      while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
      String n = s.substring(start, i);
      if (n.isEmpty()) throw new IllegalArgumentException("unexpected " + c + " at " + start);
      try {
        return n.contains(".") || n.contains("e") || n.contains("E") ? (Object) Double.parseDouble(n) : (Object) Long.parseLong(n);
      } catch (NumberFormatException e) {
        return Double.parseDouble(n);
      }
    }
    String string() {
      expect('"');
      StringBuilder b = new StringBuilder();
      while (true) {
        char c = s.charAt(i++);
        if (c == '"') return b.toString();
        if (c != '\\') { b.append(c); continue; }
        char e = s.charAt(i++);
        switch (e) {
          case 'n' -> b.append('\n');
          case 't' -> b.append('\t');
          case 'r' -> b.append('\r');
          case 'b' -> b.append('\b');
          case 'f' -> b.append('\f');
          case 'u' -> { b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; }
          default -> b.append(e);
        }
      }
    }
  }

  /** A value (Map, List, String, Number, Boolean, null) as JSON text. */
  public static String toJson(Object v) {
    StringBuilder b = new StringBuilder();
    write(b, v);
    return b.toString();
  }

  private static void write(StringBuilder b, Object v) {
    if (v == null) b.append("null");
    else if (v instanceof String s) quote(b, s);
    else if (v instanceof Boolean || v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof Byte) b.append(v);
    else if (v instanceof Number n) {
      double d = n.doubleValue();
      if (Double.isNaN(d) || Double.isInfinite(d)) b.append("null");
      else if (d == Math.rint(d) && Math.abs(d) < 1e15) b.append((long) d);
      else b.append(d);
    } else if (v instanceof Map<?, ?> m) {
      b.append('{');
      boolean first = true;
      for (Map.Entry<?, ?> e : m.entrySet()) {
        if (!first) b.append(',');
        first = false;
        quote(b, String.valueOf(e.getKey()));
        b.append(':');
        write(b, e.getValue());
      }
      b.append('}');
    } else if (v instanceof Iterable<?> it) {
      b.append('[');
      boolean first = true;
      for (Object x : it) { if (!first) b.append(','); first = false; write(b, x); }
      b.append(']');
    } else if (v instanceof Object[] arr) write(b, java.util.Arrays.asList(arr));
    else quote(b, v.toString());
  }

  private static void quote(StringBuilder b, String s) {
    b.append('"');
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      switch (c) {
        case '"' -> b.append("\\\"");
        case '\\' -> b.append("\\\\");
        case '\n' -> b.append("\\n");
        case '\r' -> b.append("\\r");
        case '\t' -> b.append("\\t");
        default -> {
          if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
          else b.append(c);
        }
      }
    }
    b.append('"');
  }
}
