// The Devvy HTTP tool contract in plain Java 17: the JDK's HttpServer, no framework, no build step.
// `java backend/Main.java` compiles and runs this file in one go.
//
//   GET  /health          -> {"ok": true}
//   POST /run             {"inputs": {"value": "1"}, "options": {"from": "km", "to": "m"}} -> {"outputs": {"result": "1000"}}
//                         a bad value -> 400 {"error": "..."}
//
// Devvy starts it with PORT set and, when it sets DEVVY_TOOL_TOKEN, sends that token in the
// X-Devvy-Tool-Token header; requests without it are refused. It listens on 127.0.0.1 only.
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.math.MathContext;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;

public class Main {
    static final Map<String, Double> METRES = Map.of(
        "mm", 0.001, "cm", 0.01, "m", 1.0, "km", 1000.0,
        "in", 0.0254, "ft", 0.3048, "yd", 0.9144, "mi", 1609.344);
    static final String TOKEN = System.getenv().getOrDefault("DEVVY_TOOL_TOKEN", "");

    /** The tool itself: no HTTP here, so it is easy to test. */
    static String convert(String value, String from, String to) {
        Double f = METRES.get(from), t = METRES.get(to);
        if (f == null || t == null) throw new IllegalArgumentException("Unknown unit: use one of " + String.join(", ", METRES.keySet()) + ".");
        double v;
        try { v = Double.parseDouble(value.trim()); } catch (NumberFormatException e) { throw new IllegalArgumentException("\"" + value + "\" is not a number."); }
        double r = v * f / t;
        return new BigDecimal(r).round(new MathContext(12)).stripTrailingZeros().toPlainString();
    }

    public static void main(String[] args) throws IOException {
        int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "8080"));
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.createContext("/health", ex -> send(ex, 200, "{\"ok\":true}"));
        server.createContext("/run", Main::run);
        server.setExecutor(Executors.newFixedThreadPool(4));
        server.start();
        System.out.println("unit-convert listening on http://127.0.0.1:" + port);
    }

    static void run(HttpExchange ex) throws IOException {
        try {
            if (!"POST".equals(ex.getRequestMethod())) { send(ex, 405, "{\"error\":\"Use POST\"}"); return; }
            String given = ex.getRequestHeaders().getFirst("X-Devvy-Tool-Token");
            if (!TOKEN.isEmpty() && !MessageDigest.isEqual(TOKEN.getBytes(StandardCharsets.UTF_8), (given == null ? "" : given).getBytes(StandardCharsets.UTF_8))) {
                send(ex, 401, "{\"error\":\"Missing or wrong X-Devvy-Tool-Token\"}");
                return;
            }
            Object body = new Json(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)).value();
            Map<?, ?> req = body instanceof Map<?, ?> m ? m : Map.of();
            Map<?, ?> inputs = req.get("inputs") instanceof Map<?, ?> m ? m : Map.of();
            Map<?, ?> options = req.get("options") instanceof Map<?, ?> m ? m : Map.of();
            String result = convert(String.valueOf(inputs.containsKey("value") ? inputs.get("value") : ""),
                String.valueOf(options.containsKey("from") ? options.get("from") : "km"),
                String.valueOf(options.containsKey("to") ? options.get("to") : "m"));
            send(ex, 200, "{\"outputs\":{\"result\":" + quote(result) + "}}");
        } catch (IllegalArgumentException e) {
            send(ex, 400, "{\"error\":" + quote(e.getMessage()) + "}");
        } catch (RuntimeException e) {
            send(ex, 500, "{\"error\":" + quote("Internal error: " + e) + "}");
        }
    }

    static void send(HttpExchange ex, int status, String json) throws IOException {
        byte[] data = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json");
        ex.sendResponseHeaders(status, data.length);
        try (OutputStream out = ex.getResponseBody()) { out.write(data); }
    }

    static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            switch (c) {
                case '"' -> b.append("\\\"");
                case '\\' -> b.append("\\\\");
                case '\n' -> b.append("\\n");
                case '\r' -> b.append("\\r");
                case '\t' -> b.append("\\t");
                default -> { if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c); }
            }
        }
        return b.append('"').toString();
    }

    /** A small JSON reader: objects, arrays, strings, numbers, true, false, null. */
    static final class Json {
        private final String s;
        private int i;
        Json(String s) { this.s = s; }

        Object value() {
            ws();
            if (i >= s.length()) throw new IllegalArgumentException("The body is not JSON.");
            char c = s.charAt(i);
            if (c == '{') return object();
            if (c == '[') return array();
            if (c == '"') return string();
            if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
            if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
            if (s.startsWith("null", i)) { i += 4; return null; }
            int start = i;
            while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
            if (start == i) throw new IllegalArgumentException("The body is not JSON.");
            String num = s.substring(start, i);
            return num.matches("-?\\d+") ? (Object) Long.parseLong(num) : (Object) Double.parseDouble(num);
        }

        private Map<String, Object> object() {
            Map<String, Object> m = new LinkedHashMap<>();
            i++;
            ws();
            if (peek() == '}') { i++; return m; }
            while (true) {
                ws();
                String k = string();
                ws();
                expect(':');
                m.put(k, value());
                ws();
                if (peek() == ',') { i++; continue; }
                expect('}');
                return m;
            }
        }

        private List<Object> array() {
            List<Object> l = new ArrayList<>();
            i++;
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

        private String string() {
            expect('"');
            StringBuilder b = new StringBuilder();
            while (i < s.length()) {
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
            throw new IllegalArgumentException("The body is not JSON.");
        }

        private char peek() { return i < s.length() ? s.charAt(i) : '\0'; }
        private void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }
        private void expect(char c) {
            if (peek() != c) throw new IllegalArgumentException("The body is not JSON.");
            i++;
        }
    }
}
