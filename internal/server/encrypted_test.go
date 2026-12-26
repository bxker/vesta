package server_test

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/bxker/vesta/internal/testkit"
)

const name = "b9KEMP43YEE-ionRjlGrhQ"

func sealedDoc(version int, text string) string {
	b, _ := json.Marshal(map[string]any{"version": version, "text": text})
	return string(b)
}

func households(f *testkit.Kit) map[string]bool {
	f.Helper()
	var me struct {
		Households []struct {
			ID        string `json:"id"`
			Encrypted bool   `json:"encrypted"`
		} `json:"households"`
	}
	f.OK(json.Unmarshal([]byte(f.Want(200, f.Do("GET", "/api/auth/me", "", ""))), &me))
	out := map[string]bool{}
	for _, h := range me.Households {
		out[h.ID] = h.Encrypted
	}
	return out
}

// An encrypted household: the server keeps documents it can't read, each at the next version
// of itself, and refuses readable ones.
func TestEncryptedHousehold(t *testing.T) {
	f := testkit.Setup(t)
	first := f.HID
	hid := f.Encrypted()
	if hs := households(f); hs[first] || !hs[hid] {
		t.Fatal(hs)
	}
	w := f.Do("PUT", f.API(testkit.Doc), testkit.JSON, `{"title":"Dentist"}`)
	if f.Want(403, w); !strings.Contains(w.Body.String(), `"encrypted"`) {
		t.Error(w.Body)
	}
	at := f.API("sealed?name=" + name)
	f.Want(200, f.Do("PUT", at, testkit.JSON, sealedDoc(1, "c2VhbGVk")))
	if w := f.Do("PUT", at, testkit.JSON, sealedDoc(1, "b3RoZXI")); w.Code != 409 || !strings.Contains(w.Body.String(), `"version":1`) {
		t.Error("an old version was taken:", w.Code, w.Body)
	}
	f.Want(409, f.Do("PUT", at, testkit.JSON, sealedDoc(3, "c2VhbGVk")))
	f.Want(200, f.Do("PUT", at, testkit.JSON, sealedDoc(2, "dHdv")))
	for why, body := range map[string]string{"readable": sealedDoc(3, "Dentist at 3pm"), "empty": sealedDoc(3, ""), "no version": `{"text":"dHdv"}`} {
		if w := f.Do("PUT", at, testkit.JSON, body); w.Code != 400 {
			t.Errorf("%s: %d", why, w.Code)
		}
	}
	f.Want(400, f.Do("PUT", f.API("sealed?name=items/a"), testkit.JSON, sealedDoc(1, "dHdv")))
	var all struct{ Docs map[string]json.RawMessage }
	f.OK(json.Unmarshal([]byte(f.Want(200, f.Do("GET", f.API("all"), "", ""))), &all))
	if len(all.Docs) != 1 || string(all.Docs["sealed/"+name]) != `{"v":2,"text":"dHdv"}` {
		t.Error(all.Docs)
	}
	// The readable household takes no sealed documents.
	f.HID = first
	f.Want(409, f.Do("PUT", f.API("sealed?name="+name), testkit.JSON, sealedDoc(1, "dHdv")))
}

func TestEncryptedPhotos(t *testing.T) {
	f := testkit.Setup(t)
	f.Encrypted()
	id := strings.Repeat("ab", 16)
	f.Want(415, f.Do("POST", f.API("assets"), "image/jpeg", "\xff\xd8 a photo"))
	f.Want(400, f.Do("POST", f.API("assets?id=nope"), "application/octet-stream", "sealed"))
	f.Want(200, f.Do("POST", f.API("assets?id="+id), "application/octet-stream", "sealed bytes"))
	f.Want(409, f.Do("POST", f.API("assets?id="+id), "application/octet-stream", "other bytes"))
	w := f.Do("GET", "/_blob/"+id, "", "")
	if f.Want(200, w); w.Header().Get("Content-Type") != "application/octet-stream" || !bytes.Equal(w.Body.Bytes(), []byte("sealed bytes")) {
		t.Error(w.Header(), w.Body)
	}
}

// A new server's first household is encrypted when asked, unless it already holds data.
func TestFirstHouseholdEncrypted(t *testing.T) {
	for _, data := range []bool{false, true} {
		f := testkit.Start(t, t.TempDir())
		if data {
			if _, _, err := f.Store.Put("items/a", json.RawMessage(`{"title":"From before"}`)); err != nil {
				t.Fatal(err)
			}
		}
		w := f.Do("POST", "/api/auth/setup", testkit.JSON, `{"code":"`+f.Accounts.SetupCode()+`",`+testkit.NewAccount("ana@example.com")+`,"household":{"key":"`+testkit.Sealed+`","label":"`+testkit.Sealed+`","encrypted":true}}`)
		f.Want(200, w)
		f.Cookie = testkit.CookieOf(w)
		for _, enc := range households(f) {
			if enc == data {
				t.Errorf("with data %v: encrypted %v", data, enc)
			}
		}
	}
}
