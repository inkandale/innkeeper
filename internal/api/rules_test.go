package api

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/inkandale/innkeeper/internal/bulk"
	"github.com/inkandale/innkeeper/internal/jobs"
	"github.com/inkandale/innkeeper/internal/library"
	"github.com/inkandale/innkeeper/internal/plugins"
	"github.com/inkandale/innkeeper/protocol"
)

// startHide runs the hide job until the test ends.
func startHide(e *testEnv) {
	w := &jobs.Worker{Queue: e.s.Queue, Log: quiet, Poll: 50 * time.Millisecond,
		Handlers: map[string]jobs.Handler{bulk.HideKind: bulk.Hide(e.s.Lib, nil)}}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()
	e.t.Cleanup(func() { cancel(); <-done })
}

// eventually fails the test unless ok turns true within 10 seconds.
func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); !ok(); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("never %s", what)
		}
	}
}

// archivedReason is card id's archived_reason, or "-" when it isn't archived.
func (e *testEnv) archivedReason(id int64) string {
	e.t.Helper()
	var c entityOut
	e.call("GET", fmt.Sprintf("/cards/%d", id), nil, 200, &c)
	if c.ArchivedAt == nil {
		return "-"
	}
	return c.ArchivedReason
}

// newRule saves a search named name for filter and a rule on it, disabled.
func (e *testEnv) newRule(name string, filter, rule map[string]any) ruleItem {
	e.t.Helper()
	var ss savedSearchItem
	e.call("POST", "/saved-searches", map[string]any{"name": name, "filter": filter}, 201, &ss)
	rule["name"], rule["saved_search_id"] = name, ss.ID
	var r ruleItem
	e.call("POST", "/rules", rule, 201, &r)
	return r
}

// putRule saves r with change made to its spec.
func (e *testEnv) putRule(r ruleItem, change func(*library.RuleSpec)) ruleItem {
	e.t.Helper()
	spec := library.RuleSpec(r.RuleFields)
	change(&spec)
	var out ruleItem
	e.call("PUT", fmt.Sprintf("/rules/%d", r.ID), spec, 200, &out)
	return out
}

func enable(s *library.RuleSpec) { s.Enabled = true }

func TestNarrowingARuleGivesItsCardsBackInTheLibraryItLeft(t *testing.T) {
	e := newEnv(t)
	startHide(e)
	var two library.LibrarySummary
	e.call("POST", "/libraries", map[string]any{"name": "Two"}, 201, &two)
	a := e.createCard(`{"name": "Junk a"}`).ID
	b, _, err := e.s.Lib.Cards.Create(context.Background(), two.ID, "junk-b", "upload", library.Edit{Data: []byte(`{"name": "Junk b"}`), Source: "ui"})
	if err != nil {
		t.Fatal(err)
	}
	r := e.newRule("Junk", map[string]any{"name": "junk"}, map[string]any{"action": "archive", "all_libraries": true, "enabled": true})
	if r.Enabled {
		t.Fatal("a new rule started enabled")
	}
	r = e.putRule(r, enable)
	eventually(t, "archived both", func() bool { return e.archivedReason(a) == r.Reason() && e.archivedReason(b.ID) == r.Reason() })

	e.putRule(r, func(s *library.RuleSpec) { s.AllLibraries, s.Libraries = false, []int64{library.DefaultLibrary} })
	eventually(t, "gave b back", func() bool { return e.archivedReason(b.ID) == "-" })
	if e.archivedReason(a) != r.Reason() {
		t.Fatal("a came back in the library the rule still covers")
	}

	var list []ruleItem
	e.call("GET", fmt.Sprintf("/rules?library=%d", two.ID), nil, 200, &list)
	if len(list) != 0 {
		t.Fatalf("rules covering Two = %+v", list)
	}
	e.call("GET", "/rules?library=1", nil, 200, &list)
	if len(list) != 1 || !slices.Equal(list[0].Affected, []library.RuleCount{{Library: 1, Cards: 1}}) || list[0].SavedSearch != "Junk" {
		t.Fatalf("rules covering 1 = %+v", list)
	}
}

