import assert from "node:assert/strict";
import {test} from "node:test";
import {formatPkr} from "../src/lib/home-manager.ts";
import {formatPakistanDate,formatPakistanTimestamp} from "../src/lib/date-display.ts";

test("PKR renders explicit decimals across CLDR versions",()=>{
 assert.equal(formatPkr(1200).replace(/\s/g," "),"Rs 1,200.00");
 assert.match(formatPkr(0),/0\.00/);
 assert.match(formatPkr(1200.5),/1,200\.50/);
});
test("Pakistan business dates are independent of server or browser timezone",()=>{
 const previous=process.env.TZ;
 try {
  for(const timezone of ["UTC","America/New_York","Asia/Karachi"]){
   process.env.TZ=timezone;
   assert.equal(formatPakistanDate("2026-11-30T20:00:00Z"),"2026-12-01");
   assert.equal(formatPakistanTimestamp("2026-12-26T12:34:56Z"),"2026-12-26 17:34 PKT");
  }
 }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
 assert.equal(formatPakistanDate("invalid"),"—");
});
