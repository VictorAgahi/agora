package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// readEvent lit un evenement SSE (lignes jusqu'a la ligne vide) et renvoie
// son type et ses donnees.
func readEvent(r *bufio.Reader) (string, string, error) {
	var event, data string
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return "", "", err
		}
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			if event != "" || data != "" {
				return event, data, nil
			}
			continue
		}
		switch {
		case strings.HasPrefix(line, "event:"):
			event = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		case strings.HasPrefix(line, "data:"):
			data = strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		}
	}
}

// Le serveur doit envoyer un ping JSON-RPC sur le flux SSE sans attendre le
// client, pour que le flux ne reste jamais muet (coupure Cloudflare a 100 s).
func TestSSEKeepAliveSendsPing(t *testing.T) {
	srv := newServer(nil, nil, 50*time.Millisecond)
	ts := httptest.NewServer(srv.SSEServer())
	defer ts.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/sse", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET /sse: %v", err)
	}
	defer resp.Body.Close()
	reader := bufio.NewReader(resp.Body)

	event, endpoint, err := readEvent(reader)
	if err != nil {
		t.Fatalf("lecture de l'evenement endpoint: %v", err)
	}
	if event != "endpoint" {
		t.Fatalf("premier evenement attendu 'endpoint', recu %q", event)
	}

	type result struct {
		event, data string
		err         error
	}
	got := make(chan result, 1)
	go func() {
		e, d, err := readEvent(reader)
		got <- result{e, d, err}
	}()

	var ping struct {
		JSONRPC string          `json:"jsonrpc"`
		ID      json.RawMessage `json:"id"`
		Method  string          `json:"method"`
	}
	select {
	case r := <-got:
		if r.err != nil {
			t.Fatalf("lecture du keepalive: %v", r.err)
		}
		if r.event != "message" {
			t.Fatalf("evenement keepalive attendu 'message', recu %q", r.event)
		}
		if err := json.Unmarshal([]byte(r.data), &ping); err != nil {
			t.Fatalf("donnees keepalive non JSON: %v (%q)", err, r.data)
		}
		if ping.JSONRPC != "2.0" || ping.Method != "ping" || len(ping.ID) == 0 {
			t.Fatalf("ping JSON-RPC attendu, recu %q", r.data)
		}
	case <-time.After(time.Second):
		t.Fatal("aucun keepalive recu en 1 s avec un intervalle de 50 ms")
	}

	// La reponse du client au ping doit etre acceptee sans erreur.
	body := `{"jsonrpc":"2.0","id":` + string(ping.ID) + `,"result":{}}`
	post, err := http.Post(ts.URL+endpoint, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatalf("POST reponse au ping: %v", err)
	}
	post.Body.Close()
	if post.StatusCode != http.StatusAccepted {
		t.Fatalf("reponse au ping: statut %d, attendu 202", post.StatusCode)
	}

	// Le flux continue ensuite a pinguer, sans evenement d'erreur intercale.
	go func() {
		e, d, err := readEvent(reader)
		got <- result{e, d, err}
	}()
	select {
	case r := <-got:
		if r.err != nil {
			t.Fatalf("lecture du second keepalive: %v", r.err)
		}
		if r.event != "message" || !strings.Contains(r.data, `"method":"ping"`) {
			t.Fatalf("second evenement attendu: ping, recu %q %q", r.event, r.data)
		}
	case <-time.After(time.Second):
		t.Fatal("aucun second keepalive recu")
	}
}