func TestRulesRefuseAWrongScopeOrActionAndGuardTheirSearch(t *testing.T) {
	e := newEnv(t)
	var col library.Collection
	e.call("POST", "/collections", map[string]any{"name": "Elves"}, 201, &col)
	var ss savedSearchItem
	e.call("POST", "/saved-searches", map[string]any{"name": "Elves", "filter": map[string]any{"tag": "elf"}}, 201, &ss)
	collect := map[string]any{"name": "Collect elves", "saved_search_id": ss.ID, "action": "collect", "collection_id": col.ID, "all_libraries": true, "enabled": false}
	e.call("POST", "/rules", collect, 400, nil)
	collect["all_libraries"], collect["libraries"] = false, []int64{1}
	var r ruleItem
	e.call("POST", "/rules", collect, 201, &r)

	spec := library.RuleSpec(r.RuleFields)
	spec.Action, spec.CollectionID, spec.AllLibraries = "archive", nil, true
	e.call("PUT", fmt.Sprintf("/rules/%d", r.ID), spec, 400, nil)
	e.call("PUT", fmt.Sprintf("/rules/%d", r.ID), map[string]any{"name": "Collect elves", "saved_search_id": ss.ID,
		"action": "collect", "collection_id": col.ID, "libraries": []int64{1}, "all_libraries": false}, 422, nil)

	res := e.call("DELETE", fmt.Sprintf("/saved-searches/%d", ss.ID), nil, 409, nil)
	if !strings.Contains(string(res.Body), "Collect elves") {
		t.Fatalf("409 = %s", res)
	}
	var list []savedSearchItem
	e.call("GET", "/saved-searches", nil, 200, &list)
	if len(list) != 1 || len(list[0].Rules) != 1 || list[0].Rules[0].Name != "Collect elves" {
		t.Fatalf("searches = %+v", list)
	}
}

func TestDeletingARuleGivesBackWhatItDid(t *testing.T) {
	e := newEnv(t)
	startHide(e)
	junk := e.createCard(`{"name": "Junk", "tags": ["junk"]}`).ID
	r := e.putRule(e.newRule("Tagged junk", map[string]any{"tag": "junk"}, map[string]any{"action": "archive", "all_libraries": true, "enabled": false}), enable)
	eventually(t, "archived the junk", func() bool { return e.archivedReason(junk) == r.Reason() })
	e.call("DELETE", fmt.Sprintf("/rules/%d", r.ID), nil, 204, nil)
	eventually(t, "gave the junk back", func() bool { return e.archivedReason(junk) == "-" })
}

func TestRulePreviewCountsWhatTheJobThenDoesAndChangesNothing(t *testing.T) {
	e := newEnv(t)
	startHide(e)
	one, two := e.createCard(`{"name": "Junk one"}`).ID, e.createCard(`{"name": "Junk two"}`).ID
	e.createCard(`{"name": "Keeper"}`)
	owned := e.createCard(`{"name": "Junk owned"}`).ID
	e.call("PUT", fmt.Sprintf("/cards/%d/archived", owned), map[string]any{"archived": true}, 204, nil)
	r := e.newRule("Junk", map[string]any{"name": "junk"}, map[string]any{"action": "archive", "all_libraries": true, "enabled": false})

	preview := func(spec library.RuleSpec) rulePreview {
		t.Helper()
		var out []rulePreview
		e.call("POST", "/rules/preview", map[string]any{"id": r.ID, "rule": spec}, 200, &out)
		if len(out) != 1 || out[0].Library != 1 {
			t.Fatalf("preview = %+v", out)
		}
		return out[0]
	}
	p := preview(library.RuleSpec(r.RuleFields))
	if p.Apply.Total != 2 || len(p.Apply.Hits) != 2 || p.GiveBack.Total != 0 {
		t.Fatalf("preview %+v", p)
	}
	if e.archivedReason(one) != "-" {
		t.Fatal("the preview archived a card")
	}

	r = e.putRule(r, enable)
	var prog bulk.HideProgress
	eventually(t, "finished the hide job", func() bool {
		var raw []byte
		err := e.pool.QueryRow(context.Background(), `SELECT progress FROM job WHERE kind = $1 AND status = 'succeeded' ORDER BY id DESC LIMIT 1`,
			bulk.HideKind).Scan(&raw)
		return err == nil && json.Unmarshal(raw, &prog) == nil
	})
	if prog.Archived != p.Apply.Total || e.archivedReason(two) != r.Reason() {
		t.Fatalf("the job archived %d, the preview said %d", prog.Archived, p.Apply.Total)
	}

	// A narrower search would give one back, without saving.
	var narrow savedSearchItem
	e.call("POST", "/saved-searches", map[string]any{"name": "Junk one", "filter": map[string]any{"name": "junk one"}}, 201, &narrow)
	spec := library.RuleSpec(r.RuleFields)
	spec.SavedSearchID = narrow.ID
	if p := preview(spec); p.Apply.Total != 0 || p.GiveBack.Total != 1 || p.GiveBack.Hits[0].ID != two {
		t.Fatalf("narrower preview %+v", p)
	}
	if e.archivedReason(two) != r.Reason() {
		t.Fatal("the preview gave a card back")
	}
}

