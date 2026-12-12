import assert from "node:assert/strict";
import {readView,viewUrl} from "../src/core/viewState.ts";
const base = new URL("https://example.org/macmillan/?relay=private&token=secret&asset=elsewhere#staff");
const state = {target:[2.55,3.5,-12], tide:9.5, scenarios:["ryder_dune"], rain:1,
  datum:"MLW", feature:"lm:town_hall", orbit:[250,1.23,0.89],
  sky:["2024-02-29",15,"rain",6,350], section:{station:122}, replay:{second:28800}};
// Legacy chapter links still open the stored camera position.
const legacy = new URL("?view=1."+btoa(JSON.stringify({...state,chapter:4})),base);
assert.deepEqual(JSON.parse(JSON.stringify(readView(legacy))), state);
const url = viewUrl({...state,token:"secret",fault:"command"},base);
assert.equal(url.pathname,"/macmillan/");
assert.equal(url.hash,"");
assert.deepEqual([...url.searchParams.keys()],["view"]);
assert.deepEqual(JSON.parse(JSON.stringify(readView(url))),state);
for (const patch of [{target:[1,2]},{rain:9},{feature:"<img>"},{scenarios:["foo"]},
  {sky:["2023-02-29",15,"clear",2,10]},{orbit:[1,-2,900]},{tide:null}]) {
  const bad = new URL(url);
  bad.searchParams.set("view","1."+btoa(JSON.stringify({...state,...patch})));
  assert.equal(readView(bad),null);
}
for(const suffix of ["&asset=old","&view=1.test"]) assert.equal(readView(new URL(url+suffix)),null);
for(const v of ["1.@@","2.e30","", "1."+ "x".repeat(5000)]) assert.equal(readView(new URL("?view="+v,base)),null);
console.log("Shared view round trips, exclusions, precedence and invalid inputs passed");
