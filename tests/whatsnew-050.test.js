'use strict';
// Interactive 0.5.0 What's New (/polestar whatsnew, addon/Polestar/UI/WhatsNew.lua):
// - NOTES[1] is 0.5.0 with Full/Lite Mode cards, clickable 0.5 skin cards, and
//   six concise highlight notes.
// - Clicking Lite Mode / Full Mode switches ui.mode immediately and updates the
//   active highlight (and stays synced on external MODE_CHANGED).
// - Clicking a skin card switches ui.skin live, updates the active card highlight,
//   and card artwork has mouse disabled so clicking anywhere on the card works.
// - Clicking "See all skins in Settings" opens Settings on ui.skin above What's New
//   without closing What's New (only Got it or X closes What's New).
// - With Polestar_Skins loaded, the 2x6 grid shows the 9 new Polestar looks,
//   the player's own Class skin, 1 more featured Class skin (Druid, or Warlock
//   for Druids), and a 12th "See more" card that opens Settings on ui.skin
//   without closing What's New — never the older Game looks.
// - Gamepad focus stops include mode cards, skin cards, the all-skins link, and footer.
// - Reopening reuses pooled cards/frames and hidden What's New does not repaint on
//   unrelated SETTING_CHANGED events; combat never calls LoadAddOn.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runAddon } = require('./helpers/lua');

const FILES = ['Core/Core.xml', 'Theme/Theme.xml', 'UI/UI.xml'];

function run(script, opts = {}) {
	return runAddon({
		stubs: ['stub_ui.lua'],
		addons: [{ name: 'Polestar', files: FILES }, ...(opts.addons || [])],
		saved: opts.saved && { Polestar: opts.saved },
		script: `uistub.install()
stub.login()
${script}`,
	}).emitted;
}

test('0.5.0 What\'s New renders Mode cards, Skin cards, and six highlights', () => {
	const [out] = run(`
		local WN = Polestar.UI.WhatsNew
		SlashCmdList.POLESTAR("whatsnew")
		local F = PolestarWhatsNew
		local heads = {}
		for i, n in ipairs(F.Body.Notes) do
			if n.Head:IsShown() then heads[#heads + 1] = n.Head:GetText() end
		end
		local skins = {}
		for i, c in ipairs(F.Skins or {}) do
			if c:IsShown() then skins[#skins + 1] = c.psLook end
		end
		emit({
			version = WN.NOTES[1].version,
			latest = WN.LATEST,
			shown = F:IsShown(),
			title = F.Hero.Title:GetText(),
			modeCards = F.ModePicker and #F.ModePicker.Cards or 0,
			skinCount = #skins,
			skins = skins,
			hasAllSkins = F.AllSkins ~= nil and F.AllSkins:IsShown(),
			heads = heads,
		})
	`);
	assert.equal(out.version, '0.5.0');
	assert.equal(out.latest, '0.5.0');
	assert.equal(out.shown, true);
	assert.equal(out.title, "What's new in Polestar 0.5.0");
	assert.equal(out.modeCards, 2);
	assert.ok(out.skinCount >= 6, `expected at least 6 skin cards, got ${out.skinCount}`);
	assert.equal(out.hasAllSkins, true);
	assert.deepEqual(out.heads, [
		'Rebuilt 1-60 leveling routes',
		'Refreshed Settings & Guide Menu',
		'Super compact window (alpha)',
		'Faster, lighter, smaller',
		'Quality-of-life upgrades',
		'Fixes from your reports',
	]);
});