func TestRulePreviewReadsAnUnsavedFilter(t *testing.T) {
	e := newEnv(t)
	e.createCard(`{"name": "Junk one"}`)
	e.createCard(`{"name": "Junk two"}`)
	e.createCard(`{"name": "Keeper"}`)
	spec := map[string]any{"name": "Junk", "saved_search_id": 0, "action": "archive", "all_libraries": true, "enabled": false}

	var out []rulePreview
	e.call("POST", "/rules/preview", map[string]any{"rule": spec, "filter": map[string]any{"name": "junk"}}, 200, &out)
	if len(out) != 1 || out[0].Apply.Total != 2 {
		t.Fatalf("preview of name junk = %+v, want 2 to archive", out)
	}
	e.call("POST", "/rules/preview", map[string]any{"rule": spec, "filter": map[string]any{"name": "keeper"}}, 200, &out)
	if len(out) != 1 || out[0].Apply.Total != 1 {
		t.Fatalf("preview of name keeper = %+v, want 1 to archive", out)
	}
	// Without a filter, saved search 0 still has to exist.
	e.call("POST", "/rules/preview", map[string]any{"rule": spec}, 422, nil)
}

func TestRulePreviewRefusesAFilterASavedSearchRefuses(t *testing.T) {
	e := newEnv(t)
	bad := map[string]any{"enrichment": "nope", "gte": 1}
	e.call("POST", "/saved-searches", map[string]any{"name": "Bad", "filter": bad}, 400, nil)
	// Covering no library, the preview never searches, so only a check up front refuses it.
	spec := map[string]any{"name": "Bad", "saved_search_id": 0, "action": "archive", "all_libraries": false, "libraries": []int64{}, "enabled": false}
	e.call("POST", "/rules/preview", map[string]any{"rule": spec, "filter": bad}, 400, nil)
}

func TestRulePreviewLeavesOutCardsAnEarlierArchiveRuleTakes(t *testing.T) {
	e := newEnv(t)
	e.createCard(`{"name": "Junk one"}`)
	first := e.newRule("First", map[string]any{"name": "junk"}, map[string]any{"action": "archive", "all_libraries": true, "enabled": false})
	e.putRule(first, enable)
	var ss savedSearchItem
	e.call("POST", "/saved-searches", map[string]any{"name": "Second", "filter": map[string]any{"name": "junk"}}, 201, &ss)
	spec := library.RuleSpec{Name: "Second", SavedSearchID: ss.ID, Action: "archive", AllLibraries: true}
	var out []rulePreview
	e.call("POST", "/rules/preview", map[string]any{"rule": spec}, 200, &out)
	if len(out) != 1 || out[0].Apply.Total != 0 {
		t.Fatalf("preview %+v", out)
	}
}

// Reason is the archived_reason of the cards r archives.
func (r ruleItem) Reason() string { return library.Rule{ID: r.ID}.Reason() }

// shippedRuleArchives installs plugin "junky", which ships a search for junk,
// puts an archive rule on its instance's copy, and returns the instance and
// the card the rule archived.
func shippedRuleArchives(e *testEnv) (inst, card int64) {
	e.t.Helper()
	junky := *e.manifests["fake"]
	junky.Name = "junky"
	junky.Command = []string{junky.Command[0], "-name=junky"}
	junky.Searches = map[string]protocol.Search{"junk": {Name: "Junk", Filter: map[string]any{"name": "junk"}}}
	e.manifests["junky"] = &junky
	inst, err := e.s.Registry.CreateInstance(context.Background(), plugins.NewInstance{Plugin: "junky"})
	if err != nil {
		e.t.Fatal(err)
	}
	card = e.createCard(`{"name": "Junk"}`).ID
	var searches []savedSearchItem
	e.call("GET", "/saved-searches", nil, 200, &searches)
	if len(searches) != 1 || searches[0].InstanceID == nil || *searches[0].InstanceID != inst {
		e.t.Fatalf("searches = %+v", searches)
	}
	var r ruleItem
	e.call("POST", "/rules", map[string]any{"name": "Junk", "saved_search_id": searches[0].ID, "action": "archive",
		"all_libraries": true, "enabled": false}, 201, &r)
	r = e.putRule(r, enable)
	eventually(e.t, "archived the junk", func() bool { return e.archivedReason(card) == r.Reason() })
	return inst, card
}

func TestDeletingAnInstanceGivesBackWhatItsRulesDid(t *testing.T) {
	e := newEnv(t)
	startHide(e)
	inst, card := shippedRuleArchives(e)
	e.call("DELETE", fmt.Sprintf("/instances/%d", inst), nil, 204, nil)
	eventually(t, "gave the junk back", func() bool { return e.archivedReason(card) == "-" })
}

func TestRemovingAPluginsDataGivesBackWhatItsRulesDid(t *testing.T) {
	e := newEnv(t)
	startHide(e)
	_, card := shippedRuleArchives(e)
	delete(e.manifests, "junky") // uninstalled
	e.call("DELETE", "/plugins/junky/data", nil, 204, nil)
	eventually(t, "gave the junk back", func() bool { return e.archivedReason(card) == "-" })
}

