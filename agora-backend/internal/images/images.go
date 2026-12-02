// Package images downloads and validates recipe illustrations.
package images

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"syscall"
	"time"
)

const MaxBytes = 5 << 20

var allowedTypes = map[string]bool{
	"image/jpeg": true,
	"image/png":  true,
	"image/webp": true,
	"image/gif":  true,
}

// ValidateBytes checks size and sniffs the real content type (never trusts the sender).
func ValidateBytes(b []byte) (string, error) {
	if len(b) == 0 {
		return "", errors.New("empty image")
	}
	if len(b) > MaxBytes {
		return "", fmt.Errorf("image too large (max %d MB)", MaxBytes>>20)
	}
	ct := http.DetectContentType(b)
	if !allowedTypes[ct] {
		return "", fmt.Errorf("unsupported image type %q (png, jpeg, webp, gif only)", ct)
	}
	return ct, nil
}

// FromData decodes a base64 string or a data: URI.
func FromData(data string) ([]byte, string, error) {
	data = strings.TrimSpace(data)
	if strings.HasPrefix(data, "data:") {
		i := strings.Index(data, ",")
		if i < 0 {
			return nil, "", errors.New("malformed data URI")
		}
		data = data[i+1:]
	}
	b, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		b, err = base64.RawStdEncoding.DecodeString(data)
		if err != nil {
			return nil, "", errors.New("invalid base64 image data")
		}
	}
	ct, err := ValidateBytes(b)
	return b, ct, err
}

// blockPrivate refuses connections to loopback / private / link-local addresses (SSRF guard),
// checked on the resolved IP at dial time so DNS tricks cannot bypass it.
func blockPrivate(network, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	ip := net.ParseIP(host)
	if ip == nil || ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() || ip.IsUnspecified() || ip.IsMulticast() {
		return fmt.Errorf("blocked address %s", host)
	}
	return nil
}

func newClient() *http.Client {
	dialer := &net.Dialer{Timeout: 5 * time.Second, Control: blockPrivate}
	return &http.Client{
		Timeout: 15 * time.Second,
		Transport: &http.Transport{
			DialContext:           dialer.DialContext,
			TLSHandshakeTimeout:   5 * time.Second,
			ResponseHeaderTimeout: 10 * time.Second,
		},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 3 {
				return errors.New("too many redirects")
			}
			return nil
		},
	}
}

// FromURL downloads an http(s) image.
func FromURL(ctx context.Context, raw string) ([]byte, string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, "", errors.New("image_url must be a valid http(s) URL")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("User-Agent", "Agora/1.0 (recipe image fetch)")
	req.Header.Set("Accept", "image/*")
	resp, err := newClient().Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("download failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("download failed: HTTP %d", resp.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, MaxBytes+1))
	if err != nil {
		return nil, "", fmt.Errorf("download failed: %w", err)
	}
	ct, err := ValidateBytes(b)
	return b, ct, err
}
