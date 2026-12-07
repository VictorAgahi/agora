package api

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// Sans diffusion, le flux /api/stream doit quand meme recevoir des octets
// (commentaire SSE) avant la coupure d'inactivite de Cloudflare.
func TestSSEHubHeartbeat(t *testing.T) {
	old := heartbeatInterval
	heartbeatInterval = 50 * time.Millisecond
	defer func() { heartbeatInterval = old }()

	ts := httptest.NewServer(NewSSEHub())
	defer ts.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL, nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()

	lines := make(chan string, 16)
	go func() {
		defer close(lines)
		r := bufio.NewReader(resp.Body)
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			lines <- strings.TrimRight(line, "\r\n")
		}
	}()

	deadline := time.After(time.Second)
	for {
		select {
		case line, ok := <-lines:
			if !ok {
				t.Fatal("flux ferme avant le heartbeat")
			}
			if line == ": keepalive" {
				return
			}
		case <-deadline:
			t.Fatal("aucun heartbeat recu en 1 s avec un intervalle de 50 ms")
		}
	}
}
