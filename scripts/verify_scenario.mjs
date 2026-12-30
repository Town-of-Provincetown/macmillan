import assert from "node:assert/strict";
import {readScenario,scenarioCode} from "../src/core/scenarioCode.ts";
const plain = {live:false, level:4.35, rain:0, flood:"connected", wind:null, projects:[], swan:false};
for (const [code,change] of [
  ["level435",{}],
  ["levelm495",{level:-4.95}],
  ["level950-ryder",{level:9.5,projects:["ryder_dune"]}],
  ["live-wind310x12",{live:true,level:NaN,wind:[310,12]}],
  ["level435-wind180x30-swan-ryder",{wind:[180,30],swan:true,projects:["ryder_dune"]}],
  ["live-rain25",{live:true,level:NaN,rain:2.5}],
  ["year2050-rain60-wind45x30-ryder-westend-longpoint-eastend",{level:NaN,rain:6,flood:"mcfrm2050",wind:[45,30],
    projects:["ryder_dune","west_end_barriers","long_point_dike","east_end_corridor"]}],
]) {
  const scenario = {...plain,...change};
  assert.equal(scenarioCode(scenario),code);
  assert.deepEqual(readScenario(code),scenario);
  // WoodBlock accepts letters, digits and hyphens, and the frame at most 90 of them.
  assert.match(code,/^[a-z0-9-]{1,90}$/);
}
for (const bad of ["","start","level","level9999","levelm2000","level435-level500","level435-rain99","year2040","level435-year2050","live-year2050",
  "level435-wind400x10","level435-wind45","live-level435","ryder","level435-swan5","level435-moat","level435-constructor","level435-"])
  assert.equal(readScenario(bad),null,bad);
console.log("Scenario addresses round trip, and invalid ones are refused");