test('clicking Mode cards switches ui.mode live and stays in sync on MODE_CHANGED', () => {
	const [out] = run(`
		Polestar.UI.WhatsNew.Show()
		local F = PolestarWhatsNew
		local fullCard, liteCard = F.ModePicker.Cards[1], F.ModePicker.Cards[2]
		local before = { mode = Polestar.Mode(), full = fullCard.psSelected, lite = liteCard.psSelected }
		liteCard:Click()
		local afterLite = { mode = Polestar.Mode(), full = fullCard.psSelected, lite = liteCard.psSelected }
		fullCard:Click()
		local afterFull = { mode = Polestar.Mode(), full = fullCard.psSelected, lite = liteCard.psSelected }
		-- External mode switch updates cards while open.
		Polestar.Set("ui.mode", "lite")
		local external = { mode = Polestar.Mode(), full = fullCard.psSelected, lite = liteCard.psSelected }
		-- Right-click resets to Full Mode.
		liteCard:Click("RightButton")
		local reset = { mode = Polestar.Mode(), full = fullCard.psSelected, lite = liteCard.psSelected }
		emit({ before = before, afterLite = afterLite, afterFull = afterFull, external = external, reset = reset })
	`);
	assert.deepEqual(out.before, { mode: 'full', full: true, lite: false });
	assert.deepEqual(out.afterLite, { mode: 'lite', full: false, lite: true });
	assert.deepEqual(out.afterFull, { mode: 'full', full: true, lite: false });
	assert.deepEqual(out.external, { mode: 'lite', full: false, lite: true });
	assert.deepEqual(out.reset, { mode: 'full', full: true, lite: false });
});

test('clicking a Skin card switches ui.skin live, highlights it, and keeps card artwork click-through', () => {
	const [out] = run(`
		Polestar.UI.WhatsNew.Show()
		local F = PolestarWhatsNew
		local function findSkin(id)
			for _, c in ipairs(F.Skins or {}) do
				if c:IsShown() and c.psLook == id then return c end
			end
		end
		local function mouseTreeOff(frame)
			if frame.IsMouseEnabled and frame:IsMouseEnabled() then return false end
			if frame.GetChildren then
				for _, ch in ipairs({ frame:GetChildren() }) do
					if not mouseTreeOff(ch) then return false end
				end
			end
			return true
		end
		local target = findSkin("folio") or findSkin("forever")
		assert(target, "expected folio or forever skin card")
		local targetId = target.psLook
		local artClickThrough = mouseTreeOff(target.Art)
		local beforeScroll = 120
		Polestar.Widgets.ScrollTo(F.Scroll, beforeScroll)
		target:Click()
		local afterScroll = F.Scroll:GetVerticalScroll()
		local selCount = 0
		for _, c in ipairs(F.Skins or {}) do
			if c:IsShown() and c.psSelected then selCount = selCount + 1 end
		end
		emit({
			targetId = targetId,
			skin = Polestar.Get("ui.skin"),
			skinId = Polestar.Theme.SkinId(),
			selected = target.psSelected,
			selCount = selCount,
			artClickThrough = artClickThrough,
			keptScroll = afterScroll > 0,
		})
	`, {
		addons: [{ name: 'Polestar_Skins' }],
	});
	assert.equal(out.targetId, 'folio');
	assert.equal(out.skin, 'folio');
	assert.equal(out.skinId, 'folio');
	assert.equal(out.selected, true);
	assert.equal(out.selCount, 1);
	assert.equal(out.artClickThrough, true);
	assert.equal(out.keptScroll, true);
});

test('with Polestar_Skins, skin grid shows 9 new Polestar looks + player class + Druid/Warlock + See more card, never old Game looks', () => {
	const [warrior] = run(`
		UnitClass = function() return "Warrior", "WARRIOR", 1 end
		Polestar.UI.WhatsNew.Show()
		local F = PolestarWhatsNew
		local skins = {}
		for _, c in ipairs(F.Skins or {}) do
			if c:IsShown() then skins[#skins + 1] = c.psLook end
		end
		assert(F.MoreSkins and F.MoreSkins:IsShown(), "See more card shown")
		F.MoreSkins:Click()
		local O = Polestar.UI.Options
		local w = O and O.view and O.view.cache[O.ControlByKey("ui.skin")]
		emit({
			skins = skins,
			moreLabel = F.MoreSkins.Name:GetText(),
			stayedOpen = F:IsShown(),
			optionsShown = PolestarOptions ~= nil and PolestarOptions:IsShown(),
			lit = w ~= nil and rawget(w, "psFlash") ~= nil and w.psFlash:IsShown(),
		})
	`, { addons: [{ name: 'Polestar_Skins' }] });
	assert.deepEqual(warrior.skins, [
		'celestial', 'obsidian', 'folio', 'tactical', 'halo_craft',
		'rose_pine', 'nord', 'ember', 'mocha',
		'class_warrior', 'forest',
	]);
	assert.equal(warrior.moreLabel, 'See more');
	assert.equal(warrior.stayedOpen, true);
	assert.equal(warrior.optionsShown, true);
	assert.equal(warrior.lit, true);

	const [druid] = run(`
		UnitClass = function() return "Druid", "DRUID", 11 end
		Polestar.UI.WhatsNew.Show()
		local F = PolestarWhatsNew
		local skins = {}
		for _, c in ipairs(F.Skins or {}) do
			if c:IsShown() then skins[#skins + 1] = c.psLook end
		end
		emit({ skins = skins, hasMore = F.MoreSkins ~= nil and F.MoreSkins:IsShown() })
	`, { addons: [{ name: 'Polestar_Skins' }] });
	assert.deepEqual(druid.skins, [
		'celestial', 'obsidian', 'folio', 'tactical', 'halo_craft',
		'rose_pine', 'nord', 'ember', 'mocha',
		'forest', 'class_warlock',
	]);
	assert.equal(druid.hasMore, true);
});

