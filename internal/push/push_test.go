package push_test

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/bxker/vesta/internal/b64"
	"github.com/bxker/vesta/internal/push"
	"github.com/bxker/vesta/internal/testkit"
)

// phone is the browser's side of RFC 8291.

type phone struct {
	key  *ecdh.PrivateKey
	auth []byte
}

func newPhone(t *testing.T) phone {
	k, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	auth := make([]byte, 16)
	rand.Read(auth)
	return phone{k, auth}
}

func (ph phone) p256dh() string { return b64.Encode(ph.key.PublicKey().Bytes()) }

func (ph phone) open(t *testing.T, b []byte) string {
	t.Helper()
	salt, server, sealed := b[:16], b[21:21+int(b[20])], b[21+int(b[20]):]
	pub, err := ecdh.P256().NewPublicKey(server)
	if err != nil {
		t.Fatal(err)
	}
	shared, _ := ph.key.ECDH(pub)
	prk := push.Mac(salt, push.Mac(push.Mac(ph.auth, shared), []byte("WebPush: info\x00"), ph.key.PublicKey().Bytes(), server, []byte{1}))
	block, _ := aes.NewCipher(push.Mac(prk, []byte("Content-Encoding: aes128gcm\x00\x01"))[:16])
	gcm, _ := cipher.NewGCM(block)
	out, err := gcm.Open(nil, push.Mac(prk, []byte("Content-Encoding: nonce\x00\x01"))[:12], sealed, nil)
	if err != nil {
		t.Fatal(err)
	}
	if out[len(out)-1] != 2 {
		t.Error("no last-record marker")
	}
	return string(out[:len(out)-1])
}

// The example in RFC 8291, appendix A, pins the key derivation to the standard rather

// than to this file's own idea of it.

func TestDecryptsTheStandardsExample(t *testing.T) {
	k, err := ecdh.P256().NewPrivateKey(b64.Decode("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"))
	if err != nil {
		t.Fatal(err)
	}
	ph := phone{k, b64.Decode("BTBZMqHH6r4Tts7J_aSIgg")}
	got := ph.open(t, b64.Decode("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"))
	if got != "When I grow up, I want to be a watermelon" {
		t.Errorf("%q", got)
	}
}

func TestEndpoints(t *testing.T) {
	for _, s := range []string{"https://web.push.apple.com/QGx1", "https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"} {
		if !push.OkEndpoint(s) {
			t.Error("refused", s)
		}
	}
	for _, s := range []string{"http://web.push.apple.com/x", "https://evil.example/x", "https://push.apple.com.evil.example/x", "https://evilpush.apple.com/x", "https://web.push.apple.com:8443/x", "https://web.push.apple.com@evil.example/x", "https://192.168.1.1/x", "nonsense", ""} {
		if push.OkEndpoint(s) {
			t.Error("accepted", s)
		}
	}
}

// outbox stands in for the push services.

type outbox struct {
	mu     sync.Mutex
	status int
	sent   []sentPush
}

type sentPush struct {
	req  *http.Request
	body []byte
}

func (o *outbox) RoundTrip(r *http.Request) (*http.Response, error) {
	b, _ := io.ReadAll(r.Body)
	o.mu.Lock()
	defer o.mu.Unlock()
	o.sent = append(o.sent, sentPush{r, b})
	return &http.Response{StatusCode: o.status, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
}

// take returns what was sent since the last call, as "device: title / body".

func (o *outbox) take(t *testing.T, phones map[string]phone) []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	var out []string
	for _, s := range o.sent {
		name := strings.TrimPrefix(s.req.URL.Path, "/")
		var m push.Message
		if err := json.Unmarshal([]byte(phones[name].open(t, s.body)), &m); err != nil {
			t.Fatal(err)
		}
		out = append(out, name+": "+m.Title+" / "+m.Body)
	}
	o.sent = nil
	return out
}

func pushSetup(t *testing.T) (*testkit.Kit, *outbox, map[string]phone) {
	return pushSetupIn(t, false)
}

