import assert from "node:assert/strict";
import {layers,readView,viewUrl} from "../src/core/viewState.ts";
const base = new URL("https://example.org/macmillan/?relay=private&token=secret&asset=elsewhere#staff");
const state = {target:[2.55,3.5,-12], tide:9.5, scenarios:["ryder_dune"], rain:1,
  datum:"MLW", feature:"lm:town_hall", orbit:[250,1.23,0.89],
  sky:["2024-02-29",15,"rain",6,350], section:{station:122}, replay:{second:28800}};
// Legacy chapter links still open the stored camera position.
const legacy = new URL("?view=1."+btoa(JSON.stringify({...state,chapter:4})),base);
assert.deepEqual(JSON.parse(JSON.stringify(readView(legacy))), state);
// A saved v1 view can set retired bits without shifting later layers.
const visibility = "0".repeat(10)+"11"+"0".repeat(15)+"11";
const saved = readView(viewUrl({...state,visibility},base));
assert.deepEqual(layers.filter((id,i)=>id && saved.visibility[i]==="1"),["ccsBathy","labels"]);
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


const section = {bent:47, offset:-3, longitudinal:true, reverse:false, proposed:true};
const replay = {day:"2024-07-15", second:71.5, shore:["1933","2018",30]};
const comparison = {building:"building-1", utc:1700000000000};
const nested = readView(viewUrl({...state, section:{...section, privateLayer:"private"},
  replay:{...replay, relay:"private"}, comparison:{...comparison, token:"secret"}},base));
assert.deepEqual(nested.replay,replay);
assert.deepEqual(nested.section,section);
assert.deepEqual(nested.comparison,comparison);
for (const patch of [{section:{...section,bent:0}}, {replay:{...replay,second:86401}},
  {replay:42}, {comparison:"x"}, {comparison:{building:["private"]}}, {visibility:"111"}, {scenarios:["ryder_dune","ryder_dune"]}]) {
  assert.throws(() => viewUrl({...state,...patch},base));
}
assert.equal(viewUrl(state,new URL("https://example.org//other.test/")).origin,base.origin);
console.log("Shared view round trips, exclusions, precedence and invalid inputs passed");
