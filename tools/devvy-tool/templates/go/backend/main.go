// The Devvy HTTP tool contract in Go, standard library only.
//
//	GET  /health  -> {"ok": true}
//	POST /run     {"inputs": {"value": "255"}, "options": {"from": "10", "to": "16"}} -> {"outputs": {"result": "ff"}}
//
// Devvy starts it with PORT set and, when it sets DEVVY_TOOL_TOKEN, sends that token in the
// X-Devvy-Tool-Token header; requests without it are refused. It listens on 127.0.0.1 only.
// For a release, build a binary (go build -o bin/tool ./backend) and point "start" at it.
package main

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
)

type request struct {
	Inputs  map[string]any `json:"inputs"`
	Options map[string]any `json:"options"`
}

// convert is the tool itself.
func convert(value, from, to string) (string, error) {
	fb, err1 := strconv.Atoi(from)
	tb, err2 := strconv.Atoi(to)
	if err1 != nil || err2 != nil || !validBase(fb) || !validBase(tb) {
		return "", fmt.Errorf("bases must be 2, 8, 10 or 16")
	}
	n, err := strconv.ParseInt(strings.TrimSpace(value), fb, 64)
	if err != nil {
		return "", fmt.Errorf("%q is not a base-%d number", value, fb)
	}
	return strconv.FormatInt(n, tb), nil
}

func validBase(b int) bool { return b == 2 || b == 8 || b == 10 || b == 16 }

func str(m map[string]any, k, def string) string {
	if v, ok := m[k]; ok && v != nil {
		return fmt.Sprint(v)
	}
	return def
}

func send(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func main() {
	token := os.Getenv("DEVVY_TOOL_TOKEN")
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) { send(w, 200, map[string]bool{"ok": true}) })
	http.HandleFunc("/run", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			send(w, 405, map[string]string{"error": "Use POST"})
			return
		}
		if token != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Devvy-Tool-Token")), []byte(token)) != 1 {
			send(w, 401, map[string]string{"error": "Missing or wrong X-Devvy-Tool-Token"})
			return
		}
		var req request
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 10<<20)).Decode(&req); err != nil {
			send(w, 400, map[string]string{"error": "The body is not JSON"})
			return
		}
		out, err := convert(str(req.Inputs, "value", ""), str(req.Options, "from", "10"), str(req.Options, "to", "16"))
		if err != nil {
			send(w, 400, map[string]string{"error": err.Error()})
			return
		}
		send(w, 200, map[string]any{"outputs": map[string]string{"result": out}})
	})
	fmt.Printf("base-convert listening on http://127.0.0.1:%s\n", port)
	log.Fatal(http.ListenAndServe("127.0.0.1:"+port, nil))
}
