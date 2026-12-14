'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runAddon } = require('./helpers/lua');

// #6416: OpenMap Flightmap keeps Blizzard's buttons shown at zero alpha.
// Its own buttons carry taxi slots, can move out of view, and are reused.
function run(script) {
	return runAddon({
		stubs: ['stub_qol.lua'],
		addons: [{ name: 'Polestar', files: ['Core/Init.lua', 'Core/Compat.lua', 'Theme/Theme.xml', 'QoL/QoL.xml'] }],
		login: true,
		script: `
			local q, F = stub.qol, Polestar.QoL.Flight
			local nodes = { "Stormwind", "Lakeshire", "Sentinel Hill, Westfall" }
			q.nav.route = { { kind = "fly", to = { name = nodes[3] } } }
			local view = CreateFrame("Frame", "STBU_OpenMapFlightContainer", TaxiFrame)
			local root = CreateFrame("Frame", nil, view)
			local other = CreateFrame("Button", nil, root)
			other.node = { slot = 3 } -- not a flight point
			local a, b = CreateFrame("Button", nil, root), CreateFrame("Button", nil, root)
			local map = {}
			function map.RebuildPins(slot)
				a.node = { slot = slot, isTaxiSlot = true, state = "REACHABLE" }
				b.node = { slot = 2, isTaxiSlot = true, state = "REACHABLE" }
			end
			function map.UpdateModeUI(enabled)
				view:SetShown(enabled)
				TaxiButton3:SetAlpha(enabled and 0 or 1)
				if enabled then map.RebuildPins(3) end
			end
			STBU_OpenMapFlightmap = { TaxiMap = map, MapEngine = { PinRoot = function() return root end } }
			local function mark(pin)
				for _, c in ipairs(pin.children) do
					if c.Label and c.Bob and c:IsVisible() then return c end
				end
			end
			${script}
			for _, c in ipairs(q.calls) do assert(c[1] ~= "TakeTaxiNode", "map changes must not take a flight") end
			emit(true)`,
	}).emitted[0];
}

test('switching maps moves the same mark, even after Flightmap reuses pins', () => {
	assert.equal(run(`
		view:Hide()
		q.openTaxi(nodes)
		local m = assert(mark(TaxiButton3))
		map.UpdateModeUI(true)
		assert(mark(a) == m and m.Label:GetText() == "Sentinel Hill", "expected the OpenMap pin")
		assert(not m:IsMouseEnabled(), "the marker must leave the pin clickable")
		a:Hide()
		assert(not m:IsVisible(), "off screen")
		a:Show()
		assert(mark(a) == m)
		map.RebuildPins(1)
		assert(not m:IsVisible(), "slot no longer present")
		map.RebuildPins(3)
		assert(mark(a) == m)
		map.UpdateModeUI(false)
		assert(mark(TaxiButton3) == m and TaxiButton3:GetAlpha() == 1)
		Polestar.Set("qol.flightAutoTake", true)
		map.UpdateModeUI(true)
		assert(mark(a) == m)
		stub.fire("TAXIMAP_CLOSED")
		map.RebuildPins(3)
		assert(not m:IsShown() and not F.node)
	`), true);
});

test('a missing pin root or an unreachable pin cannot mark the wrong destination', () => {
	assert.equal(run(`
		map.RebuildPins(3)
		a.node.state = "DISTANT"
		q.openTaxi(nodes)
		assert(not mark(a) and not mark(other) and not mark(TaxiButton3))
		local engine = STBU_OpenMapFlightmap.MapEngine
		engine.PinRoot = function() return nil end
		map.RebuildPins(3)
		assert(not mark(a))
		engine.PinRoot = function() error("map unavailable") end
		map.RebuildPins(3)
		assert(not mark(a))
		map.UpdateModeUI(false)
		assert(mark(TaxiButton3) and F.node == 3)
	`), true);
});

test('closing the map before the deferred highlight leaves no stale slot or marker', () => {
	assert.equal(run(`
		map.RebuildPins(3)
		q.taxiNodes = nodes
		TaxiFrame:Show()
		stub.fire("TAXIMAP_OPENED", 1)
		stub.fire("TAXIMAP_CLOSED")
		stub.runTimers()
		assert(not F.node and not mark(a))
	`), true);
});

test('opening directly in OpenMap respects Lite Mode, replans, visibility and the highlight setting', () => {
	assert.equal(run(`
		Polestar.SetLiteMode(true)
		Polestar.Set("ui.reduceMotion", true)
		map.RebuildPins(3)
		q.openTaxi(nodes)
		local m = assert(mark(a), "expected the OpenMap pin on first open")
		assert(not m.Ripple:IsShown())
		q.nav.route[1].to.name = nodes[2]
		Polestar.Fire("ROUTE_CHANGED")
		assert(mark(b) == m and F.node == 2)
		Polestar.SetHidden(true)
		map.RebuildPins(3)
		assert(not m:IsShown())
		Polestar.SetHidden(false)
		assert(mark(b) == m)
		Polestar.Set("qol.flightHighlight", false)
		assert(not m:IsShown() and not F.node)
		Polestar.Set("qol.flightHighlight", true)
		assert(mark(b) == m)
	`), true);
});