func TestRulePreviewLeavesOutGiveBackAnotherArchiveRuleHolds(t *testing.T) {
	e := newEnv(t)
	startHide(e)
	card := e.createCard(`{"name": "Junk one"}`).ID
	first := e.putRule(e.newRule("First", map[string]any{"name": "junk"}, map[string]any{"action": "archive", "all_libraries": true, "enabled": false}), enable)
	eventually(t, "archived the card", func() bool { return e.archivedReason(card) == first.Reason() })
	e.putRule(e.newRule("Second", map[string]any{"name": "junk"}, map[string]any{"action": "archive", "all_libraries": true, "enabled": false}), enable)

	var none savedSearchItem
	e.call("POST", "/saved-searches", map[string]any{"name": "None", "filter": map[string]any{"name": "zzz"}}, 201, &none)
	spec := library.RuleSpec(first.RuleFields)
	spec.SavedSearchID = none.ID
	var out []rulePreview
	e.call("POST", "/rules/preview", map[string]any{"id": first.ID, "rule": spec}, 200, &out)
	if len(out) != 1 || out[0].GiveBack.Total != 0 {
		t.Fatalf("preview %+v", out)
	}
}

func TestRulePreviewRefusesWhatASaveRefuses(t *testing.T) {
	e := newEnv(t)
	r := e.newRule("Junk", map[string]any{"name": "junk"}, map[string]any{"action": "archive", "all_libraries": true, "enabled": false})
	spec := library.RuleSpec(r.RuleFields)
	spec.AllLibraries, spec.Libraries = false, []int64{999}
	e.call("POST", "/rules/preview", map[string]any{"rule": spec}, 422, nil)
	spec = library.RuleSpec(r.RuleFields)
	spec.Action, spec.CollectionID = "collect", nil
	e.call("POST", "/rules/preview", map[string]any{"id": r.ID, "rule": spec}, 422, nil)
}

func TestTurningOnAPushRuleSyncsItsApp(t *testing.T) {
	e := newEnv(t)
	e.work()
	inst, _ := e.target()
	var c entityOut
	e.call("POST", "/cards", map[string]any{"data": map[string]any{"name": "Brakka", "first_mes": "Hail.", "tags": []string{"wholesome"}}}, 201, &c)
	var missing map[string]any
	e.call("POST", "/rules", map[string]any{"name": "Nowhere", "saved_search_id": 1, "action": "push", "instance_id": 999999, "all_libraries": true, "enabled": false}, 404, &missing)
	r := e.newRule("Wholesome", map[string]any{"tag": "wholesome"}, map[string]any{"action": "push", "instance_id": inst, "all_libraries": true, "enabled": false})
	spec := library.RuleSpec(r.RuleFields)
	spec.Enabled = true
	e.call("PUT", fmt.Sprintf("/rules/%d", r.ID), spec, 200, &r)
	eventually(t, "pushed the matching card", func() bool {
		var list []map[string]any
		e.call("GET", fmt.Sprintf("/cards/%d/bindings", c.ID), nil, 200, &list)
		return len(list) == 1
	})
	// The app breaking doesn't stop the owner turning the rule off.
	if _, err := e.pool.Exec(context.Background(), `UPDATE plugin_instance SET broken_error = 'gone', broken_at = now() WHERE id = $1`, inst); err != nil {
		t.Fatal(err)
	}
	spec.Enabled = false
	e.call("PUT", fmt.Sprintf("/rules/%d", r.ID), spec, 200, &r)
}

func TestPushRulePreviewCountsBlockedCards(t *testing.T) {
	e := newEnv(t)
	inst, _ := e.target()
	e.call("POST", "/cards", map[string]any{"data": map[string]any{"name": "Brakka", "tags": []string{"wholesome", "nsfw"}}}, 201, nil)
	e.call("POST", "/cards", map[string]any{"data": map[string]any{"name": "Carrow", "tags": []string{"wholesome"}}}, 201, nil)
	block := e.newRule("No NSFW", map[string]any{"tag": "nsfw"}, map[string]any{"action": "block", "instance_id": inst, "all_libraries": true, "enabled": false})
	spec := library.RuleSpec(block.RuleFields)
	spec.Enabled = true
	e.call("PUT", fmt.Sprintf("/rules/%d", block.ID), spec, 200, nil)
	push := e.newRule("Wholesome", map[string]any{"tag": "wholesome"}, map[string]any{"action": "push", "instance_id": inst, "all_libraries": true, "enabled": false})
	var out []rulePreview
	e.call("POST", "/rules/preview", map[string]any{"id": push.ID, "rule": library.RuleSpec(push.RuleFields)}, 200, &out)
	if len(out) != 1 || out[0].Apply.Total != 1 || out[0].Blocked != 1 {
		t.Fatalf("preview = %+v", out)
	}
}
