// Package devvy is the Devvy tool helper for Go: write one function, Devvy does the rest.
// Standard library only.
//
//	func main() {
//		devvy.Run(func(inputs, options map[string]any) (any, error) {
//			return strings.ToUpper(devvy.Text(inputs, "text")), nil
//		})
//	}
//
// What the function returns becomes the reply: a string is the output "result", a map is the
// outputs by id (or a full reply when it has "outputs", "files" or "error"). Return an error for an
// error. devvy.OutputDir() is the folder for output files; list them as {"files": [{"name", "path"}]}.
//
// It speaks both Devvy contracts. Started as a command (the default): one JSON request on stdin, one
// JSON reply on stdout. Started as a service (DEVVY_PORT set, backend type "http"): GET /health and
// POST /run on 127.0.0.1, refusing requests without the DEVVY_TOOL_TOKEN. Bulk requests
// ({"items": [...]}) are answered item by item.
//
// Vendored by devvy-tool (tools/devvy-tool/sdk/go/devvy/devvy.go); copy the devvy folder next to
// your main.go and import it as "<your module>/devvy".
package devvy

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
)

// Func is the tool itself: inputs and options by id, to a result.
type Func func(inputs, options map[string]any) (any, error)

// OutputDir is the folder to write output files into (a fresh temporary folder for each run).
func OutputDir() string {
	if d := os.Getenv("DEVVY_OUTPUT_DIR"); d != "" {
		return d
	}
	d, _ := os.Getwd()
	return d
}

// Text is a value as text ("" when it is missing).
func Text(m map[string]any, key string) string {
	switch v := m[key].(type) {
	case nil:
		return ""
	case string:
		return v
	default:
		b, _ := json.Marshal(v)
		return string(b)
	}
}

// Number is a value as a number, or def when it is missing or not a number.
func Number(m map[string]any, key string, def float64) float64 {
	switch v := m[key].(type) {
	case float64:
		return v
	case string:
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			return f
		}
	}
	return def
}

// Flag is a value as true or false, or def when it is missing.
func Flag(m map[string]any, key string, def bool) bool {
	switch v := m[key].(type) {
	case bool:
		return v
	case string:
		return v == "true"
	}
	return def
}

func toReply(v any) map[string]any {
	switch x := v.(type) {
	case nil:
		return map[string]any{"outputs": map[string]any{}}
	case string:
		return map[string]any{"outputs": map[string]any{"result": x}}
	case map[string]any:
		full := len(x) > 0
		for k := range x {
			if k != "outputs" && k != "files" && k != "error" && k != "logs" {
				full = false
			}
		}
		_, o := x["outputs"]
		_, f := x["files"]
		_, e := x["error"]
		if full && (o || f || e) {
			return x
		}
		return map[string]any{"outputs": x}
	case []any:
		b, _ := json.MarshalIndent(x, "", "  ")
		return map[string]any{"outputs": map[string]any{"result": string(b)}}
	default:
		b, err := json.Marshal(x)
		if err != nil {
			return map[string]any{"outputs": map[string]any{"result": fmt.Sprint(x)}}
		}
		var generic any
		if json.Unmarshal(b, &generic) == nil {
			if m, ok := generic.(map[string]any); ok {
				return toReply(m) // a struct: its JSON fields are the outputs
			}
		}
		return map[string]any{"outputs": map[string]any{"result": string(b)}}
	}
}

func asMap(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return map[string]any{}
}

func one(fn Func, req map[string]any) (reply map[string]any) {
	defer func() {
		if r := recover(); r != nil {
			reply = map[string]any{"error": fmt.Sprint(r)}
		}
	}()
	v, err := fn(asMap(req["inputs"]), asMap(req["options"]))
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	return toReply(v)
}

// Handle is the reply for one request ({inputs, options} or {items: [...]}).
func Handle(request any, fn Func) map[string]any {
	req, ok := request.(map[string]any)
	if !ok {
		return map[string]any{"error": "The request is not a JSON object."}
	}
	if items, ok := req["items"].([]any); ok {
		out := make([]any, 0, len(items))
		for _, it := range items {
			out = append(out, one(fn, asMap(it)))
		}
		return map[string]any{"items": out}
	}
	return one(fn, req)
}

// Run answers Devvy with fn: as a service when DEVVY_PORT is set, else one request on stdin.
func Run(fn Func) {
	if port := os.Getenv("DEVVY_PORT"); port != "" {
		serveHTTP(fn, port)
		return
	}
	data, _ := io.ReadAll(os.Stdin)
	var req any = map[string]any{}
	var reply map[string]any
	if len(data) > 0 {
		if err := json.Unmarshal(data, &req); err != nil {
			reply = map[string]any{"error": "The request is not JSON: " + err.Error()}
		}
	}
	if reply == nil {
		reply = Handle(req, fn)
	}
	out, _ := json.Marshal(reply)
	fmt.Println(string(out))
}

func send(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func serveHTTP(fn Func, port string) {
	token := os.Getenv("DEVVY_TOOL_TOKEN")
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) { send(w, 200, map[string]any{"ok": true}) })
	mux.HandleFunc("/run", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			send(w, 405, map[string]any{"error": "POST only"})
			return
		}
		if token != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Devvy-Tool-Token")), []byte(token)) != 1 {
			send(w, 401, map[string]any{"error": "This service only answers Devvy."})
			return
		}
		var req any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			send(w, 400, map[string]any{"error": "The request is not JSON."})
			return
		}
		send(w, 200, Handle(req, fn))
	})
	if err := http.ListenAndServe("127.0.0.1:"+port, mux); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