// pushSetupIn is pushSetup in a new encrypted household, when encrypted.
func pushSetupIn(t *testing.T, encrypted bool) (*testkit.Kit, *outbox, map[string]phone) {
	f := testkit.Setup(t)
	if encrypted {
		f.Encrypted()
	}
	o := &outbox{status: 201}
	f.Push.SetTransport(o)
	phones := map[string]phone{}
	f.Want(200, f.Do("POST", f.API("claim"), testkit.JSON, `{"person":"ana"}`))
	cookies := map[string]string{"ana": f.Cookie, "ben": f.Join("ben@example.com", "ben")}
	for _, name := range []string{"ana", "ben"} {
		ph := newPhone(t)
		phones[name] = ph
		s := push.Subscription{Endpoint: "https://web.push.apple.com/" + name}
		s.Keys.P256dh, s.Keys.Auth = ph.p256dh(), b64.Encode(ph.auth)
		by, _ := f.Accounts.Session(strings.TrimPrefix(cookies[name], "__Host-vesta="))
		if !f.Push.Subscribe(s, by, push.Prefs{Reminders: true, Changes: true}) {
			t.Fatal("not subscribed")
		}
	}
	return f, o, phones
}

func TestRemindersReachTheRightDevicesOnce(t *testing.T) {
	testkit.InZone(t, "America/New_York")
	f, o, phones := pushSetup(t)
	f.Do("PUT", f.API("doc?path=items/e"), testkit.JSON, `{"type":"event","title":"Dentist","date":"2027-01-04","start":"15:00","alert":"30","where":"Main St","who":["ana"]}`)
	f.Do("PUT", f.API("doc?path=items/t"), testkit.JSON, `{"type":"task","title":"Call plumber","due":"2027-01-04","who":["ben"]}`)
	f.Do("PUT", f.API("doc?path=items/u"), testkit.JSON, `{"type":"task","title":"Bins","due":"2027-01-04","who":[]}`)
	tick := func(clock string) []string {
		f.Push.Tick(context.Background(), testkit.At(t, "2027-01-04", clock))
		return o.take(t, phones)
	}
	testkit.Equal(t, tick("07:59"))
	testkit.Equal(t, tick("08:00"), "ana: Today / Bins", "ben: Today: 2 things / Call plumber\nBins")
	testkit.Equal(t, tick("08:00"))
	testkit.Equal(t, tick("14:29"))
	testkit.Equal(t, tick("14:30"), "ana: Dentist / At 3pm · Main St")
	f.Push.Forget(false) // as if the state were lost: what was sent is still known
	testkit.Equal(t, tick("14:31"))
}

