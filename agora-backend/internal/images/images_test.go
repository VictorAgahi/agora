package images

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

var tinyPNG = []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")

func TestFromData(t *testing.T) {
	b64 := base64.StdEncoding.EncodeToString(tinyPNG)
	for _, in := range []string{b64, "data:image/png;base64," + b64} {
		if _, ct, err := FromData(in); err != nil || ct != "image/png" {
			t.Fatalf("FromData(%.20q) = %v, %v", in, ct, err)
		}
	}
	if _, _, err := FromData(base64.StdEncoding.EncodeToString([]byte("<svg onload=alert(1)>"))); err == nil {
		t.Fatal("svg/html must be rejected")
	}
	if _, _, err := FromData("!!not base64!!"); err == nil {
		t.Fatal("garbage must be rejected")
	}
}

func TestFromURL_RejectsBadSchemesAndPrivateHosts(t *testing.T) {
	for _, u := range []string{"file:///etc/passwd", "ftp://x/y.png", "javascript:alert(1)", ""} {
		if _, _, err := FromURL(context.Background(), u); err == nil {
			t.Fatalf("%q should be rejected", u)
		}
	}
	// httptest listens on 127.0.0.1: the SSRF guard must refuse it
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write(tinyPNG) }))
	defer srv.Close()
	_, _, err := FromURL(context.Background(), srv.URL)
	if err == nil || !strings.Contains(err.Error(), "blocked") {
		t.Fatalf("loopback must be blocked, got %v", err)
	}
}
