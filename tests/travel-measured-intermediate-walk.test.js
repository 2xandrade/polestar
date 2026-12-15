'use strict';
// #6424: Measured intermediate walk legs (e.g. walking out of Nethergarde Keep
// around its cliffs to the Swamp of Sorrows crossing) must feed their measured
// yards back into PlanRoute and trigger a soft replan, not only walks ending at
// the final target.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runAddon } = require('./helpers/lua');

test('measured intermediate walk leg triggers replan and switches to nearby flight master (#6424)', () => {
	const [out] = runAddon({
		stubs: ['stub_world.lua'],
		addons: ['Polestar'],
		login: true,
		script: `
local w, N = stub.world, Polestar.Nav
local T = N.travel
local known = {
	[2] = true, [4] = true, [5] = true, [6] = true, [7] = true, [8] = true,
	[12] = true, [14] = true, [16] = true, [19] = true, [43] = true, [45] = true,
	[66] = true, [71] = true, [3276] = true,
}

-- Northern Blasted Lands near the road pass (-10691.7, -2984.7) -> Aerie Peak (The Hinterlands).
-- Straight-line to the road pass crossing is ~110 yd (so overland to Farholde Keep 3276 wins on
-- straight-line), whereas measuring that intermediate walk at 2400 yd switches to flying from
-- Nethergarde Keep (45), independent of Misty Reed Strand isolation (#6488).
local swx, swy = -10780, -3050
local dwx, dwy = 289.1, -2085.0

local base = N.PlanRoute({
	c = 0, map = 1419, wx = swx, wy = swy,
	target = { c = 0, map = 1425, wx = dwx, wy = dwy, label = "Aerie Peak" },
	faction = 1, level = 51, speed = 11.2, known = known,
})

local firstCross = base and base[1] and base[1].to
local replanned = firstCross and N.PlanRoute({
	c = 0, map = 1419, wx = swx, wy = swy,
	target = { c = 0, map = 1425, wx = dwx, wy = dwy, label = "Aerie Peak" },
	faction = 1, level = 51, speed = 11.2, known = known,
	walkLegs = {
		{ start = true, c = firstCross.c, tx = firstCross.wx, ty = firstCross.wy, yards = 2400 },
	},
})

-- Also test Travel.WalkMeasured + Travel.WalkedLegs + Travel.WalkPriced(leg, yd, false)
-- through the live Travel state.
local curX, curY = swx, swy
Polestar.Compat.GetPlayerWorldPosition = function() return 0, curX, curY end
Polestar.Set("nav.navRouting", false)
local target = { c = 0, map = 1425, wx = dwx, wy = dwy, label = "Aerie Peak" }
N.GetTarget = function() return target end
N.GetTargetWorld = function() return 0, dwx, dwy end

local whole = { kind = "walk", from = { c = 0, wx = swx, wy = swy }, to = firstCross, seconds = base[1].seconds, straightSeconds = base[1].seconds }
T.WalkMeasured(whole, firstCross.c, firstCross.wx, firstCross.wy, 1400)
local legsAfterStart = T.WalkedLegs and T.WalkedLegs(target, 0, curX, curY) or nil

-- Walking 10 yd toward the crossing shrinks the recorded start leg via WalkedMoved.
curX = swx + 10
T.WalkedMoved()
local legsAfterMove = T.WalkedLegs and T.WalkedLegs(target, 0, curX, curY) or nil

-- Measuring a later intermediate walk leg (non-last) via WalkPriced also records it.
local midLeg = {
	kind = "walk",
	from = { c = 0, wx = -10900, wy = -3300 },
	to = { c = 0, wx = -10000, wy = -2900 },
	seconds = 100,
}
T.WalkPriced(midLeg, 2200, false)
local legsAfterMid = T.WalkedLegs and T.WalkedLegs(target, 0, curX, curY) or nil

local function flyFrom(legs)
	for _, l in ipairs(legs or {}) do
		if l.kind == "fly" then return l.from and l.from.id or nil end
	end
	return nil
end

emit({
	baseFlyFrom = flyFrom(base),
	baseLeg1Sec = base and base[1] and base[1].seconds,
	replannedFlyFrom = flyFrom(replanned),
	walkTried = whole.walkTried == true,
	startLegCount = legsAfterStart and #legsAfterStart or 0,
	startLegYards = legsAfterStart and legsAfterStart[1] and legsAfterStart[1].yards or nil,
	movedLegYards = legsAfterMove and legsAfterMove[1] and legsAfterMove[1].yards or nil,
	midLegCount = legsAfterMid and #legsAfterMid or 0,
})`,
	}).emitted;

	assert.equal(out.baseFlyFrom, 3276, `Baseline straight-line plan should route overland to Farholde Keep (3276): ${JSON.stringify(out)}`);
	assert.equal(out.replannedFlyFrom, 45, `With leg 1 measured at 1400 yd, PlanRoute should fly from Nethergarde Keep (45): ${JSON.stringify(out)}`);
	assert.equal(out.walkTried, true, 'WalkMeasured on intermediate leg should mark walkTried and trigger replan');
	assert.equal(out.startLegCount, 1, 'WalkedLegs should expose measured start-to-crossing walk');
	assert.equal(out.startLegYards, 1400);
	assert.ok(out.movedLegYards < 1400 && out.movedLegYards >= 1385, `WalkedMoved should shrink measured intermediate walk: ${out.movedLegYards}`);
	assert.equal(out.midLegCount, 2, 'WalkPriced(leg, yd, false) should also store later intermediate walk legs');
});