test('clicking See all skins in Settings keeps What\'s New open on HIGH strata and opens Settings on ui.skin', () => {
	const [out] = run(`
		Polestar.UI.WhatsNew.Show()
		local F = PolestarWhatsNew
		assert(F.AllSkins and F.AllSkins:IsShown(), "See all skins link shown")
		F.AllSkins:Click()
		local O = Polestar.UI.Options
		local w = O and O.view and O.view.cache[O.ControlByKey("ui.skin")]
		local stayedOpen = F:IsShown()
		local strata = F:GetFrameStrata()
		local optStrata = PolestarOptions and PolestarOptions:GetFrameStrata()
		F.Close:Click()
		local closedByX = not F:IsShown()
		emit({
			stayedOpen = stayedOpen,
			strata = strata,
			optStrata = optStrata,
			optionsShown = PolestarOptions ~= nil and PolestarOptions:IsShown(),
			lit = w ~= nil and rawget(w, "psFlash") ~= nil and w.psFlash:IsShown(),
			closedByX = closedByX,
		})
	`);
	assert.deepEqual(out, {
		stayedOpen: true,
		strata: 'HIGH',
		optStrata: 'HIGH',
		optionsShown: true,
		lit: true,
		closedByX: true,
	});
});

test('reopening reuses pooled cards, gamepad discovers interactive stops, and hidden window skips unrelated repaints', () => {
	const [out] = run(`
		Polestar.UI.WhatsNew.Show()
		local F = PolestarWhatsNew
		local firstMode = F.ModePicker.Cards[1]
		local firstSkin = F.Skins[1]
		local stops = Polestar.Gamepad.Collect(F)
		local hasFull, hasLite, hasSkin, hasAllSkins, hasGotIt = false, false, false, false, false
		for _, w in ipairs(stops) do
			if w == F.ModePicker.Cards[1] then hasFull = true end
			if w == F.ModePicker.Cards[2] then hasLite = true end
			if w == F.Skins[1] then hasSkin = true end
			if w == F.AllSkins then hasAllSkins = true end
			if w == F.GotIt then hasGotIt = true end
		end
		F:Hide()
		local modeRefreshes = 0
		local origRefresh = F.ModePicker.Refresh
		F.ModePicker.Refresh = function(self)
			modeRefreshes = modeRefreshes + 1
			return origRefresh(self)
		end
		Polestar.Set("ui.sounds", false)
		Polestar.Set("ui.mode", "lite")
		local hiddenRefreshes = modeRefreshes
		Polestar.UI.WhatsNew.Show()
		emit({
			reusedMode = F.ModePicker.Cards[1] == firstMode,
			reusedSkin = F.Skins[1] == firstSkin,
			stops = { hasFull, hasLite, hasSkin, hasAllSkins, hasGotIt },
			hiddenRefreshes = hiddenRefreshes,
			syncedOnReopen = F.ModePicker.Cards[2].psSelected,
		})
	`);
	assert.equal(out.reusedMode, true);
	assert.equal(out.reusedSkin, true);
	assert.deepEqual(out.stops, [true, true, true, true, true]);
	assert.equal(out.hiddenRefreshes, 0);
	assert.equal(out.syncedOnReopen, true);
});