func TestRequestToThePushService(t *testing.T) {
	f, o, phones := pushSetup(t)
	f.Want(200, f.Do("POST", "/api/push/test", testkit.JSON, `{"endpoint":"https://web.push.apple.com/ana"}`))
	h := o.sent[0].req.Header
	if h.Get("Urgency") != "high" || h.Get("TTL") != "86400" || h.Get("Content-Encoding") != "aes128gcm" || h.Get("Topic") != "test" {
		t.Error(h)
	}
	v, ok := strings.CutPrefix(h.Get("Authorization"), "vapid t=")
	jwt, key, ok2 := strings.Cut(v, ", k=")
	if !ok || !ok2 || key != f.Push.PublicKey {
		t.Fatal("authorization:", h.Get("Authorization"))
	}
	parts := strings.Split(jwt, ".")
	sig, sum := b64.Decode(parts[2]), sha256.Sum256([]byte(parts[0]+"."+parts[1]))
	if len(sig) != 64 || !ecdsa.Verify(f.Push.Key(), sum[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		t.Error("token signature doesn't verify")
	}
	if !bytes.Contains(b64.Decode(parts[1]), []byte(`"aud":"https://web.push.apple.com"`)) {
		t.Error("audience:", string(b64.Decode(parts[1])))
	}
	testkit.Equal(t, o.take(t, phones), "ana: Vesta / Notifications are on for this device.")

	o.status = 410
	f.Want(502, f.Do("POST", "/api/push/test", testkit.JSON, `{"endpoint":"https://web.push.apple.com/ana"}`))
	if _, still := f.Push.Find("https://web.push.apple.com/ana"); still {
		t.Error("a gone subscription is still kept")
	}
}

// "Test with Vesta closed": the test waits, so the app can be closed before it arrives.
func TestATestCanWaitForTheAppToClose(t *testing.T) {
	f, o, phones := pushSetup(t)
	f.Push.SetLater(100 * time.Millisecond)
	body := `{"endpoint":"https://web.push.apple.com/ana","later":true}`
	f.Want(202, f.Do("POST", "/api/push/test", testkit.JSON, body))
	f.Want(202, f.Do("POST", "/api/push/test", testkit.JSON, body)) // one is waiting already: still one
	testkit.Equal(t, o.take(t, phones))
	time.Sleep(400 * time.Millisecond)
	testkit.Equal(t, o.take(t, phones), "ana: Vesta / Notifications are on for this device.")
}

func TestChangesByOthers(t *testing.T) {
	f, o, phones := pushSetup(t)
	f.Push.SetGather(50 * time.Millisecond)
	f.Do("PUT", f.API("doc?path=home/settings"), testkit.JSON, `{"people":[{"id":"ana","name":"Ana"},{"id":"ben","name":"Ben"}]}`)
	log := f.API("doc?path=log/2027-01-04_ana")
	first := `{"t":1,"a":"added","k":"item","id":"x","title":"Milk"}`
	f.Do("PUT", log, testkit.JSON, `{"who":"ana","entries":[`+first+`]}`)
	f.Do("PUT", log, testkit.JSON, `{"who":"ana","entries":[`+first+`,{"t":2,"a":"edited","k":"item","id":"x","title":"Milk"},{"t":3,"a":"paid","k":"bill","id":"b","title":"Water","d":"$42.50"},{"t":4,"a":"completed","k":"task","id":"t","title":"Mow"}]}`)
	time.Sleep(400 * time.Millisecond)
	testkit.Equal(t, o.take(t, phones), "ben: Ana / Added Milk\nPaid Water · $42.50\nFinished Mow")
}

// Notifications follow membership: each household reaches its own members only, and a
// device that was signed out gets nothing.
func TestNotificationsStayInTheHousehold(t *testing.T) {
	testkit.InZone(t, "America/New_York")
	f, o, phones := pushSetup(t)
	first := f.HID
	task := func(title string) {
		f.Want(200, f.Do("PUT", f.API("doc?path=items/t"), testkit.JSON, `{"type":"task","title":"`+title+`","due":"2027-01-04","who":[]}`))
	}
	task("Ours")
	ben := f.Login("ben@example.com", "pw ben@example.com")
	f.As(ben, func() {
		var out struct{ Household string }
		json.Unmarshal([]byte(f.Want(200, f.Do("POST", "/api/auth/household", testkit.JSON, `{"key":"`+testkit.Sealed+`","label":"`+testkit.Sealed+`"}`))), &out)
		f.HID = out.Household
		task("Cabin")
		f.HID = first
	})
	f.Push.Tick(context.Background(), testkit.At(t, "2027-01-04", "08:00"))
	testkit.Equal(t, o.take(t, phones), "ana: Today / Ours", "ben: Today / Ours", "ben: Today / Cabin")

	f.Want(200, f.Do("POST", f.API("remove-member"), testkit.JSON, `{"account":"`+f.AccountID("ben@example.com")+`"}`))
	f.Want(200, f.Do("POST", "/api/auth/logout", testkit.JSON, "{}"))
	f.Push.Forget(true)
	f.Push.Tick(context.Background(), testkit.At(t, "2027-01-04", "08:00"))
	testkit.Equal(t, o.take(t, phones), "ben: Today / Cabin")
}

// The state of reminders must survive an update, or everyone gets today's again.
func TestKeepsItsState(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "push.json"), []byte(`{"subs":[],"sent":{"am:2026-12-21":1797861600000},"lastRun":1797861600123}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if last, sent := testkit.Start(t, dir).Push.State(); last != 1797861600123 || sent != 1 {
		t.Error("reminder state lost:", last, sent)
	}
}
